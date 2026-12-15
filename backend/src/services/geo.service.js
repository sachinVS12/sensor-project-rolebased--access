// Where is the person looking at the dashboard?
//   - ipLocation(): a city-level position from the visitor's public IP address (works over plain http and on any device)
//   - reverseGeocode(): the place name of exact coordinates the browser gave (OpenStreetMap Nominatim)
// The lookups run on the server because the page's CSP only lets the browser talk to this server.
// Results are cached in memory so the free services are not hit on every page load.

const net = require("net");

const TIMEOUT_MS = 4500;
const IP_TTL_MS = 10 * 60 * 1000;
const REV_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 500;
const UA = "sensors-dashboard/1.0 (location lookup)";

const cache = new Map(); // key -> { value, expires }
function cacheGet(key, now = Date.now()) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expires <= now) { cache.delete(key); return undefined; }
  return hit.value;
}
function cacheSet(key, value, ttl, now = Date.now()) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: now + ttl });
}

// "::ffff:192.168.1.5" -> "192.168.1.5"; "::1" stays; anything that is not an IP -> ""
function cleanIp(raw) {
  let ip = String(raw || "").trim();
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  const pct = ip.indexOf("%"); // IPv6 zone id
  if (pct > 0) ip = ip.slice(0, pct);
  return net.isIP(ip) ? ip : "";
}

// loopback, LAN, link-local, CGNAT and unique-local addresses cannot be located on the internet
function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (!v) return true;
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const low = ip.toLowerCase();
  return low === "::1" || low === "::" || low.startsWith("fe80") || low.startsWith("fc") || low.startsWith("fd");
}

async function getJson(url, headers = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json", "User-Agent": UA, ...headers } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));
const validCoords = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

// Each provider turns one reply into { ip, lat, lng, city, region, country } or throws.
// A "target" of "" asks the service about the caller (this server's own public address).
const PROVIDERS = [
  {
    name: "ipwho.is",
    url: (t) => `https://ipwho.is/${t}`,
    parse: (d) => {
      if (!d || d.success === false) throw new Error((d && d.message) || "no result");
      return { ip: d.ip, lat: num(d.latitude), lng: num(d.longitude), city: d.city, region: d.region, country: d.country };
    },
  },
  {
    name: "ipapi.co",
    url: (t) => `https://ipapi.co/${t ? t + "/" : ""}json/`,
    parse: (d) => {
      if (!d || d.error) throw new Error((d && d.reason) || "no result");
      return { ip: d.ip, lat: num(d.latitude), lng: num(d.longitude), city: d.city, region: d.region, country: d.country_name };
    },
  },
  {
    name: "ip-api.com",
    url: (t) => `http://ip-api.com/json/${t}?fields=status,message,country,regionName,city,lat,lon,query`,
    parse: (d) => {
      if (!d || d.status !== "success") throw new Error((d && d.message) || "no result");
      return { ip: d.query, lat: num(d.lat), lng: num(d.lon), city: d.city, region: d.regionName, country: d.country };
    },
  },
];

// ip: the visitor's address as Express sees it (req.ip). Returns
// { lat, lng, city, region, country, ip, source, approximate: true, lan }
async function ipLocation(rawIp, { getter = getJson, providers = PROVIDERS } = {}) {
  const ip = cleanIp(rawIp);
  const lan = !ip || isPrivateIp(ip);
  // A visitor on the same network as this server (LAN / localhost) shares the server's public address,
  // so asking the services about "the caller" gives the right city for them too.
  const target = lan ? "" : ip;
  const key = "ip:" + (target || "self");
  const hit = cacheGet(key);
  if (hit) return { ...hit, lan };

  let lastErr;
  for (const p of providers) {
    try {
      const r = p.parse(await getter(p.url(target)));
      if (!validCoords(r.lat, r.lng)) throw new Error("no coordinates");
      const out = {
        lat: r.lat, lng: r.lng, city: r.city || "", region: r.region || "", country: r.country || "",
        ip: r.ip || target || "", source: p.name, approximate: true,
      };
      cacheSet(key, out, IP_TTL_MS);
      return { ...out, lan };
    } catch (err) {
      lastErr = err;
    }
  }
  const e = new Error("Could not find the location from the IP address" + (lastErr ? ` (${lastErr.message})` : ""));
  e.code = "GEO_UNAVAILABLE";
  throw e;
}

// Place name of exact coordinates (from the browser's own position)
async function reverseGeocode(lat, lng, { getter = getJson } = {}) {
  if (!validCoords(lat, lng)) {
    const e = new Error("Invalid coordinates"); e.code = "BAD_COORDS"; throw e;
  }
  const key = `rev:${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const d = await getter(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&lat=${lat}&lon=${lng}`);
  const a = (d && d.address) || {};
  const out = {
    city: a.city || a.town || a.village || a.suburb || a.municipality || a.county || "",
    region: a.state || a.state_district || "",
    country: a.country || "",
  };
  cacheSet(key, out, REV_TTL_MS);
  return out;
}

// The visitor's IP. Express fills req.ip from X-Forwarded-For only when "trust proxy" allows it (see app.js).
const clientIp = (req) => cleanIp(req.ip || (req.socket && req.socket.remoteAddress));

module.exports = { ipLocation, reverseGeocode, clientIp, cleanIp, isPrivateIp, validCoords, PROVIDERS, _cache: cache };
