/* eslint-disable @typescript-eslint/no-require-imports -- Exercise TypeScript routes in the Node backend suite. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHmac, createHash} = require('node:crypto');
const {afterEach, beforeEach, test} = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const base = 'https://portal.example.test';
const endpoint = base + '/api/laundry/driver-access';
const upstreamPath = '/__mobiliza/api/driver-members';
const legacyId = 'legacy-login';
const passwordId = 'supabase:00000000-0000-4000-8000-000000000004';
const ownerId = 'portal-owner';
const key = 'a'.repeat(64);
const token = 'test-token';
const env = {MOBILIZA_UNIFORMES_BRIDGE_KEY: key, MOBILIZA_UNIFORMES_SITE_TOKEN: token};
const operator = {role: 'admin', actor: {userId: 'app-administrator'}};
let administrator;
let recheck;
let members;
let accepted;
let calls;
const originalFetch = global.fetch;

const loaded = new Map();
function load(file) {
  const fullPath = path.resolve(root, file);
  if (loaded.has(fullPath)) return loaded.get(fullPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  loaded.set(fullPath, exports);
  new Function('require', 'exports', code)(id => {
    if (id === 'cloudflare:workers') return {env};
    if (id.endsWith('/app-access')) return {
      getAdministrator: async () => administrator,
      recheckOperator: async current => {
        assert.equal(current, administrator);
        await recheck?.();
      },
      memberTitle: ({role}) => role === 'general_manager' ? 'Gerente geral' : null,
    };
    if (id.endsWith('/owner-access')) return {SITE_OWNER_ID: ownerId};
    if (id.endsWith('/maintenance')) return {
      first: async (_sql, memberId) => members.get(memberId),
      noCache: {'Cache-Control': 'private, no-store'},
    };
    return id.startsWith('.') ? load(path.resolve(path.dirname(fullPath), id + '.ts')) : require(id);
  }, exports);
  return exports;
}

const {GET, POST} = load('app/api/laundry/driver-access/route.ts');
const {forwardUniformes, uniformesBridgeOptions} = load('lib/uniformes-bridge.ts');
const post = (fields = {}, origin = base) => new Request(endpoint, {
  method: 'POST',
  headers: {Origin: origin, 'Content-Type': 'application/json'},
  body: JSON.stringify({user_id: passwordId, enabled: true, confirmed: true, ...fields}),
});

beforeEach(() => {
  administrator = operator;
  recheck = null;
  members = new Map([
    [passwordId, {user_id: passwordId, email: 'driver@example.test', role: 'general_manager', display_name: 'Nome do Cadastro', status: 'active'}],
    [legacyId, {user_id: legacyId, email: 'legacy@example.test', role: 'general_manager', display_name: 'Conta Legada', status: 'active'}],
    ['unrecognized', {user_id: 'unrecognized', email: 'other@example.test', role: 'unknown', display_name: 'Outra Conta', status: 'active'}],
  ]);
  accepted = [];
  calls = [];
  global.fetch = async (url, init) => {
    assert.equal(new URL(url).pathname, upstreamPath);
    assert.equal(init.headers.get('OAI-Sites-Authorization'), 'Bearer ' + token);
    assert.equal(init.headers.get('X-Mobiliza-Uniformes-Role'), 'owner');
    assert.equal(init.headers.get('X-Mobiliza-Uniformes-Actor'), 'mobiliza-uniformes-bridge');
    const rawBody = init.body ? Buffer.from(init.body) : Buffer.from('');
    const timestamp = init.headers.get('X-Mobiliza-Uniformes-Time');
    const hash = createHash('sha256').update(rawBody).digest('hex');
    const signature = createHmac('sha256', key)
      .update([init.method, upstreamPath, timestamp, hash, 'owner', 'mobiliza-uniformes-bridge'].join('\n'))
      .digest('hex');
    assert.equal(init.headers.get('X-Mobiliza-Uniformes-Signature'), signature);
    const body = init.method === 'POST' ? JSON.parse(rawBody.toString()) : null;
    calls.push({method: init.method, body});
    if (!body) return Response.json({members: accepted});
    return Response.json({subject: body.subject, enabled: body.enabled});
  };
});

afterEach(() => {
  global.fetch = originalFetch;
});

test('only the dedicated administrator API can enable a recognized portal account', async () => {
  administrator = null;
  assert.equal((await GET(new Request(endpoint))).status, 403);
  assert.equal((await POST(post())).status, 403);
  assert.equal(calls.length, 0);
  administrator = operator;
  const response = await POST(post());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {user_id: passwordId, enabled: true});
  assert.deepEqual(calls, [{method: 'POST', body: {subject: 'mobiliza:' + passwordId, name: 'Nome do Cadastro', enabled: true}}]);
  assert.equal(members.get(passwordId).role, 'general_manager');
});

test('rejects cross-origin, unconfirmed, extra fields, and invalid target accounts before signing', async () => {
  for (const [request, status] of [
    [post({}, 'https://other-origin.test'), 403],
    [post({confirmed: false}), 400],
    [post({enabled: 'true'}), 400],
    [post({name: 'Altered client name'}), 400],
    [post({subject: 'mobiliza:sites:other-account'}), 400],
    [post({user_id: ownerId}), 400],
    [post({user_id: 'unrecognized'}), 404],
  ]) {
    assert.equal((await POST(request)).status, status);
  }
  assert.equal(calls.length, 0);
});

test('rechecks administration and the active account before signing a grant', async () => {
  recheck = () => { members.get(legacyId).status = 'revoked'; };
  assert.equal((await POST(post({user_id: legacyId}))).status, 409);
  assert.equal(calls.length, 0);
  recheck = null;
  assert.equal((await POST(post({user_id: legacyId, enabled: false}))).status, 200);
  assert.deepEqual(calls[0].body, {subject: 'mobiliza:sites:' + legacyId, name: 'Conta Legada', enabled: false});
});

test('maps membership status back to portal account IDs and excludes non-portal subjects', async () => {
  accepted = [
    {subject: 'mobiliza:' + passwordId, enabled: true},
    {subject: 'mobiliza:sites:' + legacyId, enabled: false},
    {subject: 'mobiliza:sites:' + ownerId, enabled: true},
    {subject: 'older-worker-identity', enabled: true},
  ];
  const response = await GET(new Request(endpoint));
  assert.deepEqual(await response.json(), {members: [
    {user_id: passwordId, enabled: true}, {user_id: legacyId, enabled: false},
  ]});
});

test('the ordinary Uniformes proxy cannot forward membership management, even as owner', async () => {
  const owner = {role: 'owner', actor: 'mobiliza-uniformes-bridge'};
  const url = base + '/lavanderia/controle/api/driver-members';
  const ordinary = uniformesBridgeOptions(env, owner);
  assert.equal((await forwardUniformes(new Request(url), 'api/driver-members', ordinary)).status, 404);
  assert.equal((await forwardUniformes(post(), 'api/driver-members', ordinary)).status, 404);
  assert.equal((await forwardUniformes(new Request(url), 'api/trips', {...ordinary, driverManagement: true})).status, 404);
  const driver = {role: 'driver', actor: 'mobiliza:sites:' + legacyId};
  const driverOptions = {...uniformesBridgeOptions(env, driver), driverManagement: true};
  assert.equal((await forwardUniformes(new Request(url), 'api/driver-members', driverOptions)).status, 404);
  assert.equal(calls.length, 0);
});
