const settings = require("./chirpstackSettings");

// Talks to the ChirpStack v4 REST API (the "chirpstack-rest-api" proxy, usually http://<server>:8090).
// Authentication: an API key, sent as "Grpc-Metadata-Authorization: Bearer <key>".
// The address, key and tenant come from the activated tenant (saved in the database, see the Topology page) or, when a field is
// empty there, from backend/.env. They are read on every call (settings.get()), so a saved change works at once without a restart.

const { encodeStreamFramesRequest, decodeLogItem, GrpcWebReader } = require("./grpcWeb");

const HEX32 = /^[0-9a-fA-F]{32}$/;
const ZERO_KEY = "00000000000000000000000000000000";

class ChirpstackError extends Error {
  constructor(message, status = 0, alreadyExists = false, notFound = false) {
    super(message);
    this.name = "ChirpstackError";
    this.status = status;
    this.alreadyExists = alreadyExists;
    this.notFound = notFound;
  }
}

const isEnabled = () => {
  const s = settings.get();
  return !!(s.apiUrl && s.apiToken);
};
const defaultDeviceProfileId = () => settings.get().deviceProfileId;

// ChirpStack / gRPC error -> ChirpstackError
function toChirpstackError(status, data, text) {
  const msg = data.message || text || `HTTP ${status}`;
  // gRPC code 6 = ALREADY_EXISTS (HTTP 409), 16 = UNAUTHENTICATED, 7 = PERMISSION_DENIED
  if (status === 409 || data.code === 6) return new ChirpstackError(msg, 409, true);
  // gRPC code 5 = NOT_FOUND (HTTP 404)
  if (status === 404 || data.code === 5) return new ChirpstackError(msg, 404, false, true);
  if (status === 401 || status === 403 || data.code === 16 || data.code === 7) {
    return new ChirpstackError(`ChirpStack rejected the API key (${msg}). Save a valid key in Settings > Tenant Keys and activate that tenant on the Topology page.`, status || 401);
  }
  return new ChirpstackError(msg, status);
}

