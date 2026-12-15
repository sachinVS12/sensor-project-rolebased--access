// Admin Profile: stored per username, validated. Run: node test/profile.test.js
const Module = require('module');
const path = require('path');
const assert = require('assert');

const src = (...p) => path.join(__dirname, '..', 'src', ...p);
const res = () => { const r = { code: 200 }; r.status = (n) => { r.code = n; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };

const store = new Map();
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
  const { getProfile, setProfile } = require(src('controllers', 'profile.controller.js'));
  const alice = { user: { username: 'alice' } };
  const bob = { user: { username: 'bob' } };
  const good = { fullName: 'Admin User', email: 'admin@gmail.com', addressLabel: 'Plant 1', address: 'Pune, India', photo: '' };
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';

  let r = res(); await getProfile(alice, r);
  assert.deepStrictEqual(r.body, { fullName: '', email: '', addressLabel: '', address: '', photo: '' });

  r = res(); await setProfile({ ...alice, body: { ...good, fullName: '  Admin User  ', photo: PNG } }, r);
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.body, { ...good, photo: PNG });
  r = res(); await getProfile(alice, r); assert.deepStrictEqual(r.body, { ...good, photo: PNG });

  // every user has their own profile; the theme in the same record is not touched
  store.set('alice', { ...store.get('alice'), theme: 'midnight-dark' });
  r = res(); await getProfile(bob, r); assert.strictEqual(r.body.fullName, '');
  r = res(); await setProfile({ ...alice, body: { ...good, address: '' } }, r);
  assert.strictEqual(store.get('alice').theme, 'midnight-dark');
  assert.strictEqual(store.get('alice').photo, '', 'saving without a photo removes it');

  // a manager / user has their own profile, never the admin's (even with the same name)
  const mgr = { user: { username: 'alice', role: 'manager' } };
  const usr = { user: { username: 'alice', role: 'user' } };
  r = res(); await setProfile({ ...mgr, body: { ...good, fullName: 'Mina Manager' } }, r); assert.strictEqual(r.code, 200);
  assert.ok(store.has('manager:alice')); assert.strictEqual(store.get('manager:alice').fullName, 'Mina Manager');
  r = res(); await getProfile(usr, r); assert.strictEqual(r.body.fullName, '', 'a user does not see the manager profile');
  r = res(); await getProfile(alice, r); assert.notStrictEqual(r.body.fullName, 'Mina Manager', 'the admin does not see the manager profile');

  // optional fields may be empty; login switched off = the "dev" user
  r = res(); await setProfile({ body: { fullName: 'A', email: 'a@b.co' } }, r); assert.strictEqual(r.code, 200);
  assert.ok(store.has('dev'));

  // bad input is refused and changes nothing
  const before = JSON.stringify(store.get('alice'));
  const bads = [
    { ...good, fullName: '' }, { ...good, fullName: '   ' }, { ...good, email: '' }, { ...good, email: 'not-an-email' }, { ...good, email: 'a b@c.d' },
    { ...good, fullName: 'x'.repeat(101) }, { ...good, address: 'x'.repeat(301) }, { ...good, fullName: { $ne: '' } }, { ...good, address: 5 },
    { ...good, photo: 'data:image/svg+xml;base64,PHN2Zz4=' }, { ...good, photo: 'http://evil/x.png' }, { ...good, photo: 'data:image/png;base64,@@@' },
    { ...good, photo: 5 }, { ...good, photo: 'data:image/png;base64,' + 'A'.repeat(1.4 * 1024 * 1024) },
  ];
  for (const b of bads) { r = res(); await setProfile({ ...alice, body: b }, r); assert.strictEqual(r.code, 400, JSON.stringify(b).slice(0, 80)); }
  r = res(); await setProfile({ ...alice, body: undefined }, r); assert.strictEqual(r.code, 400);
  assert.strictEqual(JSON.stringify(store.get('alice')), before);

  failNext = true;
  let err = null; await getProfile(alice, res(), (e) => { err = e; }); assert.ok(err);
  err = null; await setProfile({ ...alice, body: good }, res(), (e) => { err = e; }); assert.ok(err);

  console.log('profile: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
