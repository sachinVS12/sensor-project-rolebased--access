// Network > Tenants: the Add / Edit tenant page (General, Tags, DevAddr prefixes). Run: node test/tenants.test.js
import assert from 'node:assert';
import { HELP, MAX_PREFIXES, MAX_TAGS, SOURCE_TEXT, emptyTenantForm, formFromTenant, isDevAddrPrefix, limitLabel, tenantPayload, validateTenantForm } from '../src/utils/tenants.js';

const ok = (patch) => ({ ...emptyTenantForm(), name: 'Plant', ...patch });
const problem = (patch) => validateTenantForm(ok(patch));

// ── a new tenant looks like the ChirpStack page: all switches off, both counts 0
assert.deepStrictEqual(emptyTenantForm(), { name: '', description: '', canHaveGateways: false, privateGatewaysUp: false, privateGatewaysDown: false, maxGatewayCount: '0', maxDeviceCount: '0', tags: [], devAddrPrefixes: [] });
assert.notStrictEqual(emptyTenantForm().tags, emptyTenantForm().tags, 'every form has its own lists');

// ── General
assert.deepStrictEqual(validateTenantForm(emptyTenantForm()), { problem: 'Name is required', tab: 'general' });
assert.strictEqual(problem({ name: '  ' }).problem, 'Name is required');
assert.deepStrictEqual(problem({}), { problem: '', tab: '' }, 'a name is all that is needed');
assert.match(problem({ name: 'x'.repeat(101) }).problem, /100/);
assert.match(problem({ description: 'x'.repeat(501) }).problem, /500/);
assert.match(problem({ maxDeviceCount: '' }).problem, /Max\. device count is required/);
assert.strictEqual(problem({ maxGatewayCount: '' }).problem, '', 'an empty gateway count is 0');
assert.match(problem({ maxDeviceCount: '1.5' }).problem, /Max\. device count must be a whole number/);
assert.match(problem({ maxGatewayCount: '2000000' }).problem, /Max\. gateway count/);
assert.strictEqual(problem({ maxDeviceCount: '1000000', maxGatewayCount: '0' }).problem, '');
assert.ok([problem({ maxDeviceCount: 'x' }), problem({ name: '' })].every((r) => r.tab === 'general'), 'problems of this tab open the General tab');

// ── Tags: empty rows are ignored, a key is needed, once
assert.strictEqual(problem({ tags: [{ key: '', value: '' }, { key: '  ', value: '' }] }).problem, '', 'rows left empty by "Add tag" do not matter');
assert.deepStrictEqual(problem({ tags: [{ key: '', value: 'x' }] }), { problem: 'Every tag needs a key', tab: 'tags' });
assert.deepStrictEqual(problem({ tags: [{ key: 'site', value: '1' }, { key: ' site ', value: '2' }] }), { problem: 'Tag "site" is there twice', tab: 'tags' });
assert.match(problem({ tags: [{ key: 'k'.repeat(101), value: '' }] }).problem, /100/);
assert.match(problem({ tags: [{ key: 'k', value: 'v'.repeat(201) }] }).problem, /200/);
assert.strictEqual(problem({ tags: Array.from({ length: MAX_TAGS + 1 }, (_, i) => ({ key: `k${i}`, value: '' })) }).tab, 'tags');

