// Per-user theme: stored by username on the server. Run: node test/preferences.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');

const src = (...p) => path.join(__dirname, '..', 'src', ...p);
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

const store = new Map();   // username -> { theme }
let failNext = false;
const UserPreference = {
  findByUsername: async (username) => { if (failNext) throw new Error('db down'); return store.get(username) || null; },
  save: async (username, fields) => {   // creates the record the first time, writes only the given fields
    if (failNext) throw new Error('db down');
    store.set(username, { ...(store.get(username) || {}), ...fields });
  },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return req === '../models/UserPreference' ? UserPreference : orig.call(this, req, ...rest); };

(async () => {
  const { getPreferences, setPreferences } = require(src('controllers', 'preferences.controller.js'));
  const alice = { user: { username: 'alice' } };
  const bob = { user: { username: 'bob' } };

  // nothing chosen yet
  let r = res(); await getPreferences(alice, r);
  assert.deepStrictEqual(r.body, { theme: null });

  // a choice is saved and read back after "logging in again"
  r = res(); await setPreferences({ ...alice, body: { theme: 'midnight-dark' } }, r);
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.body, { theme: 'midnight-dark' });
  r = res(); await getPreferences(alice, r);
  assert.deepStrictEqual(r.body, { theme: 'midnight-dark' });

  // every user has their own theme
  r = res(); await getPreferences(bob, r); assert.deepStrictEqual(r.body, { theme: null });
  r = res(); await setPreferences({ ...bob, body: { theme: 'solar-sand' } }, r);
  r = res(); await getPreferences(alice, r); assert.deepStrictEqual(r.body, { theme: 'midnight-dark' });
  r = res(); await getPreferences(bob, r); assert.deepStrictEqual(r.body, { theme: 'solar-sand' });

  // changing it replaces the old choice
  r = res(); await setPreferences({ ...alice, body: { theme: 'forest-emerald' } }, r);
  r = res(); await getPreferences(alice, r); assert.deepStrictEqual(r.body, { theme: 'forest-emerald' });

  // login switched off (AUTH_DISABLED): the "dev" user
  r = res(); await setPreferences({ body: { theme: 'nordic-snow' } }, r);
  assert.deepStrictEqual(store.get('dev'), { theme: 'nordic-snow' });

  // bad input is refused and changes nothing
  for (const bad of [undefined, null, 5, '', 'x'.repeat(41), 'Midnight Dark', '../etc', 'a--b', { $ne: '' }]) {
    r = res(); await setPreferences({ ...alice, body: { theme: bad } }, r);
    assert.strictEqual(r.code, 400, `${JSON.stringify(bad)} should be refused`);
  }
  r = res(); await setPreferences({ ...alice, body: undefined }, r); assert.strictEqual(r.code, 400);
  assert.deepStrictEqual(store.get('alice'), { theme: 'forest-emerald' });

  // a database error goes to the error handler (JSON 500), never to the client as a stack
  failNext = true;
  let err = null; await getPreferences(alice, res(), (e) => { err = e; }); assert.ok(err, 'get passes the error on');
  err = null; await setPreferences({ ...alice, body: { theme: 'solar-sand' } }, res(), (e) => { err = e; }); assert.ok(err, 'set passes the error on');

  console.log('preferences: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
