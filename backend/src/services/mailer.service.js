// Sends e-mail through SMTP (nodemailer is loaded only when the first mail is sent).
function createMailer(cfg) {
  let transport = null;
  const configured = Boolean(cfg.SMTP_HOST && cfg.SMTP_FROM);

  async function send({ to, subject, text, html }) {
    if (!configured) throw new Error("SMTP is not configured");
    if (!transport) {
      const nodemailer = require("nodemailer");
      transport = nodemailer.createTransport({
        host: cfg.SMTP_HOST,
        port: cfg.SMTP_PORT,
        secure: cfg.SMTP_SECURE,
        auth: cfg.SMTP_USER ? { user: cfg.SMTP_USER, pass: cfg.SMTP_PASS } : undefined,
      });
    }
    await transport.sendMail({ from: cfg.SMTP_FROM, to, subject, text, html });
  }

  return { configured, send };
}

module.exports = { createMailer };