// ── DevAddr prefixes
for (const good of ['0000ff00/24', '01000000/8', '0000FF00/1', ' 00000000/32 ']) assert.ok(isDevAddrPrefix(good), `${good} is a prefix`);
for (const bad of ['', '0000ff00', '0000ff0/24', '0000ff00/0', '0000ff00/33', '0000ff00/', '0000gg00/24', '0000ff00/24/1', 'ff00/24']) assert.ok(!isDevAddrPrefix(bad), `${bad} is not a prefix`);
assert.strictEqual(problem({ devAddrPrefixes: ['', '  '] }).problem, '', 'empty rows are ignored');
assert.deepStrictEqual(problem({ devAddrPrefixes: ['0000ff00/24', 'nope'] }).tab, 'prefixes');
assert.match(problem({ devAddrPrefixes: ['nope'] }).problem, /must look like 0000ff00\/24/);
assert.match(problem({ devAddrPrefixes: ['0000ff00/24', '0000FF00/24'] }).problem, /there twice/);
assert.strictEqual(problem({ devAddrPrefixes: Array.from({ length: MAX_PREFIXES + 1 }, (_, i) => `0000${String(i).padStart(2, '0')}00/24`) }).tab, 'prefixes');
// the first problem wins, in tab order: General before Tags before DevAddr prefixes
assert.strictEqual(validateTenantForm({ ...emptyTenantForm(), name: '', tags: [{ key: '', value: 'x' }], devAddrPrefixes: ['x'] }).tab, 'general');
assert.strictEqual(problem({ tags: [{ key: '', value: 'x' }], devAddrPrefixes: ['x'] }).tab, 'tags');

// ── what is sent
assert.deepStrictEqual(tenantPayload(ok({ name: ' Plant ', description: ' north ', canHaveGateways: true, privateGatewaysDown: true, maxGatewayCount: '5', maxDeviceCount: '25',
    tags: [{ key: ' site ', value: ' a ' }, { key: '', value: '' }], devAddrPrefixes: [' 0000FF00/24 ', ''] })),
    { name: 'Plant', description: 'north', canHaveGateways: true, privateGatewaysUp: false, privateGatewaysDown: true, maxGatewayCount: 5, maxDeviceCount: 25, tags: { site: 'a' }, devAddrPrefixes: ['0000ff00/24'] });
assert.deepStrictEqual(tenantPayload(emptyTenantForm()), { name: '', description: '', canHaveGateways: false, privateGatewaysUp: false, privateGatewaysDown: false, maxGatewayCount: 0, maxDeviceCount: 0, tags: {}, devAddrPrefixes: [] });

// ── a tenant from the server fills the form (and goes back unchanged)
const server = { name: 'Main', description: 'd', canHaveGateways: true, privateGatewaysUp: true, privateGatewaysDown: false, maxDeviceCount: 50, maxGatewayCount: 0, tags: { site: 'north', zone: '' }, devAddrPrefixes: ['0000ff00/24'] };
const form = formFromTenant(server);
assert.deepStrictEqual(form, { name: 'Main', description: 'd', canHaveGateways: true, privateGatewaysUp: true, privateGatewaysDown: false, maxGatewayCount: '0', maxDeviceCount: '50', tags: [{ key: 'site', value: 'north' }, { key: 'zone', value: '' }], devAddrPrefixes: ['0000ff00/24'] });
assert.deepStrictEqual(validateTenantForm(form), { problem: '', tab: '' });
assert.deepStrictEqual(tenantPayload(form), { ...server, maxGatewayCount: 0 }, 'edit and save without a change sends the same tenant');
assert.deepStrictEqual(formFromTenant({ name: 'x' }).tags, []);
assert.deepStrictEqual(formFromTenant({ name: 'x', tags: null, devAddrPrefixes: 'bad' }).devAddrPrefixes, []);

// ── list and help
assert.deepStrictEqual([limitLabel(0), limitLabel(undefined), limitLabel(1500), limitLabel('7')], ['Unlimited', 'Unlimited', '1,500', '7']);
assert.deepStrictEqual(Object.keys(SOURCE_TEXT), ['Settings', '.env', 'first tenant'], 'the three sources the server reports');
for (const k of ['canHaveGateways', 'privateGatewaysUp', 'privateGatewaysDown', 'maxGatewayCount', 'maxDeviceCount', 'tags', 'devAddrPrefixes']) assert.ok(HELP[k] && HELP[k].length > 20, `help text for ${k}`);

console.log('tenants: all checks passed');
