# API reference

Base path `/api`. Every route except `/api/auth/*` needs the login session cookie (`401 Not logged in` without it). A **manager** or **user** session may call only `GET /dashboard`, `GET /nodes` (the list), `GET /latest`, `GET /geo` and `GET` / `PUT /preferences`; everything else answers `403 { error }` (the list is `backend/src/config/rolePermissions.js`). All bodies and replies are JSON. Errors are always `{ "error": "message" }` with a matching status
(400 bad input, 404 unknown id, 409 duplicate, 502 ChirpStack not reachable / refused).

## IDs

Everything is referenced by an ID, never by a name. Names are only for display and are looked up from the ID.

| What | ID | Format | Where it comes from |
|---|---|---|---|
| Device (node) | `_id` | UUID | this dashboard |
| Device on the LoRaWAN side | `devEui` | 16 hex, lower case | the device; it is also the ID in ChirpStack |
| Gateway | `_id` | UUID | this dashboard (`gatewayEui` is its ID in ChirpStack) |
| Downlink | `_id` | UUID | this dashboard |
| Application | `id` | UUID | ChirpStack |
| Device profile | `id` | UUID | ChirpStack |

A malformed ID in the URL (`/api/nodes/xyz`) is a `400 Invalid id`, never a server error.

DevEUIs travel in query strings (`?devEui=...`); the UI sends them lower case and URL-encoded, and the server lower-cases them.
The addresses of the web screens (`/admin/dashboard`, ...) are listed in the README, "Web addresses".

How things point to each other:

```
Device ── applicationId ──▶ Application (ChirpStack)
       ── deviceProfileId ─▶ Device profile (ChirpStack)
       ── gatewayId ───────▶ Gateway (this dashboard, optional)
Downlink / Feed data / Uplink data ── devEui ──▶ Device
```

* Creating or editing a device checks every ID it points to: `gatewayId` must be an existing gateway; with ChirpStack
  sync on, `applicationId` and `deviceProfileId` must exist in ChirpStack. Nothing is created for a bad reference.
* Replies that contain a device also contain `gatewayName` (looked up from `gatewayId`), so renaming a gateway never
  leaves a stale name on a device. Downlink and feed-data replies show the device's **current** name.
* A device can carry an optional `joinEui` (16 hex characters, stored lower case, `""` = none); with ChirpStack sync on it is sent as the device's Join EUI. The Application Key (`appKey`, 32 hex) is write-only: sent to ChirpStack, never stored or returned here.
* Editing a device's `devEui` moves its feed data, downlinks and saved uplinks to the new DevEUI (so the Queue still finds its
  Frame Ports and the Task page keeps its history); the uplinks keep the device name they were saved with.
* Deleting a gateway clears `gatewayId` on its devices (reply: `nodesUnlinked`).
  Deleting an application deletes its devices in ChirpStack and in the dashboard (reply: `devicesRemoved`).
* Devices saved by an older version (gateway stored by name) are converted to `gatewayId` when the server starts.

## Devices  `/api/nodes`

| Method | Path | Body / query | Reply |
|---|---|---|---|
| GET | `/nodes` | | list of devices |
| GET | `/nodes/:id` | | one device |
| POST | `/nodes` | `deviceName`, `devEui`, `applicationId`, optional `mode` (OTAA/ABP), `gatewayId`, `deviceProfileId`, `appKey`, `isDisabled` (default `false`) | 201 `{ node, chirpstack }` |
| PUT | `/nodes/:id` | same as POST (no `deviceProfileId` = keep the current one, no `isDisabled` = keep the current state) | `{ node, chirpstack }` |
| PATCH | `/nodes/:id/disabled` | `isDisabled` (`true` = disabled, `false` = enabled) | `{ message, node, chirpstack }`. The enable / disable switch: ChirpStack's `is_disabled` flag is set first, the dashboard saves the state only when that worked (`502` otherwise, nothing changed). A disabled device stays in the list; ChirpStack ignores its uplinks. Every device in the replies has `isDisabled` |
| DELETE | `/nodes/:id` | | `{ chirpstack }` |

