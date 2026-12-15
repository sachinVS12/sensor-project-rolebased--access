// Admin Profile helpers. Run: node test/profile.test.js
import assert from 'node:assert';
import { initialsOf, MAX_PHOTO_BYTES, PHOTO_TYPES } from '../src/utils/profile.js';

assert.strictEqual(initialsOf('Admin User'), 'AU');
assert.strictEqual(initialsOf('  admin  '), 'A');
assert.strictEqual(initialsOf('ravi kumar sharma'), 'RS');
assert.strictEqual(initialsOf(''), '?');
assert.strictEqual(initialsOf(undefined), '?');
assert.strictEqual(MAX_PHOTO_BYTES, 1024 * 1024);
assert.deepStrictEqual(PHOTO_TYPES, ['image/jpeg', 'image/png', 'image/gif']);
console.log('profile (frontend): all checks passed');
