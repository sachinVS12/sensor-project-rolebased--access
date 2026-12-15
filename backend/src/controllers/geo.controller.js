const geo = require("../services/geo.service");

// GET /api/geo                 -> the visitor's approximate position from their IP address
// GET /api/geo?lat=..&lng=..   -> the place name of exact coordinates the browser found
exports.locate = async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const hasCoords = req.query.lat !== undefined || req.query.lng !== undefined;
    if (hasCoords) {
      const lat = Number(req.query.lat), lng = Number(req.query.lng);
      if (!geo.validCoords(lat, lng)) return res.status(400).json({ error: "lat and lng must be valid coordinates" });
      const place = await geo.reverseGeocode(lat, lng);
      return res.json({ lat, lng, ...place, source: "browser", approximate: false });
    }
    const out = await geo.ipLocation(geo.clientIp(req));
    res.json(out);
  } catch (err) {
    if (err.code === "BAD_COORDS") return res.status(400).json({ error: err.message });
    res.status(502).json({ error: err.message || "Location lookup failed" });
  }
};
