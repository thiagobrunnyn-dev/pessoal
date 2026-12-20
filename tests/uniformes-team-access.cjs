/* eslint-disable @typescript-eslint/no-require-imports -- Match the TypeScript backend test harness. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {afterEach, beforeEach, test} = require('node:test');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const origin = 'https://portal.example.test';
const administrator = {userId: 'test-administrator', email: 'admin@example.test', revision: 2};
const employee = {userId: 'supabase:00000000-0000-4000-8000-000000000004', email: 'employee@example.test'};
const invitation = {email: 'invited@example.test', role: 'general_manager'};
let database;
let actor;
let beforeWrite;

const query = (sql, args) => database.prepare(sql).get(...args) ?? null;
const db = () => ({prepare: sql => ({bind: (...args) => ({run: async () => {
  beforeWrite?.();
  return {meta: database.prepare(sql).run(...args)};
}})})});
const getAdministrator = async () => actor?.userId === administrator.userId &&
  query("SELECT 1 FROM app_members WHERE user_id=? AND role='admin' AND status='active' AND revision=?",
    [actor.userId, actor.revision]) ? {actor} : null;

const mocks = {
  'cloudflare:workers': {env: {}},
  '../../chatgpt-auth': {getChatGPTUser: async () => actor},
  '../../../lib/owner-access': {SITE_OWNER_ID: 'test-owner'},
  '../../../lib/app-access': {
    MEMBER_INVITATIONS: [invitation],
    getAdministrator,
    invitationFor: email => email === invitation.email ? invitation : null,
    memberTitle: member => ['admin', 'general_manager'].includes(member.role) ? member.role : null,
    operatorGuard: ({actor}) => ({
      sql: "EXISTS(SELECT 1 FROM app_members WHERE user_id=? AND role='admin' AND status='active' AND revision=?)",
      args: [actor.userId, actor.revision],
    }),
    recheckOperator: async () => {
      if (!await getAdministrator()) throw new RequestError('Acesso encerrado.', 401);
    },
  },
  '../../../lib/maintenance': {
    all: async (sql, ...args) => database.prepare(sql).all(...args),
    first: async (sql, ...args) => query(sql, args),
    db,
    clean: (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '',
    noCache: {'Cache-Control': 'no-store'},
  },
};

function load(file) {
  const {outputText} = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  });
  const exports = {};
  new Function('require', 'exports', outputText)(id => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    return id.startsWith('.') ? load(path.join(path.dirname(file), id + '.ts')) : require(id);
  }, exports);
  return exports;
}

const security = load('lib/http-security.ts');
const {RequestError} = security;
mocks['../../../lib/http-security'] = security;
const {GET, POST} = load('app/api/members/route.ts');
const endpoint = origin + '/api/members';
const request = (body, from = origin) => new Request(endpoint, {
  method: 'POST',
  headers: {Origin: from, 'Content-Type': 'application/json'},
  body: JSON.stringify(body),
});
const grant = (fields = {}) => request({
  action: 'set_uniformes_access', user_id: employee.userId, enabled: true, confirmed: true, ...fields,
});
const state = () => query('SELECT status, role, revision, uniformes_enabled FROM app_members WHERE user_id=?',
  [employee.userId]);

beforeEach(() => {
  database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE app_members (
    user_id TEXT PRIMARY KEY, email TEXT NOT NULL, display_name TEXT NOT NULL, role TEXT NOT NULL,
    status TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, requested_at TEXT,
    approved_at TEXT, approved_by TEXT, revoked_at TEXT, uniformes_enabled INTEGER NOT NULL DEFAULT 0
  )`);
  const insert = database.prepare(`INSERT INTO app_members
    (user_id,email,display_name,role,status,revision) VALUES (?,?,?,?,?,?)`);
  insert.run(administrator.userId, administrator.email, 'Administrador', 'admin', 'active', administrator.revision);
  insert.run(employee.userId, employee.email, 'Pessoa da equipe', 'general_manager', 'active', 3);
  insert.run('test-invite', invitation.email, 'Pessoa convidada', invitation.role, 'active', 1);
  actor = administrator;
  beforeWrite = null;
});
afterEach(() => database.close());

test('administrator grants and removes Uniformes without changing the active role or session revision', async () => {
  assert.equal(state().uniformes_enabled, 0);
  assert.equal((await POST(grant())).status, 200);
  assert.equal((await POST(grant())).status, 200);
  assert.deepEqual({...state()}, {status: 'active', role: 'general_manager', revision: 3, uniformes_enabled: 1});
  assert.equal((await POST(grant({enabled: false}))).status, 200);
  assert.deepEqual({...state()}, {status: 'active', role: 'general_manager', revision: 3, uniformes_enabled: 0});
});

test('administrator can grant an existing verified invitation and see both types of account in Equipe', async () => {
  assert.equal((await POST(grant({user_id: 'test-invite'}))).status, 200);
  const response = await GET(new Request(endpoint));
  const body = await response.json();
  assert.equal(body.members.find(member => member.user_id === 'test-invite').uniformes_enabled, 1);
  assert.equal(body.members.find(member => member.user_id === employee.userId).uniformes_enabled, 0);
});

test('the flag is hidden from visitors and self-service, and these callers cannot grant it', async () => {
  actor = null;
  assert.equal((await GET(new Request(endpoint))).status, 401);
  assert.equal((await POST(grant())).status, 401);
  actor = employee;
  assert.equal((await GET(new Request(endpoint))).status, 403);
  const self = await (await GET(new Request(endpoint + '?self=1'))).json();
  assert.equal(Object.hasOwn(self, 'uniformes_enabled'), false);
  assert.equal((await POST(grant())).status, 403);
  assert.equal(state().uniformes_enabled, 0);
});

test('requires explicit confirmation, a boolean, same-origin, and an active verified account', async () => {
  assert.equal((await POST(grant({confirmed: false}))).status, 400);
  assert.equal((await POST(grant({enabled: 'true'}))).status, 400);
  assert.equal((await POST(request({action: 'set_uniformes_access', user_id: employee.userId,
    enabled: true, confirmed: true}, 'https://elsewhere.test'))).status, 403);
  assert.equal((await POST(grant({user_id: 'missing-member'}))).status, 404);
  database.prepare("UPDATE app_members SET status='pending' WHERE user_id=?").run(employee.userId);
  assert.equal((await POST(grant())).status, 409);
  assert.equal(state().uniformes_enabled, 0);
});

test('rechecks the administrator and target at the update', async () => {
  beforeWrite = () => database.prepare("UPDATE app_members SET status='revoked' WHERE user_id=?").run(employee.userId);
  assert.equal((await POST(grant())).status, 409);
  assert.equal(state().uniformes_enabled, 0);
  database.prepare("UPDATE app_members SET status='active' WHERE user_id=?").run(employee.userId);
  beforeWrite = () => database.prepare("UPDATE app_members SET status='revoked' WHERE user_id=?").run(administrator.userId);
  assert.equal((await POST(grant())).status, 401);
  assert.equal(state().uniformes_enabled, 0);
});

test('revoking and reactivating the panel account requires a new Uniformes grant', async () => {
  assert.equal((await POST(grant())).status, 200);
  assert.equal((await POST(request({action: 'revoke', user_id: employee.userId}))).status, 200);
  assert.equal(state().status, 'revoked');
  assert.equal(state().uniformes_enabled, 0);
  assert.equal((await POST(request({action: 'approve', user_id: employee.userId, confirmed: true}))).status, 200);
  assert.equal(state().status, 'active');
  assert.equal(state().uniformes_enabled, 0);
});
