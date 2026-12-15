const env = require("../config/env");
const { auth } = require("./auth.instance");
const { createMailer } = require("./mailer.service");
const { createPasswordReset } = require("./passwordReset.service");

module.exports = createPasswordReset({
  auth,
  PasswordReset: require("../models/PasswordReset"),
  Credential: require("../models/Credential"),
  mailer: createMailer(env),
  config: env,
});