Device: `{ _id, deviceName, devEui, applicationId, deviceProfileId, gatewayId, gatewayName, mode, mqttTopic, createdAt }`
(`gatewayId` is `""` when there is no gateway; `mqttTopic` is generated from `applicationId` and `devEui`).

## Gateways  `/api/gateways`

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/gateways` | | list |
| GET | `/gateways/:id` | | one gateway |
| POST | `/gateways` | `gatewayName`, `gatewayEui`, `destinationIp`, `port`, `mode` (local/cloud), optional `regionId` | 201 `{ gateway, chirpstack }` |
| PUT | `/gateways/:id` | same as POST | `{ gateway, chirpstack }` |
| DELETE | `/gateways/:id` | | `{ nodesUnlinked, chirpstack }` |

## Companies  `/api/companies`

A company is a name plus the network allocated to it. A network is a ChirpStack tenant saved in Settings > Tenant Keys (the same list as `GET /api/network/saved-tenants`). The browser sends only `networkId`; the server looks up the name.

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/companies` | | list `[{ _id, companyName, networkId, networkName, networkSaved, createdAt, updatedAt }]` (`networkName` is the current tenant name; `networkSaved` is false when the tenant is no longer saved) |
| GET | `/companies/:id` | | one company |
| POST | `/companies` | `companyName` (1-100 characters, unique ignoring case), `networkId` (a saved tenant) | 201 the company |
| PUT | `/companies/:id` | same as POST (a company may keep a network that is no longer saved) | the company |
| DELETE | `/companies/:id` | | `{ message }` (the network is not touched) |

A network (tenant ID) can be allocated to one company only.

Errors: 400 missing / too long name or a network that is not saved, 404 unknown company, 409 `{ error, field }` where `field` is `companyName` (name already used) or `networkId` (the tenant ID is already assigned to another company; the error names that company). A database that already has two companies on one network still starts; the one-company-per-network index is created once those rows are fixed.

## Applications  `/api/applications`  (ChirpStack, needs sync on)

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/applications` | | `[ { id, name, description, createdAt, updatedAt } ]` |
| GET | `/applications/:id` | | `{ id, name, description }` |
| POST | `/applications` | `name`, optional `description` | 201 `{ id, name }` |
| PUT | `/applications/:id` | `name`, optional `description` | `{ id, name }` |
| DELETE | `/applications/:id` | | `{ devicesRemoved }` |

## Device profiles  `/api/device-profiles`  (ChirpStack, needs sync on)

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/device-profiles` | | list |
| GET | `/device-profiles/:id` | | one profile (form fields) |
| POST | `/device-profiles` | `name`, `region`, `macVersion`, `regParamsRevision`, `uplinkInterval`, ... | 201 `{ id, name }` |
| PUT | `/device-profiles/:id` | same as POST | `{ id, name }` |
| DELETE | `/device-profiles/:id` | | `{ message }` |

## Downlinks, feed data, other

| Method | Path | Notes |
|---|---|---|
| GET | `/downlinks?devEui=&status=` | the device is given by `devEui` |
| POST | `/downlinks` | body has `devEui` (the application is taken from the device) |
| DELETE | `/downlinks/:id` | removes the entry; a still-queued one is taken out of ChirpStack's device queue too (409 when another downlink of the device awaits its ack) |
| DELETE | `/downlinks/message/:messageId` | the same for every chunk of one message (used by the Task page) |
| GET / POST / DELETE | `/feed-data?devEui=` | rows per device (`devEui` is required) |
| GET | `/latest` | last saved uplink of every device |
| GET | `/dashboard` | gateway status and chart data |
| GET | `/chirpstack/status` | `{ enabled, defaultDeviceProfileId, deviceProfiles }` |

Live data: WebSocket `/socket` sends every uplink as `{ deviceName, devEui, topic, ... }`; the screens filter by `devEui`.

## Health  `/api/health`  (no login)

| Method | Path | Answer |
|---|---|---|
| GET | `/api/health` | 200 `{ status: "ok", database: "ok", mqtt: "connected" \| "disconnected", uptimeSeconds }`; 503 `{ status: "error", database: "unreachable", ... }` when PostgreSQL does not answer within 2 s |

## Login  `/api/auth`

