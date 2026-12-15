const { query } = require("../config/db");
const { toDoc, defineTable } = require("../db/helpers");

// Settings of one signed-in user, kept on the server so they follow the user to every browser and device (table user_preferences):
// the colour theme (Settings > Theme Customizer, the id of the theme, e.g. "midnight-dark"), and the Admin Profile
// (Settings > Admin Profile: name, e-mail, address, photo as a small data URL of at most 1 MB, "" = show the initials).
const table = defineTable("user_preferences", {
  columns: ["username", "theme", "fullName", "email", "addressLabel", "address", "photo"],
  timestamps: true,
});

module.exports = {
  ...table,
  findByUsername: async (username) => toDoc((await query("SELECT * FROM user_preferences WHERE username = $1", [username])).rows[0]),
  // writes only the given fields of this user's record (creates the record the first time)
  save: (username, fields) => table.upsert("username", { username, ...fields }),
};
