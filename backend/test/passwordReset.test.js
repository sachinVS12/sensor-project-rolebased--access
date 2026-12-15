// Forgot password checks with fakes (no database, no mail server): node test/passwordReset.test.js
const assert = require('assert');
const { createAuth, hashPassword } = require('../src/services/auth.service.js');
const { createPasswordReset, maskEmail } = require('../src/services/passwordReset.service.js');

// fake models
const store = { resets: [], cred: null };
let nextId = 0;
const PasswordReset = {
  deleteAll: async () => { store.resets.length = 0; },
  create: async (d) => { const r = { _id: `r${++nextId}`, codeHash: '', codeExpiresAt: null, codeSentAt: null, codesSent: 0, attempts: 0, ...d }; store.resets.push(r); return { ...r }; },
  findByTokenHash: async (tokenHash) => { const r = store.resets.find((x) => x.tokenHash === tokenHash); return r ? { ...r } : null; },   // a copy, like a row read from the database
  update: async (id, fields) => { const r = store.resets.find((x) => x._id === id); Object.assign(r, fields); return { ...r }; },
};
const Credential = {
  save: async (key, passwordHash, changedAt) => { store.cred = { key, passwordHash, changedAt }; },
  findByKey: async () => store.cred,
};
const sent = [];
const mailer = { configured: true, send: async (m) => { sent.push(m); } };
let t = 1_000_000;
const config = { ADMIN_USERNAME: 'admin', ADMIN_EMAIL: 'Boss@Example.com', APP_URL: 'https://dash.example.com', RESET_LINK_MINUTES: 15 };
const auth = createAuth({ username: 'admin', passwordHash: hashPassword('old-password-1'), secret: 's', sessionHours: 1 });
let n = 0;
const svc = createPasswordReset({ auth, PasswordReset, Credential, mailer, config, now: () => t, randomToken: () => String(++n).repeat(64).slice(0, 64).replace(/[^a-f0-9]/g, 'a'), randomCode: () => '123456' });
const log = console.log; console.log = () => {};

const rejects = async (p, status, re) => { try { await p; } catch (e) { assert.strictEqual(e.status, status, e.message); if (re) assert.match(e.message, re); return; } assert.fail('should have been rejected'); };
const tokenFromMail = (m) => m.text.match(/token=([a-f0-9]{64})/)[1];

(async () => {
  // masking
  assert.strictEqual(maskEmail('boss@example.com').endsWith('@example.com'), true);
  assert.ok(!maskEmail('boss@example.com').includes('boss'));

  // unknown account: same silent answer, no mail
  await svc.requestLink('someone-else');
  assert.strictEqual(sent.length, 0);
  await rejects(svc.requestLink('  '), 400);

  // known account (by username or by email, any case): link mail to ADMIN_EMAIL
  await svc.requestLink('ADMIN');
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, 'Boss@Example.com');
  assert.match(sent[0].text, /https:\/\/dash\.example\.com\/reset-password\?token=[a-f0-9]{64}/);
  const token = tokenFromMail(sent[0]);
  assert.ok(!JSON.stringify(store.resets).includes(token), 'only a hash of the token is stored');

  // bad links
  await rejects(svc.sendCode('nope'), 400, /invalid or has expired/);
  await rejects(svc.sendCode('b'.repeat(64)), 400);

  // a new request cancels the older link
  await svc.requestLink('boss@example.com');
  await rejects(svc.sendCode(token), 400);
  const token2 = tokenFromMail(sent[1]);

  // code step
  const info = await svc.sendCode(token2);
  assert.ok(info.sentTo.toLowerCase().endsWith('@example.com') && !info.sentTo.includes('oss'));
  assert.match(sent[2].text, /123456/);
  await rejects(svc.sendCode(token2), 429, /wait/);   // resend cooldown
  t += 61000;
  await svc.sendCode(token2);                          // second code is allowed after the wait

  // change password: needs a good password, a 6-digit code, and the right code
  await rejects(svc.confirm({ token: token2, code: '123456', password: 'short' }), 400, /at least 8/);
  await rejects(svc.confirm({ token: token2, code: 'abc', password: 'new-password-1' }), 400, /6-digit/);
  await rejects(svc.confirm({ token: token2, code: '000000', password: 'new-password-1' }), 400, /4 tries left/);
  assert.ok(auth.checkCredentials('admin', 'old-password-1'), 'a wrong code changes nothing');

  const oldSession = auth.createToken('admin', t - 5000);
  t += 1000;
  await svc.confirm({ token: token2, code: '123456', password: 'new-password-1' });
  assert.ok(auth.checkCredentials('admin', 'new-password-1'));
  assert.ok(!auth.checkCredentials('admin', 'old-password-1'));
  assert.strictEqual(store.resets.length, 0, 'the link cannot be used twice');
  assert.ok(store.cred.passwordHash.startsWith('scrypt$') && !store.cred.passwordHash.includes('new-password-1'));
  assert.strictEqual(auth.verifyToken(oldSession, t + 1), null, 'older sessions end after a password change');
  assert.deepStrictEqual(auth.verifyToken(auth.createToken('admin', t + 10), t + 20), { username: 'admin', role: 'admin', id: null, v: null });
  await rejects(svc.confirm({ token: token2, code: '123456', password: 'another-one-1' }), 400);

  // code expiry
  await svc.requestLink('admin');
  const token3 = tokenFromMail(sent[sent.length - 1]);
  await svc.sendCode(token3);
  t += 11 * 60000;
  await rejects(svc.confirm({ token: token3, code: '123456', password: 'new-password-2' }), 400, /expired/);

  // link expiry
  await svc.requestLink('admin');
  const token4 = tokenFromMail(sent[sent.length - 1]);
  t += 16 * 60000;
  await rejects(svc.sendCode(token4), 400, /expired/);

  // 5 wrong codes burn the link
  await svc.requestLink('admin');
  const token5 = tokenFromMail(sent[sent.length - 1]);
  await svc.sendCode(token5);
  for (let i = 0; i < 4; i++) await rejects(svc.confirm({ token: token5, code: '999999', password: 'new-password-3' }), 400, /Incorrect/);
  await rejects(svc.confirm({ token: token5, code: '999999', password: 'new-password-3' }), 400, /Too many wrong codes/);
  await rejects(svc.confirm({ token: token5, code: '123456', password: 'new-password-3' }), 400, /invalid or has expired/);

  // saved password is used again after a restart
  const auth2 = createAuth({ username: 'admin', passwordHash: hashPassword('old-password-1'), secret: 's' });
  await createPasswordReset({ auth: auth2, PasswordReset, Credential, mailer, config }).loadOverride();
  assert.ok(auth2.checkCredentials('admin', 'new-password-1'));

  // not set up: refused clearly
  const off = createPasswordReset({ auth, PasswordReset, Credential, mailer: { configured: false, send: async () => {} }, config });
  await rejects(off.requestLink('admin'), 503, /not set up/);
  const noUrl = createPasswordReset({ auth, PasswordReset, Credential, mailer, config: { ...config, APP_URL: '' } });
  await rejects(noUrl.requestLink('admin'), 503);

  console.log = log;
  console.log('passwordReset.test.js: all checks passed');
})().catch((e) => { console.log = log; console.error(e); process.exit(1); });