| Method | Path | Body | Reply |
|---|---|---|---|
| POST | `/auth/login` | `username`, `password` (the admin's username, or the e-mail of a manager / user) | `{ user: { username, role, name? } }` and a session cookie; `role` is `admin`, `manager` or `user`; 401 for a wrong login, 429 after 10 attempts in 15 minutes |
| GET | `/auth/me` | | `{ user: { username, role, name? } }`, or 401 when not logged in (also when a manager / user was deleted or got a new password) |
| POST | `/auth/logout` | | clears the cookie and ends the session on the server too |
| POST | `/auth/forgot` | `{ identifier }` (username or email) | emails a reset link; always the same answer (`503` if email is not set up) |
| POST | `/auth/reset/code` | `{ token }` (from the link) | emails a 6-digit code (`429` while waiting, `400` if the link is invalid or expired) |
| POST | `/auth/reset` | `{ token, code, password }` | changes the password (`400` wrong code / weak password; 5 wrong codes cancel the link) |

## User settings  `/api/preferences`

The settings of the signed-in user, stored per username in PostgreSQL (table `user_preferences`), so they follow the user to every browser and device.

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/preferences` | | `{ theme }`: the theme id the user chose (e.g. `midnight-dark`), or `null` if none yet |
| PUT | `/preferences` | `{ theme }` | `{ theme }`; `400 Invalid theme` unless it is a short lower-case slug |

## Admin Profile  `/api/profile`

The profile of the signed-in user (Settings > Admin Profile; "Profile" for a manager / user, who may call this route for their own profile only), stored per username in the same PostgreSQL row as the theme (table `user_preferences`).

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/profile` | | `{ fullName, email, addressLabel, address, photo }`; empty strings until the first save. `photo` is a `data:image/...;base64,...` URL or `""` |
| PUT | `/profile` | `{ fullName, email, addressLabel, address, photo }` | the saved profile. `400` when the full name or email is missing, the email is not valid, a text is too long (name 100, label 100, address 300, email 254), or the photo is not a JPG / PNG / GIF data URL of at most 1 MB. Saving without `photo` removes the photo |

<<<<<<< HEAD
## Digital Meters  `/api/digital-meters`

Digital Meters page. **Admin only**: a manager / user session gets `403` (the route is not in `config/rolePermissions.js`). Table `digital_meters`.

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/digital-meters` | | list `[{ _id, meterName, meterId, meterType, location, status, notes, createdAt, updatedAt }]`, oldest first |
| GET | `/digital-meters/:id` | | one meter |
| POST | `/digital-meters` | `meterName` (1-100 characters), `meterId` (serial number, 1-50), `meterType` (`Electricity` / `Water` / `Gas` / `Other`, default `Electricity`), `location` (up to 200), `status` (`active` / `inactive`, default `active`), `notes` (up to 500) | 201 the meter |
| PUT | `/digital-meters/:id` | same as POST | the meter |
| DELETE | `/digital-meters/:id` | | `{ message }` |

Errors: 400 missing / too long / invalid value, 404 unknown meter, 409 `{ error, field }` where `field` is `meterName` or `meterId` (each is unique, ignoring upper / lower case).

=======
>>>>>>> origin/main
## Tenants and network  `/api/tenants`, `/api/network`

Network page. All routes need the login session. They answer `400 { error }` while ChirpStack sync is off, `403 { error }` when ChirpStack refuses the key (listing, creating, editing and deleting tenants needs an **admin** API key, not a key of one tenant; ChirpStack answers "Unauthenticated" with an empty message for both a wrong key and a key that is not allowed, so the message names both), and `502 { error: "ChirpStack: ..." }` when ChirpStack cannot be reached or fails. `:id` is a ChirpStack UUID (`400` otherwise).

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/tenants` | | `[{ id, name, description, canHaveGateways, maxGatewayCount, maxDeviceCount, createdAt, updatedAt }]`. `0` for a maximum means unlimited |
| POST | `/tenants` | `{ name, description?, canHaveGateways?, privateGatewaysUp?, privateGatewaysDown?, maxDeviceCount?, maxGatewayCount?, tags?, devAddrPrefixes? }`. Name 1-100 characters, description up to 500, the switches are off unless `true`, counts whole numbers 0-1,000,000 (0 = unlimited), `tags` an object of key / value text (at most 50, key 1-100 characters, value up to 200), `devAddrPrefixes` a list of up to 20 prefixes like `0000ff00/24` (8 hex characters, `/`, length 1-32; no duplicates; ChirpStack also checks them against its DevAddr pool) | `201 { message, id, name }`. `409` when the name exists, `400` for an invalid form |
| GET | `/tenants/:id` | | `{ id, name, description, canHaveGateways, privateGatewaysUp, privateGatewaysDown, maxDeviceCount, maxGatewayCount, tags, devAddrPrefixes }` (what the edit form is filled with), `404` if unknown |
| PUT | `/tenants/:id` | the same as POST | `{ message, id, name }`. The form replaces the tags and prefixes (send empty ones to remove them); anything else ChirpStack stores on the tenant is kept |
| DELETE | `/tenants/:id` | | `{ message }`. `409` for the tenant the dashboard works with ("in use"; it is chosen on the Topology page). ChirpStack deletes everything inside the tenant too |
| GET | `/network?fresh=1` | | `{ enabled, apiUrl, connected, error, canManageTenants, tenant: { id, name, source } or null, counts: { tenants, applications, deviceProfiles }, tenants: [{ id, name }] or null }`. Answers within about 3 s from the server's cache; whatever ChirpStack has not answered yet is `null` and the reply carries `X-Stale: 1` (ask again shortly). `fresh=1` re-checks the connection instead of using the cached check. A refused tenant list (key of one tenant) is remembered for 5 minutes or until the connection changes. `canManageTenants` is `true` for an admin API key, `false` when ChirpStack works but refuses the tenant list (a key of one tenant), `null` when not known. `connected` comes from the connection check (cached like the lists), `error` says why it is not, `source` is `"Settings"`, `".env"` or `"first tenant"`, a count is `null` when it could not be read. The token is never part of the answer |
| GET | `/network/active` | | `{ enabled, tenant: { id, name, source } or null }`: only the tenant the dashboard works with, for the Topology page. Makes no ChirpStack call of its own (the ID comes from the settings; only when no tenant is set anywhere is the first tenant looked up, once). `name` is filled in when the tenant list is already in memory, otherwise it is empty |

## Visitor location  `/api/geo`

Needs the login session. Used by the place pill in the top bar. The lookups run on the server (the page's CSP only lets the browser talk to this server) and are cached in memory.

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/geo` | | The approximate position of the visitor from their IP address: `{ lat, lng, city, region, country, ip, source, approximate: true, lan }`. A visitor on the same network as the server (LAN / localhost) shares the server's public address, so that one is used (`lan: true`). `502` when no lookup service answered |
| GET | `/geo?lat=..&lng=..` | | The place name of exact browser coordinates: `{ lat, lng, city, region, country, source: "browser", approximate: false }`. `400` for invalid coordinates |

The visitor's IP is `req.ip`. Behind nginx set `TRUST_PROXY=1` in `.env`; without it only a proxy on the same computer (the Vite dev server) is believed. The server needs internet access to reach the lookup services (ipwho.is, ipapi.co, ip-api.com, and OpenStreetMap Nominatim for place names).

## Topology  `/api/topology/:tenantId`

Topology page (the Network > Group > Node drawing). All routes need the login session. **Every tenant has its own drawing**: `:tenantId` is the ID of a ChirpStack tenant (a UUID, see `GET /api/tenants`; capitals are accepted and read as lowercase). The tenant is not looked up in ChirpStack, so a drawing can be read and saved while ChirpStack is down. Anything that is not a UUID answers `400 { error: "Invalid tenant ID" }`.

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/topology/:tenantId` | | `{ tenantId, nodes, edges, updatedAt }`. `nodes` are `{ id, type: "network" \| "group" \| "node", position: { x, y }, data: { label } }`, `edges` are `{ id, source, target, sourceHandle, targetHandle }`. An empty drawing (`[]`, `[]`, `updatedAt: null`) until the first save of that tenant |
| PUT | `/topology/:tenantId` | `{ nodes, edges }` (the same shapes). Replaces the whole drawing of that tenant. At most 500 nodes and 1000 edges, ids up to 100 characters, names 1-100 characters, coordinates numbers within 1,000,000 | `{ ok: true, tenantId, savedAt }`. `400 { error }` when `nodes` or `edges` is not an array. `422 { error: "Invalid topology", details: [..] }` (at most 10 messages) when a rule is broken: an unknown type, a repeated id, an arrow to a missing box, an arrow other than Network > Group or Group > Node, or a Group / Node with more than one parent. Nothing is stored then. Fields other than the ones above are dropped |
| GET | `/topology/:tenantId/tree` | | `[{ id, name, groups: [{ id, name, nodes: [{ id, name }] }] }]`: every Network of that tenant with its Groups and their Nodes |

## ChirpStack settings  `/api/settings`

The lock and the old ChirpStack connection settings (there is no Settings tab for them any more; tenants are activated with `POST /settings/tenant-credentials/:id/activate`). All routes need the login session. The saved values win over `backend/.env`; an empty value means "use `.env`". The API token is never returned.

**The lock.** `GET`, `PUT` and `POST /settings/chirpstack/test` also need the tab to be unlocked, otherwise they answer `403 { error, locked: true }`. The password is `CHIRPSTACK_TAB_PASSWORD_HASH` (a hash; wins) or `CHIRPSTACK_TAB_PASSWORD` (plain text) from `.env`, and the admin login password when both are empty. Unlocking sets a signed cookie (`sensors_cs_unlock`: HttpOnly, SameSite=Strict, only sent to `/api/settings`, tied to the logged-in user, valid `CHIRPSTACK_UNLOCK_MINUTES` minutes, default 10). It is signed with its own key, so a login cookie never unlocks and an unlock cookie never logs in.

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/settings/chirpstack/lock` | | `{ required, separatePassword, minutes }`. `required` is `false` only without a login (`AUTH_DISABLED=true`) and without a tab password |
| POST | `/settings/chirpstack/unlock` | `{ password }` | `{ unlocked: true, expiresAt }` and the cookie. `401 { error }` for a wrong password, `400` for a missing / too long one, `429` after 5 wrong passwords in 15 minutes from one address (a right password clears the count) |
| POST | `/settings/chirpstack/lock` | | `{ locked: true }`, the cookie is cleared |

The settings routes:

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/settings/chirpstack` | | `{ values: { apiUrl, tenantId }, env: { apiUrl, tenantId, tokenSet }, token: { set, source: "ui" or "env" or "none", hint, unreadable }, encrypted, enabled, updatedAt }`. `values` is what is saved, `env` what `.env` provides, `token.hint` the last 4 characters (only for tokens of 12+ characters), `token.unreadable` is `true` when the saved token cannot be decrypted (the secret changed), `encrypted` is `false` when no `AUTH_SECRET` / `SETTINGS_SECRET` is set (a saved token is then stored as plain text), `enabled` whether ChirpStack sync is on right now |
| PUT | `/settings/chirpstack` | any of `apiUrl` (an http(s) address, no user name), `tenantId` (a UUID), `apiToken` (a new token), `clearToken: true` | the same as GET. Fields that are missing stay as they are, `""` goes back to `.env`, an empty `apiToken` keeps the saved token, other fields are ignored. `400 { error }` for an invalid value. Takes effect at once: the cached ChirpStack lists and the detected tenant are dropped and loaded again |
| POST | `/settings/chirpstack/test` | optional `apiUrl`, `apiToken`, `tenantId` (what is typed; missing values use what is saved / `.env`) | `{ ok: true, message }` or `{ ok: false, error }` (always HTTP 200 when the body is valid). With a tenant it asks for its applications, without one for the tenant list |

## Database Backup  `/api/backup`

Settings > Database Backup. Both routes need the login session. A backup holds only the items below; the login password
(table `credentials`) and the password-reset records are never part of it.

| Item (`include` name) | PostgreSQL table | Holds |
|---|---|---|
| `gateways` | `gateways` | registered gateways |
| `devices` | `nodes` | registered devices |
| `admin` | `user_preferences` | admin profile (name, e-mail, address, photo) and theme |
| `receivedData` | `sensor_data` | every saved uplink |

| Method | Path | Query | Reply |
|---|---|---|---|
| GET | `/backup/summary` | | `{ generatedAt, windowDays, items: [{ key, label, count, sizeBytes, latest }], receivedPerDay: [{ day, count }], receivedPerGateway: [{ label, value }], receivedPerDevice: [{ label, value }] }`. `sizeBytes` is the size of the table with its indexes in PostgreSQL (all chunks of the hypertable with TimescaleDB) (`null` if it cannot be read), `latest` the newest entry (ISO time or `null`). The three `receivedPer...` lists cover the last 14 days (`receivedPerDay` has one zero-filled entry per UTC day; the other two the top 8) |
| GET | `/backup/download` | `include` = comma-separated item names (default: all four); `format` = `json` (default) or `csv` | the backup as a file, streamed record by record, so a large `receivedData` never has to fit in memory. `400` for an unknown item name, an empty `include` or an unknown `format`. If the database fails while the file is being sent, the connection is cut, so the browser reports a failed download instead of keeping a half file |

Formats:

* **`json`**: one file `sensors-backup-YYYYMMDD-HHMMSS.json`: `{ app, format: 1, exportedAt, note, data: { <item>: [records] }, counts: { <item>: n } }`. Keeps every field.
* **`csv`, one item**: one file `sensors-<item>-YYYYMMDD-HHMMSS.csv`.
* **`csv`, several items**: one file `sensors-backup-YYYYMMDD-HHMMSS.zip` with one `<item>.csv` per item (compressed while it is sent; a file or archive over 4 GB is refused, use JSON then).
* A CSV has fixed columns, starts with a UTF-8 byte order mark (Excel shows non-English text correctly) and uses CRLF line ends. The admin photo is not in the CSV (only a `hasPhoto` column); `decodedPayload` is written as JSON text and `decodedKind` is its `kind`. Text that a spreadsheet would run as a formula (starting with `=`, `+`, `-` or `@`) gets a leading `'`, so opening a backup in Excel can never run something a device or user typed; the raw `data` column is kept exactly. Excel cuts a cell at 32,767 characters, so a very large `decodedPayload` can be shortened there (use JSON for a complete copy).

The file is a copy for safekeeping and for reading elsewhere. There is no restore route: IDs and dates are written as text (`_id` as its 24-character hex string, dates as ISO times).

### Analysis (ChirpStack LoRaWAN frames)

| Method | Path | Query | What it does |
|---|---|---|---|
| GET | `/analysis/frames` | `applicationId` (and optional `devEui`) | live LoRaWAN frames from ChirpStack (gRPC-web `StreamFrames`) as server-sent events: `frame` (one frame: time, uplink/downlink, type, the ChirpStack chips such as DevAddr / DevEUI, FCnt, FPort, gateways with RSSI/SNR, frequency, SF, the ChirpStack JSON body), `status` (per device: listening / retrying / failed), `notice`, `devices`. Without `devEui`, every device of the application (the first 50, `ANALYSIS_MAX_DEVICES`). `503` if `CHIRPSTACK_API_URL` / `CHIRPSTACK_API_TOKEN` are not set |

The WebSocket `/socket` also needs the session cookie. Requests that change data are refused (403) when their `Origin` is another website.

## Lists from ChirpStack (cache)

`GET /api/applications`, `GET /api/device-profiles` and `GET /api/tenants` are answered from the server's memory when they can be, because every
ChirpStack call costs a round trip. A list younger than `CHIRPSTACK_LIST_CACHE_MS` (15 s) is returned as is; an older one is returned
at once with the header `X-Stale: 1` while the server refreshes it in the background (the UI asks again 1.5 s later). Creating,
editing or deleting an application / device profile / tenant through this API discards the list, so the next answer is never the old one.
Lists with more than 100 rows are read page by page. The server fills the lists when it starts. `GET /api/network` counts tenants,
applications and device profiles from the same lists, so a Network page load reads each list from ChirpStack at most once.
Its connection probe is the one fresh call; it gives up after 4 seconds (a normal call waits up to 10).
