const UserPreference = require("../models/UserPreference");

// The Profile of the signed-in user (Settings > Profile; "Admin Profile" for the admin): photo, display name, e-mail and address.
// Kept per username in the same record as the theme, so it follows the user to every browser and device.

// (a manager / user is stored as "manager:<e-mail>" / "user:<e-mail>", the same key the theme uses, so nobody shares a profile with the admin or the other role)
const usernameOf = (req) => {
  const u = req.user;
  if (!u || !u.username) return "dev";
  return u.role === "manager" || u.role === "user" ? `${u.role}:${u.username}` : u.username;
};

const MAX_PHOTO_BYTES = 1024 * 1024;   // "Maximum file size 1MB" in the UI
// a base64 data URL grows the file by 4/3; the prefix is at most 27 characters
const MAX_PHOTO_CHARS = Math.ceil((MAX_PHOTO_BYTES * 4) / 3) + 64;
const PHOTO = /^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FIELDS = { fullName: 100, email: 254, addressLabel: 100, address: 300 };

const shape = (doc) => ({
  fullName: (doc && doc.fullName) || "",
  email: (doc && doc.email) || "",
  addressLabel: (doc && doc.addressLabel) || "",
  address: (doc && doc.address) || "",
  photo: (doc && doc.photo) || "",
});

// GET /api/profile  -> { fullName, email, addressLabel, address, photo }   (empty strings until saved)
const getProfile = async (req, res, next) => {
  try {
    const doc = await UserPreference.findByUsername(usernameOf(req));
    res.json(shape(doc));
  } catch (err) {
    next(err);
  }
};

// PUT /api/profile   Body: { fullName, email, addressLabel, address, photo }  -> the saved profile
const setProfile = async (req, res, next) => {
  const body = req.body || {};
  const clean = {};
  for (const [key, max] of Object.entries(FIELDS)) {
    const v = body[key];
    if (v === undefined || v === null) { clean[key] = ""; continue; }
    if (typeof v !== "string") return res.status(400).json({ error: `Invalid ${key}` });
    clean[key] = v.trim();
    if (clean[key].length > max) return res.status(400).json({ error: `${key} is too long (maximum ${max} characters)` });
  }
  if (!clean.fullName) return res.status(400).json({ error: "Full name is required" });
  if (!clean.email) return res.status(400).json({ error: "Email address is required" });
  if (!EMAIL.test(clean.email)) return res.status(400).json({ error: "Enter a valid email address" });

  const photo = body.photo === undefined || body.photo === null ? "" : body.photo;
  if (typeof photo !== "string") return res.status(400).json({ error: "Invalid photo" });
  if (photo !== "") {
    if (photo.length > MAX_PHOTO_CHARS) return res.status(400).json({ error: "The photo is larger than 1 MB" });
    if (!PHOTO.test(photo)) return res.status(400).json({ error: "The photo must be a JPG, PNG or GIF image" });
  }
  clean.photo = photo;

  try {
    await UserPreference.save(usernameOf(req), clean);
    res.json(shape(clean));
  } catch (err) {
    next(err);
  }
};

module.exports = { getProfile, setProfile, MAX_PHOTO_BYTES };
