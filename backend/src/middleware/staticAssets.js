// Cache rules for the built frontend (frontend/dist).
//   assets/*   file names carry a hash of their content (index-Ba_qP-5C.js), so a changed file has a new name:
//              the browser may keep them for a year and never asks the server again
//   *.html     always re-checked, so a new build is picked up on the next visit
//   the rest   (favicon, images) one hour
const path = require("path");

const YEAR = 60 * 60 * 24 * 365;

function setStaticHeaders(res, filePath) {
  const rel = filePath.split(path.sep).join("/");
  if (/\/assets\/[^/]+$/.test(rel)) res.setHeader("Cache-Control", `public, max-age=${YEAR}, immutable`);
  else if (rel.endsWith(".html")) res.setHeader("Cache-Control", "no-cache");
  else res.setHeader("Cache-Control", "public, max-age=3600");
}

module.exports = { setStaticHeaders };