// cfg = { apiUrl, apiToken }: the saved settings for every normal call, other values only for "Test connection"
async function requestWith(cfg, method, path, body) {
  const url = String(cfg.apiUrl || "").replace(/\/+$/, "") + path;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "Grpc-Metadata-Authorization": `Bearer ${cfg.apiToken}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(Number(cfg.timeoutMs) > 0 ? Number(cfg.timeoutMs) : 10000),   // cfg.timeoutMs: a shorter limit for calls a page waits for (the connection probe)
    });
  } catch (err) {
    const why = err.cause?.code || err.name || err.message;
    throw new ChirpstackError(
      `Cannot reach the ChirpStack REST API at ${cfg.apiUrl} (${why}). Is chirpstack-rest-api running?`
    );
  }

  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* not JSON */
  }

  if (!res.ok) throw toChirpstackError(res.status, data, text);
  return data;
}
const request = (method, path, body) => requestWith(settings.get(), method, path, body);

// ── tenant (needed to create gateways) ───────────────────
let detectedTenantId = ""; // the first tenant, found once when no tenant is set in Settings / .env
let tenantLookup = null; // a lookup under way: everybody who asks meanwhile shares it (one call, not one per screen)
let tenantGen = 0; // goes up when the connection changes, so a lookup made with the old address is never kept
async function getTenantId() {
  const configured = settings.get().tenantId;
  if (configured) return configured;
  if (detectedTenantId) return detectedTenantId;
  if (!tenantLookup) {
    const gen = tenantGen;
    const p = (async () => {
      let data;
      try {
        data = await request("GET", "/api/tenants?limit=1");
      } catch (err) {
        throw new ChirpstackError(`Could not detect the ChirpStack tenant (${err.message}). Activate a tenant on the Topology page.`, err.status);
      }
      const id = data.result && data.result[0] && data.result[0].id;
      if (!id) throw new ChirpstackError("No ChirpStack tenant found. Activate a tenant on the Topology page.", 400);
      if (gen === tenantGen) detectedTenantId = id;
      return id;
    })();
    tenantLookup = p;
    const done = () => { if (tenantLookup === p) tenantLookup = null; };
    p.then(done, done);
  }
  return tenantLookup;
}

// ── cached lists (applications, device profiles, tenants) ────────
// Every ChirpStack call costs a round trip (and ChirpStack can be slow), so the lists the screens open most are kept here:
//   fresh   (younger than CHIRPSTACK_LIST_CACHE_MS, default 15 s)  answered from memory, no call
//   stale   older: answered from memory at once AND refreshed in the background (the answer is marked stale, see isStaleResult)
//   empty   first time: one call, shared by everybody who asks meanwhile
// Every change made through this dashboard (create / edit / delete) throws the list away, so it is never wrong after our own edits;
// a change made directly in ChirpStack shows up with the next refresh.
const envMs = process.env.CHIRPSTACK_LIST_CACHE_MS;
const LIST_FRESH_MS = envMs !== undefined && envMs !== "" && Number(envMs) >= 0 ? Number(envMs) : 15000;
const listCache = new Map(); // key -> { loader, value, at, gen, promise }
const staleResults = new WeakSet();

function listEntry(key, loader) {
  let e = listCache.get(key);
  if (!e) {
    e = { loader, value: undefined, at: 0, gen: 0, promise: null };
    listCache.set(key, e);
  }
  e.loader = loader;
  return e;
}

// one call at a time per list; a result that was asked for before an edit is not stored after it (gen)
function refreshList(e) {
  if (!e.promise) {
    const gen = e.gen;
    const p = e.loader().then((value) => {
      if (e.gen === gen) {
        e.value = value;
        e.at = Date.now();
      }
      return value;
    });
    e.promise = p;
    const done = () => { if (e.promise === p) e.promise = null; };
    p.then(done, done);
  }
  return e.promise;
}

// -> { value, stale }
async function getList(key, loader) {
  const e = listEntry(key, loader);
  if (e.at && Date.now() - e.at < LIST_FRESH_MS) return { value: e.value, stale: false };
  if (e.at) {
    refreshList(e).catch(() => {});   // an error here keeps the old list; the next ask tries again
    return { value: e.value, stale: true };
  }
  return { value: await refreshList(e), stale: false };
}

// after an edit: forget the list and start loading the new one right away (so the next screen load finds it under way)
function invalidateList(key) {
  const e = listCache.get(key);
  if (!e) return;
  e.gen++;
  e.at = 0;
  e.value = undefined;
  e.promise = null;
  refreshList(e).catch(() => {});
}

// forget a cached value without loading it again (things only one screen asks for, like one tenant)
function dropList(key) {
  const e = listCache.get(key);
  if (!e) return;
  e.gen++;
  listCache.delete(key);
}

const withStale = (rows, stale) => {
  if (stale) staleResults.add(rows);
  return rows;
};
// true when the list was answered from memory while a refresh is running (the screen may ask again in a moment)
const isStaleResult = (rows) => staleResults.has(rows);

// All pages of a ChirpStack list (it answers 100 at a time at most)
async function fetchAll(path, query) {
  const limit = 100;
  const out = [];
  for (let offset = 0; offset < 100 * 100; offset += limit) {
    const data = await request("GET", `${path}?${query}&limit=${limit}&offset=${offset}`);
    const rows = data.result || [];
    out.push(...rows);
    if (rows.length < limit) break;
  }
  return out;
}

// ── gateways ─────────────────────────────────────────────
// ChirpStack gateways have no region field, so the selected region config ID is kept as the tag "region_id".
// regionId undefined = leave the tags alone, "" = remove the tag.
function withRegionTag(tags, regionId) {
  const next = { ...(tags || {}) };
  if (regionId === undefined) return next;
  if (regionId) next.region_id = regionId;
  else delete next.region_id;
  return next;
}

async function createGateway({ gatewayEui, gatewayName, regionId, tags, keep }) {
  const tenantId = await getTenantId();
  try {
    await request("POST", "/api/gateways", {
      gateway: {
        // keep: what an old gateway had (location, description, stats interval) when its EUI is changed
        description: "Created from the LoRaWAN dashboard",
        stats_interval: 30,
        ...(keep || {}),
        gateway_id: gatewayEui,
        name: gatewayName,
        tenant_id: tenantId,
        tags: withRegionTag(tags, regionId),
      },
    });
    return { created: true, alreadyExisted: false, regionSaved: !!regionId };
  } catch (err) {
    if (!err.alreadyExists) throw err;
    // The gateway is already in ChirpStack. In another tenant it cannot be linked (this dashboard would edit a gateway it cannot see);
    // in this tenant it is linked AND gets the name and region of the form, so ChirpStack shows what the dashboard shows.
    const cur = await findGateway(gatewayEui);
    if (!cur) throw err;
    if (cur.tenantId && String(cur.tenantId).toLowerCase() !== String(tenantId).toLowerCase()) {
      throw new ChirpstackError(`A gateway with EUI ${gatewayEui} already exists in another ChirpStack tenant. Remove it there first, or choose that tenant on the Topology page.`, 409, true);
    }
    await request("PUT", `/api/gateways/${gatewayEui}`, {
      gateway: { ...cur, name: gatewayName, tags: regionId === undefined ? cur.tags || {} : withRegionTag(cur.tags, regionId) },
    });
    return { created: false, alreadyExisted: true, updated: true, regionSaved: !!regionId };
  }
}

const deleteGateway = (gatewayEui) => request("DELETE", `/api/gateways/${gatewayEui}`);

async function findGateway(gatewayEui) {
  try {
    const data = await request("GET", `/api/gateways/${gatewayEui}`);
    return data.gateway || null;
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

// Edit: a gateway that is not in ChirpStack yet is created. ChirpStack cannot change a gateway's ID (EUI),
// so when the EUI changed the new gateway is created first and the old one is removed afterwards.
async function updateGateway({ oldGatewayEui, gatewayEui, gatewayName, regionId }) {
  const cur = await findGateway(oldGatewayEui);

  if (gatewayEui !== oldGatewayEui) {
    const keep = cur ? { description: cur.description || "", location: cur.location || {}, stats_interval: cur.statsInterval || 30 } : undefined;
    const r = await createGateway({ gatewayEui, gatewayName, regionId, tags: cur && cur.tags, keep });
    if (cur) {
      try {
        await deleteGateway(oldGatewayEui);
      } catch (err) {
        if (!err.notFound) r.warning = `The old gateway ${oldGatewayEui} could not be removed from ChirpStack: ${err.message}`;
      }
    }
    return { ...r, replaced: !!cur };
  }

  if (!cur) return createGateway({ gatewayEui, gatewayName, regionId });

  // PUT replaces the whole gateway, so start from what ChirpStack has (location, tags, ...)
  await request("PUT", `/api/gateways/${gatewayEui}`, {
    gateway: { ...cur, name: gatewayName, tags: withRegionTag(cur.tags, regionId) },
  });
  return { updated: true, regionSaved: !!regionId };
}

// Saves the gateway location in ChirpStack (the map there shows it). PUT replaces the whole gateway, so start from what ChirpStack has.
// A gateway that is not in ChirpStack is left alone (the location is still kept in this dashboard).
async function setGatewayLocation({ gatewayEui, latitude, longitude, altitude }) {
  const cur = await findGateway(gatewayEui);
  if (!cur) return { warning: "The gateway does not exist in ChirpStack, so its location was only saved here." };
  await request("PUT", `/api/gateways/${gatewayEui}`, {
    gateway: { ...cur, location: { ...(cur.location || {}), latitude, longitude, altitude: altitude ?? 0 } },
  });
  return { updated: true };
}

// ── devices ──────────────────────────────────────────────
// Creates the device and, for OTAA with an AppKey, its keys.
// The Application must already exist in ChirpStack (its ID is the one entered in the form).
async function createDevice({ devEui, deviceName, applicationId, deviceProfileId, mode, appKey, joinEui, isDisabled }) {
  const profileId = (deviceProfileId || settings.get().deviceProfileId || "").trim();
  if (!profileId) {
    throw new ChirpstackError(
      "Device Profile is required to create the device in ChirpStack (choose one in the form or set CHIRPSTACK_DEVICE_PROFILE_ID in backend/.env).",
      400
    );
  }
  const key = (appKey || "").trim();
  if (key && !HEX32.test(key)) {
    throw new ChirpstackError("Application Key must be 32 hex characters", 400);
  }

  try {
    await request("POST", "/api/devices", {
      device: {
        dev_eui: devEui,
        name: deviceName,
        description: "Created from the LoRaWAN dashboard",
        application_id: applicationId,
        device_profile_id: profileId,
        is_disabled: !!isDisabled,
        skip_fcnt_check: false,
        ...(joinEui ? { join_eui: joinEui } : {}),
      },
    });
  } catch (err) {
    if (!err.alreadyExists) throw err;
    // Already in ChirpStack. A device cannot move to another application in place, so one in another application is refused
    // (the dashboard would point to the wrong application); one in this application gets the values of the form.
    const cur = await findDevice(devEui);
    if (!cur) throw err;
    if (String(cur.applicationId || "").toLowerCase() !== String(applicationId || "").toLowerCase()) {
      throw new ChirpstackError(`A device with DevEUI ${devEui} already exists in ChirpStack in another application (${cur.applicationId}). Delete it there or choose that application.`, 409, true);
    }
    const r = await updateDevice({ devEui, deviceName, applicationId, deviceProfileId: profileId, mode, appKey: key, joinEui, isDisabled });
    return { ...r, created: false, alreadyExisted: true };
  }

  const result = { created: true, alreadyExisted: false };

  if (mode === "ABP") {
    result.warning = "ABP device created without activation. Add the DevAddr and session keys in ChirpStack.";
    return result;
  }
  if (!key) {
    result.warning = "Device created without an Application Key. Add it in ChirpStack (Keys tab) before the device can join.";
    return result;
  }

  try {
    // LoRaWAN 1.0.x: the AppKey goes into nwk_key. app_key is unused (zeros).
    await request("POST", `/api/devices/${devEui}/keys`, {
      device_keys: { dev_eui: devEui, nwk_key: key, app_key: ZERO_KEY },
    });
  } catch (err) {
    // do not leave a half-configured device behind
    try {
      await deleteDevice(devEui);
    } catch {
      /* ignore */
    }
    throw new ChirpstackError(`Device keys could not be saved in ChirpStack: ${err.message}`, err.status);
  }
  return result;
}

const deleteDevice = (devEui) => request("DELETE", `/api/devices/${devEui}`);

async function findDevice(devEui) {
  try {
    const data = await request("GET", `/api/devices/${devEui}`);
    return data.device || null;
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

async function findDeviceKeys(devEui) {
  try {
    const data = await request("GET", `/api/devices/${devEui}/keys`);
    return data.deviceKeys || null;
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

// Saves the AppKey (LoRaWAN 1.0.x: nwk_key). Updates the keys, or creates them if the device has none yet.
async function saveDeviceKeys(devEui, appKey) {
  const cur = await findDeviceKeys(devEui);
  const body = { device_keys: { dev_eui: devEui, nwk_key: appKey, app_key: (cur && cur.appKey) || ZERO_KEY } };
  if (cur) await request("PUT", `/api/devices/${devEui}/keys`, body);
  else await request("POST", `/api/devices/${devEui}/keys`, body);
}

function checkAppKey(appKey) {
  const key = (appKey || "").trim();
  if (key && !HEX32.test(key)) throw new ChirpstackError("Application Key must be 32 hex characters", 400);
  return key;
}

// Edit (same DevEUI and same Application): updates the name, device profile and, if given, the AppKey and the enabled / disabled state
// (isDisabled undefined = leave the state ChirpStack has). A device that is not in ChirpStack yet is created.
async function updateDevice({ devEui, deviceName, applicationId, deviceProfileId, mode, appKey, joinEui, isDisabled }) {
  const key = checkAppKey(appKey);
  const cur = await findDevice(devEui);
  if (!cur) return createDevice({ devEui, deviceName, applicationId, deviceProfileId, mode, appKey: key, joinEui, isDisabled });

  // PUT replaces the whole device, so start from what ChirpStack has (description, tags, variables, ...)
  const next = { ...cur, name: deviceName };
  if (deviceProfileId) next.deviceProfileId = deviceProfileId;
  if (joinEui !== undefined) next.joinEui = joinEui;   // "" clears it
  if (isDisabled !== undefined) next.isDisabled = !!isDisabled;
  await request("PUT", `/api/devices/${devEui}`, { device: next });

  if (mode !== "ABP" && key) await saveDeviceKeys(devEui, key);
  return { updated: true };
}

// Edit where the DevEUI or the Application changed. ChirpStack cannot change either of them on an existing
// device, so the device is created again (profile and AppKey are taken from the old one unless given).
async function replaceDevice({ oldDevEui, devEui, deviceName, applicationId, deviceProfileId, mode, appKey, joinEui, isDisabled }) {
  const key = checkAppKey(appKey);
  const old = await findDevice(oldDevEui);
  const oldKeys = old ? await findDeviceKeys(oldDevEui) : null;

  const make = () =>
    createDevice({
      devEui,
      deviceName,
      applicationId,
      deviceProfileId: deviceProfileId || (old && old.deviceProfileId) || "",
      mode,
      joinEui: joinEui !== undefined ? joinEui : (old && old.joinEui) || "",
      appKey: key || (oldKeys && oldKeys.nwkKey) || "",
      isDisabled: isDisabled !== undefined ? isDisabled : !!(old && old.isDisabled),
    });

  if (oldDevEui !== devEui) {
    // new EUI: create it first, so a failure leaves the old device untouched
    const r = await make();
    if (old) {
      try {
        await deleteDevice(oldDevEui);
      } catch (err) {
        if (!err.notFound) r.warning = `The old device ${oldDevEui} could not be removed from ChirpStack: ${err.message}`;
      }
    }
    return { ...r, replaced: !!old };
  }

  // same EUI, other application: delete, then create again (and put the old one back if that fails)
  if (!old) return make();
  await deleteDevice(oldDevEui);
  try {
    return { ...(await make()), replaced: true };
  } catch (err) {
    try {
      await createDevice({
        devEui: oldDevEui,
        deviceName: old.name,
        applicationId: old.applicationId,
        deviceProfileId: old.deviceProfileId,
        mode: oldKeys ? "OTAA" : "ABP",
        joinEui: old.joinEui,
        appKey: oldKeys && oldKeys.nwkKey,
        isDisabled: !!old.isDisabled,
      });
    } catch {
      /* could not restore */
    }
    throw err;
  }
}

// ── lists for the form ───────────────────────────────────
const loadProfiles = async () => fetchAll("/api/device-profiles", `tenant_id=${encodeURIComponent(await getTenantId())}`);
const loadApplications = async () => fetchAll("/api/applications", `tenant_id=${encodeURIComponent(await getTenantId())}`);

async function listDeviceProfiles() {
  const { value, stale } = await getList("profiles", loadProfiles);
  return withStale(value.map((p) => ({ id: p.id, name: p.name })), stale);
}

// Full list for the Device Profile page
async function listDeviceProfilesDetailed() {
  const { value, stale } = await getList("profiles", loadProfiles);
  return withStale(value.map((p) => ({
    id: p.id,
    name: p.name,
    region: p.region,
    macVersion: p.macVersion,
    regParamsRevision: p.regParamsRevision,
    supportsOtaa: !!p.supportsOtaa,
    supportsClassB: !!p.supportsClassB,
    supportsClassC: !!p.supportsClassC,
    createdAt: p.createdAt || null,
    updatedAt: p.updatedAt || null,
  })), stale);
}

// Creates a device profile in ChirpStack and returns its ID.
async function createDeviceProfile(p) {
  const tenantId = await getTenantId();
  const profile = {
    tenant_id: tenantId,
    name: p.name,
    description: p.description || "Created from the LoRaWAN dashboard",
    region: p.region,
    mac_version: p.macVersion,
    reg_params_revision: p.regParamsRevision,
    adr_algorithm_id: p.adrAlgorithmId || "default",
    uplink_interval: p.uplinkInterval,
    device_status_req_interval: p.deviceStatusReqInterval,
    flush_queue_on_activate: !!p.flushQueueOnActivate,
    supports_otaa: !!p.supportsOtaa,
    supports_class_b: !!p.supportsClassB,
    supports_class_c: !!p.supportsClassC,
    payload_codec_runtime: p.payloadCodecRuntime || "NONE",
  };
  if (p.supportsClassC) profile.class_c_timeout = p.classCTimeout;
  if (profile.payload_codec_runtime === "JS") profile.payload_codec_script = p.payloadCodecScript || "";

  const data = await request("POST", "/api/device-profiles", { device_profile: profile });
  invalidateList("profiles");
  return { id: data.id };
}

// One profile with every field the form edits (null when it no longer exists in ChirpStack).
async function findDeviceProfile(id) {
  try {
    const data = await request("GET", `/api/device-profiles/${encodeURIComponent(id)}`);
    return data.deviceProfile || null;
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

// Edit: PUT replaces the whole profile, so start from what ChirpStack has (measurements, tags, relay settings, ...)
// and change only the fields of the form. The REST reply is camelCase, so the changes are camelCase too.
async function updateDeviceProfile(id, p) {
  const cur = await findDeviceProfile(id);
  if (!cur) throw new ChirpstackError("Device profile not found in ChirpStack", 404, false, true);

  const next = {
    ...cur,
    name: p.name,
    description: p.description,
    region: p.region,
    macVersion: p.macVersion,
    regParamsRevision: p.regParamsRevision,
    uplinkInterval: p.uplinkInterval,
    deviceStatusReqInterval: p.deviceStatusReqInterval,
    flushQueueOnActivate: !!p.flushQueueOnActivate,
    supportsOtaa: !!p.supportsOtaa,
    supportsClassB: !!p.supportsClassB,
    supportsClassC: !!p.supportsClassC,
    payloadCodecRuntime: p.payloadCodecRuntime || "NONE",
  };
  if (p.supportsClassC) next.classCTimeout = p.classCTimeout;
  if (next.payloadCodecRuntime === "JS") next.payloadCodecScript = p.payloadCodecScript || "";

  await request("PUT", `/api/device-profiles/${encodeURIComponent(id)}`, { device_profile: next });
  invalidateList("profiles");
}

async function deleteDeviceProfile(id) {
  try {
    return await request("DELETE", `/api/device-profiles/${encodeURIComponent(id)}`);
  } finally {
    invalidateList("profiles");   // also when it failed: the list may have changed anyway
  }
}

// Applications (a device belongs to one application; its ID is the "Application ID" of Device Creation)
async function listApplications() {
  const { value, stale } = await getList("applications", loadApplications);
  return withStale(
    value.map((a) => ({
      id: a.id,
      name: a.name,
      description: a.description || "",
      createdAt: a.createdAt || null,
      updatedAt: a.updatedAt || null,
    })),
    stale
  );
}

async function createApplication({ name, description }) {
  const tenantId = await getTenantId();
  const data = await request("POST", "/api/applications", {
    application: { tenant_id: tenantId, name, description: description || "" },
  });
  invalidateList("applications");
  return { id: data.id };
}

async function findApplication(id) {
  try {
    const data = await request("GET", `/api/applications/${encodeURIComponent(id)}`);
    return data.application || null;
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

// Edit: PUT replaces the whole application, so start from what ChirpStack has (tags, ...) and change name and description.
async function updateApplication(id, { name, description }) {
  const cur = await findApplication(id);
  if (!cur) throw new ChirpstackError("Application not found in ChirpStack", 404, false, true);
  await request("PUT", `/api/applications/${encodeURIComponent(id)}`, {
    application: { ...cur, name, description: description || "" },
  });
  invalidateList("applications");
}

// Note: ChirpStack deletes every device of the application together with it.
async function deleteApplication(id) {
  try {
    return await request("DELETE", `/api/applications/${encodeURIComponent(id)}`);
  } finally {
    invalidateList("applications");
  }
}

// ── tenants (the Network page) ───────────────────────────
// A tenant is the top level of ChirpStack: it owns applications, device profiles and gateways. Listing / creating tenants
// needs an API key that is not limited to one tenant (a global admin key).
const tenantRow = (t) => ({
  id: t.id,
  name: t.name,
  description: t.description || "",
  canHaveGateways: !!t.canHaveGateways,
  maxGatewayCount: Number(t.maxGatewayCount) || 0, // 0 = unlimited
  maxDeviceCount: Number(t.maxDeviceCount) || 0,
  createdAt: t.createdAt || null,
  updatedAt: t.updatedAt || null,
});

// All tenants. Cached like the applications and device profiles: the Network page asks twice per load (the overview counts them, the
// Tenants tab lists them) and every ask used to page through ChirpStack again. A key of one tenant is refused here: nothing is cached then.
// A key of ONE tenant is always refused here. That answer is remembered for a while (TENANT_REFUSAL_MS), so the Network page does not
// ask ChirpStack again on every load just to be refused again; a new key / address (settings change) forgets it at once.
const TENANT_REFUSAL_MS = 5 * 60 * 1000;
let tenantRefusal = null; // { err, at, gen }

const loadTenants = async () => {
  const gen = tenantGen;
  try {
    return (await fetchAll("/api/tenants", "search=")).map(tenantRow);
  } catch (err) {
    if ((err.status === 401 || err.status === 403) && gen === tenantGen) tenantRefusal = { err, at: Date.now(), gen };
    throw err;
  }
};

async function listTenants() {
  if (tenantRefusal && tenantRefusal.gen === tenantGen && Date.now() - tenantRefusal.at < TENANT_REFUSAL_MS) throw tenantRefusal.err;
  const { value, stale } = await getList("tenants", loadTenants);
  tenantRefusal = null;
  return withStale(value.slice(), stale);
}

// One tenant, kept like the lists (the Network page shows the tenant in use on every load). null = not found.
async function getTenantCached(id) {
  const key = `tenant:${String(id).toLowerCase()}`;
  const { value } = await getList(key, () => findTenant(id));
  return value;
}

// The tenants already in memory (fresh or stale), or null. Never calls ChirpStack: for screens that only want a name if it is at hand.
function peekTenants() {
  const e = listCache.get("tenants");
  return e && e.at ? e.value : null;
}

async function findTenant(id) {
  try {
    const data = await request("GET", `/api/tenants/${encodeURIComponent(id)}`);
    return data.tenant || null;
  } catch (err) {
    if (err.notFound) return null;
    throw err;
  }
}

// the fields of the ChirpStack tenant form (General: name ... max device count, Tags, DevAddr prefixes)
const tenantFields = (f) => ({
  name: f.name,
  description: f.description || "",
  canHaveGateways: !!f.canHaveGateways,
  privateGatewaysUp: !!f.privateGatewaysUp,
  privateGatewaysDown: !!f.privateGatewaysDown,
  maxGatewayCount: f.maxGatewayCount || 0,
  maxDeviceCount: f.maxDeviceCount || 0,
  tags: f.tags || {},
  devAddrPrefixes: f.devAddrPrefixes || [],
});

async function createTenant(form) {
  try {
    const data = await request("POST", "/api/tenants", { tenant: tenantFields(form) });
    return { id: data.id };
  } finally {
    invalidateList("tenants");   // also when it failed: the list may have changed anyway
  }
}

// PUT replaces the whole tenant, so start from what ChirpStack has and put the form fields over it
async function updateTenant(id, form) {
  try {
    const cur = await findTenant(id);
    if (!cur) throw new ChirpstackError("Tenant not found in ChirpStack", 404, false, true);
    await request("PUT", `/api/tenants/${encodeURIComponent(id)}`, { tenant: { ...cur, ...tenantFields(form) } });
  } finally {
    invalidateList("tenants");
    dropList(`tenant:${String(id).toLowerCase()}`);
  }
}

// Note: ChirpStack deletes everything of the tenant with it (applications, devices, device profiles, gateways).
async function deleteTenant(id) {
  try {
    return await request("DELETE", `/api/tenants/${encodeURIComponent(id)}`);
  } finally {
    invalidateList("tenants");
    dropList(`tenant:${String(id).toLowerCase()}`);
  }
}

// the connection was changed in Settings: nothing read with the old address / key / tenant may be kept
function resetCaches() {
  listCache.clear();
  tenantRefusal = null;
  detectedTenantId = "";
  tenantLookup = null;
  tenantGen++;
}
settings.onChange(() => {
  resetCaches();
  warmLists();
});

// "Test connection" of the Network page. cfg = { apiUrl, apiToken, tenantId } (what is typed in the form, or what is saved).
// Asks for the applications of the tenant when it is known (that is what the dashboard needs), otherwise for the tenant list.
// -> { ok: true, message } or { ok: false, error }
async function testConnection(cfg) {
  if (!cfg.apiUrl) return { ok: false, error: "Enter the ChirpStack REST API address first." };
  if (!cfg.apiToken) return { ok: false, error: "Enter the API token first." };
  try {
    if (cfg.tenantId) {
      const data = await requestWith(cfg, "GET", `/api/applications?tenant_id=${encodeURIComponent(cfg.tenantId)}&limit=1`);
      const n = Number(data.totalCount);
      return { ok: true, message: Number.isFinite(n) ? `Connected. This tenant has ${n} application${n === 1 ? "" : "s"}.` : "Connected." };
    }
    const data = await requestWith(cfg, "GET", "/api/tenants?limit=1");
    const first = data.result && data.result[0];
    return { ok: true, message: first ? `Connected. First tenant: ${first.name || first.id}.` : "Connected, but ChirpStack has no tenant yet." };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Checks an API key of ONE tenant against ChirpStack (Settings > Tenant Keys). Uses only the key it is given, never the saved
// connection token, and only the ChirpStack address of the saved settings (a user cannot send the server to another address).
// The key must be accepted by ChirpStack AND be allowed to read the applications of this tenant (a key of another tenant is refused).
// -> { ok: true, tenantName, applicationCount } or { ok: false, kind: "no-address" | "rejected" | "unreachable" | "error", error }
async function validateTenantKey({ tenantId, apiToken }) {
  const apiUrl = settings.get().apiUrl;
  if (!apiUrl) return { ok: false, kind: "no-address", error: "Set the ChirpStack REST API address (CHIRPSTACK_API_URL) in backend/.env first." };
  const cfg = { apiUrl, apiToken };
  let applicationCount = null;
  try {
    const data = await requestWith(cfg, "GET", `/api/applications?tenant_id=${encodeURIComponent(tenantId)}&limit=1`);
    const n = Number(data.totalCount);
    applicationCount = Number.isFinite(n) ? n : null;
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      return { ok: false, kind: "rejected", error: "ChirpStack rejected this API token for this tenant. Check that the token is correct, still active, and was created in this tenant." };
    }
    if (err.status === 404) return { ok: false, kind: "error", error: "ChirpStack does not know this Tenant ID." };
    if (!err.status) return { ok: false, kind: "unreachable", error: err.message };
    return { ok: false, kind: "error", error: err.message };
  }
  // the tenant name, when this key is allowed to read it (not every key may: that is not an error)
  let tenantName = "";
  try {
    const t = await requestWith(cfg, "GET", `/api/tenants/${encodeURIComponent(tenantId)}`);
    tenantName = (t.tenant && t.tenant.name) || "";
  } catch { /* the key works for applications, which is what the dashboard needs */ }
  return { ok: true, tenantName, applicationCount };
}

// The connection check of the Network page, kept like the lists: a page load answers from memory (and re-checks in the background
// when the answer is older than the cache time); fresh = true (Refresh / Test Connection) always asks ChirpStack now.
// -> { value: { ok, message | error }, stale }
const PROBE_TIMEOUT_MS = 4000;
function probeConnection({ fresh = false } = {}) {
  const loader = async () => {
    const eff = settings.get();
    // no tenant set: use the shared first-tenant lookup instead of a lookup of its own
    const tenantId = eff.tenantId || (await getTenantId().catch(() => ""));
    return testConnection({ apiUrl: eff.apiUrl, apiToken: eff.apiToken, tenantId, timeoutMs: PROBE_TIMEOUT_MS });
  };
  if (fresh) dropList("probe");
  return getList("probe", loader);
}

// ── device queue (downlinks waiting in ChirpStack) ───────
// ChirpStack v4 can only empty a device's whole queue, not remove one item. To take some downlinks out, the queue is read,
// emptied, and every other item is put back in its old order.
async function listDeviceQueue(devEui) {
  const data = await request("GET", `/api/devices/${devEui}/queue`);
  return data.result || [];
}

// remove = [{ fPort, data (base64) }]: the queued items to take out (each matches one item of the queue, oldest first).
// -> { removed, notInQueue, requeued, warning? }   Throws a ChirpstackError (409) when an item that waits for its acknowledgement
// would be lost, because putting it back would send it a second time.
async function removeFromDeviceQueue(devEui, remove) {
  const items = await listDeviceQueue(devEui);
  const taken = new Set();
  for (const r of remove) {
    const i = items.findIndex((q, idx) => !taken.has(idx) && !q.isPending && Number(q.fPort) === Number(r.fPort) && String(q.data || "") === String(r.data || ""));
    if (i >= 0) taken.add(i);
  }
  const out = { removed: taken.size, notInQueue: remove.length - taken.size, requeued: 0 };
  if (!taken.size) return out;   // already sent (or removed in ChirpStack): nothing to do there
  const keep = items.filter((_, idx) => !taken.has(idx));
  if (keep.some((q) => q.isPending)) {
    throw new ChirpstackError("Another downlink of this device is waiting for its acknowledgement in ChirpStack. Try again when it is acknowledged (or has timed out).", 409);
  }
  await request("DELETE", `/api/devices/${devEui}/queue`);
  for (const q of keep) {
    try {
      await request("POST", `/api/devices/${devEui}/queue`, {
        queueItem: { devEui, confirmed: !!q.confirmed, fPort: Number(q.fPort), data: q.data || "" },
      });
      out.requeued++;
    } catch (err) {
      out.warning = `${keep.length - out.requeued} other downlink(s) could not be put back into the ChirpStack queue: ${err.message}`;
      break;
    }
  }
  return out;
}

// Fill the lists, the connection check and the tenant in use in the background (when the server starts and after a settings change),
// so the first screen that needs them is instant. A fresh entry is left alone; an old one is refreshed.
function warmLists() {
  if (!isEnabled()) return;
  getList("applications", loadApplications).catch(() => {});
  getList("profiles", loadProfiles).catch(() => {});
  // a key of one tenant is refused here: remembered (see listTenants), and the tenant itself is read instead
  listTenants().catch(() => {
    getTenantId().then((id) => getTenantCached(id)).catch(() => {});
  });
  probeConnection().catch(() => {});
}

// Keeps everything the Network page shows in memory all the time (refreshed every KEEP_WARM_MS in the background), so the page
// reads only memory and never waits for ChirpStack, however slow ChirpStack is. Started once by server.js.
const KEEP_WARM_MS = 10000;
let keepWarmTimer = null;
function startKeepWarm() {
  if (keepWarmTimer) return;
  warmLists();
  keepWarmTimer = setInterval(warmLists, KEEP_WARM_MS);
  if (keepWarmTimer.unref) keepWarmTimer.unref();   // never keeps the process alive on its own
}


// ── LoRaWAN frames (the "LoRaWAN frames" tab of a device in the ChirpStack UI) ──
// Devices of one application (name + DevEUI)
async function listApplicationDevices(applicationId) {
  const out = [];
  const limit = 1000;
  for (let offset = 0; offset < 10000; offset += limit) {
    const data = await request("GET", `/api/devices?application_id=${encodeURIComponent(applicationId)}&limit=${limit}&offset=${offset}`);
    const rows = data.result || [];
    for (const d of rows) if (d.devEui) out.push({ devEui: String(d.devEui).toLowerCase(), name: d.name || "" });
    if (rows.length < limit) break;
  }
  return out;
}

// Address of the ChirpStack server itself (gRPC-web, the port the ChirpStack web UI uses, 8080 by default).
// The gRPC address (CHIRPSTACK_GRPC_URL in .env) if set, else the host of the REST address with port 8080.
function grpcBaseUrl() {
  const s = settings.get();
  if (s.grpcUrl) return s.grpcUrl;
  try {
    const u = new URL(s.apiUrl);
    u.port = "8080";
    return u.origin;
  } catch {
    return "";
  }
}

// grpc-status code -> ChirpstackError
function grpcError(code, message) {
  const msg = message || `gRPC error ${code}`;
  if (code === 16 || code === 7) return new ChirpstackError(`ChirpStack rejected the API key (${msg}). Save a valid key in Settings > Tenant Keys and activate that tenant on the Topology page.`, code === 16 ? 401 : 403);
  if (code === 5) return new ChirpstackError(`Device not found in ChirpStack (${msg})`, 404, false, true);
  if (code === 14) return new ChirpstackError(`ChirpStack is not available (${msg})`, 503);
  const e = new ChirpstackError(code === 12 ? `ChirpStack does not offer the frame stream at this address (gRPC error 12, unimplemented). Check that the gRPC address (CHIRPSTACK_GRPC_URL in backend/.env) points to the ChirpStack v4 server (usually port 8080).` : msg, 500);
  e.grpcCode = code;
  return e;
}

// The ChirpStack UI reads the frames with api.InternalService/StreamDeviceFrames. Older/other builds are tried as a fallback.
const FRAME_STREAM_PATHS = ["/api.InternalService/StreamDeviceFrames", "/api.DeviceService/StreamFrames"];

async function streamDeviceFrames(devEui, opts) {
  let last;
  for (const path of FRAME_STREAM_PATHS) {
    try {
      return await streamFramesAt(path, devEui, opts);
    } catch (err) {
      if (err && err.grpcCode === 12) { last = err; continue; }   // unimplemented: this path does not exist on that server
      throw err;
    }
  }
  throw last;
}

// The LoRaWAN frames of a device ("LoRaWAN frames" tab of the ChirpStack UI), read through gRPC-web.
// ChirpStack sends its recent frames first, then new ones as they happen. onMessage gets { id, time, description, body, properties }.
// Resolves when the stream ends or `signal` is aborted; throws a ChirpstackError when it cannot be opened or breaks.
async function streamFramesAt(path, devEui, { signal, onMessage }) {
  const base = grpcBaseUrl();
  const url = `${base}${path}`;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/grpc-web+proto",
        Accept: "application/grpc-web+proto",
        "X-Grpc-Web": "1",
        Authorization: `Bearer ${settings.get().apiToken}`,
      },
      body: encodeStreamFramesRequest(devEui),
      signal,
    });
  } catch (err) {
    if (signal && signal.aborted) return;
    throw new ChirpstackError(`Cannot reach the ChirpStack server at ${base} (${err.cause?.code || err.name || err.message}). Set the gRPC address (CHIRPSTACK_GRPC_URL in backend/.env) to the ChirpStack server address (usually port 8080).`);
  }
  if (!res.ok) {
    if (res.status === 404) {
      throw new ChirpstackError(`ChirpStack gRPC-web API not found at ${base}. Set the gRPC address (CHIRPSTACK_GRPC_URL in backend/.env) to the ChirpStack server address (usually http://<server>:8080, not the REST proxy port 8090).`, 404);
    }
    if (res.status === 401 || res.status === 403) throw grpcError(res.status === 401 ? 16 : 7, `HTTP ${res.status}`);
    throw new ChirpstackError(`ChirpStack answered HTTP ${res.status} for the frame stream`, res.status);
  }
  const early = res.headers.get("grpc-status"); // a refused call has no body, only this header
  if (early && early !== "0") throw grpcError(Number(early), decodeURIComponent(res.headers.get("grpc-message") || ""));

  const reader = new GrpcWebReader();
  try {
    for await (const chunk of res.body) {
      for (const item of reader.push(chunk)) {
        if (item.type === "trailers") {
          if (item.status !== 0) throw grpcError(item.status, item.message);
        } else {
          onMessage(decodeLogItem(item.data));
        }
      }
    }
  } catch (err) {
    if (signal && signal.aborted) return;
    if (err instanceof ChirpstackError) throw err;
    throw new ChirpstackError(`The ChirpStack frame stream was interrupted (${err.cause?.code || err.message})`);
  }
}

module.exports = {
  probeConnection,
  getTenantCached,
  listDeviceQueue,
  removeFromDeviceQueue,
  ChirpstackError,
  listApplicationDevices,
  streamDeviceFrames,
  listApplications,
  createApplication,
  findApplication,
  updateApplication,
  deleteApplication,
  listDeviceProfilesDetailed,
  createDeviceProfile,
  findDeviceProfile,
  updateDeviceProfile,
  deleteDeviceProfile,
  isEnabled,
  defaultDeviceProfileId,
  testConnection,
  validateTenantKey,
  resetCaches,
  listTenants,
  peekTenants,
  findTenant,
  createTenant,
  updateTenant,
  deleteTenant,
  tenantInUse: getTenantId,
  createGateway,
  updateGateway,
  deleteGateway,
  setGatewayLocation,
  createDevice,
  updateDevice,
  replaceDevice,
  deleteDevice,
  listDeviceProfiles,
  isStaleResult,
  warmLists,
  startKeepWarm,
};
