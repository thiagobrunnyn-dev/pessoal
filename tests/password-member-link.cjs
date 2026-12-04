// Real route and authorization, migrated in-memory SQLite, and a read-only Supabase stub.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for (const {tag} of require('../drizzle/meta/_journal.json').entries) {
  sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', tag + '.sql'), 'utf8'));
}

let beforeInsert = null;
let loseInsertResponse = false;
class Statement {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...args) { return new Statement(this.sql, args); }
  async first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return {results: sqlite.prepare(this.sql).all(...this.args)}; }
  async run() {
    const inserting = this.sql.startsWith('INSERT INTO app_members');
    if (inserting && beforeInsert) {
      const hook = beforeInsert;
      beforeInsert = null;
      await hook();
    }
    const meta = sqlite.prepare(this.sql).run(...this.args);
    if (inserting && loseInsertResponse) {
      loseInsertResponse = false;
      throw new Error('Synthetic response loss after committed insert');
    }
    return {meta};
  }
}

const env = {
  MOBILIZA_SUPABASE_AUTH: '1',
  MOBILIZA_SUPABASE_URL: 'https://syntheticproject0001.supabase.co',
  MOBILIZA_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_login_only',
  MOBILIZA_SUPABASE_SECRET_KEY: 'sb_secret_test_existing_user',
  MOBILIZA_SUPABASE_OWNER_ID: '00000000-0000-4000-8000-000000000001',
  DB: {prepare: sql => new Statement(sql)},
};
let actor = null;
const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const exports = {};
  modules.set(file, exports);
  const {outputText} = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  });
  const resolve = id => {
    if (id === 'cloudflare:workers') return {env};
    if (id === 'next/navigation') return {};
    if (id.endsWith('/chatgpt-auth')) return {getChatGPTUser: async () => actor};
    if (id.startsWith('.')) {
      const target = path.posix.join(path.posix.dirname(file), id);
      return load(path.posix.extname(target) ? target : target + '.ts');
    }
    return require(id);
  };
  new Function('require', 'exports', outputText)(resolve, exports);
  return exports;
}

const {SITE_OWNER_ID} = load('lib/owner-access.ts');
const {withIntegration} = load('lib/integration-context.ts');
const {POST} = load('app/api/password-members/link/route.ts');
const owner = {userId: SITE_OWNER_ID, email: 'owner@example.test', displayName: 'Owner QA'};
const app = 'https://portal.example.test';
let account;
let providerResponse;
let providerHook = null;
let calls = [];
const originalFetch = global.fetch;

global.fetch = async (url, init) => {
  calls.push({url, method: init.method});
  assert.equal(url, env.MOBILIZA_SUPABASE_URL + '/auth/v1/admin/users/' + account.id);
  assert.equal(init.method, 'GET');
  assert.equal(init.body, undefined);
  assert.equal(init.headers.get('apikey'), env.MOBILIZA_SUPABASE_SECRET_KEY);
  assert.equal(init.redirect, 'manual');
  if (providerHook) {
    const hook = providerHook;
    providerHook = null;
    await hook();
  }
  return providerResponse ? providerResponse() : Response.json(account);
};

function member(userId) {
  return sqlite.prepare('SELECT * FROM app_members WHERE user_id=?').get(userId);
}

function seedMember(input = {}) {
  const values = {
    userId: 'supabase:' + randomUUID(), email: 'other@example.test', name: 'Other QA',
    role: 'admin', status: 'active', revision: 1, ...input,
  };
  sqlite.prepare(`INSERT INTO app_members
    (user_id,email,display_name,role,status,revision,requested_at,approved_at,approved_by,password_change_required)
    VALUES (?,?,?,?,?,?,?,NULL,NULL,0)`)
    .run(values.userId, values.email, values.name, values.role, values.status, values.revision, '2026-01-01T00:00:00Z');
  return values;
}

function useAdmin() {
  const admin = seedMember({email: 'admin@example.test'});
  actor = {userId: admin.userId, email: admin.email, displayName: admin.name, passwordSession: true, passwordSessionRevision: 1};
  return admin;
}

function body(overrides = {}) {
  return {provider_user_id: account.id, name: 'Existing QA', email: account.email, role: 'admin', confirmed: true, ...overrides};
}

async function call(input = body(), headers = {}) {
  return POST(new Request(app + '/api/password-members/link', {
    method: 'POST', headers: {origin: app, 'content-type': 'application/json', ...headers}, body: JSON.stringify(input),
  }));
}

function reset() {
  sqlite.exec('DELETE FROM app_members');
  actor = owner;
  account = {id: randomUUID(), email: 'existing@example.test', email_confirmed_at: '2026-01-01T00:00:00Z', is_anonymous: false};
  providerResponse = undefined;
  providerHook = null;
  beforeInsert = null;
  loseInsertResponse = false;
  calls = [];
  delete env.MOBILIZA_SUPABASE_MEMBERS;
}

const results = [];
async function test(name, action) {
  reset();
  try {
    await action();
    results.push({name, passed: true});
    console.log('PASS', name);
  } catch (error) {
    results.push({name, passed: false});
    console.error('FAIL', name, error.stack);
  }
}

(async () => {
  await test('anonymous and operational accounts cannot link members', async () => {
    actor = null;
    assert.equal((await call()).status, 403);
    const operator = seedMember({role: 'general_manager'});
    actor = {userId: operator.userId, email: operator.email, passwordSession: true, passwordSessionRevision: 1};
    assert.equal((await call()).status, 403);
    assert.equal(calls.length, 0);
    assert.equal(member('supabase:' + account.id), undefined);
  });

  await test('integration credentials cannot administer members', async () => {
    const response = await withIntegration({id: 'synthetic-integration', ownerId: SITE_OWNER_ID, permission: 'write', name: 'QA'}, () => call());
    assert.equal(response.status, 403);
    assert.equal(calls.length, 0);
  });

  await test('same-origin JSON and explicit valid confirmed inputs are required', async () => {
    assert.equal((await call(body(), {origin: 'https://other.example.test'})).status, 403);
    assert.equal((await call(body(), {'content-type': 'text/plain'})).status, 415);
    for (const invalid of [null, [], {...body(), extra: true}, body({confirmed: false}), body({confirmed: 'true'}),
      body({role: ''}), body({role: 'owner'}), body({provider_user_id: 'invalid'}), body({name: ''}),
      body({name: 'x'.repeat(121)}), body({name: 'name\ncontrol'}), body({email: 'invalid'})]) {
      assert.equal((await call(invalid)).status, 400);
    }
    assert.equal(calls.length, 0);
  });

  await test('owner and configured legacy mappings cannot be rebound', async () => {
    assert.equal((await call(body({provider_user_id: env.MOBILIZA_SUPABASE_OWNER_ID}))).status, 400);
    env.MOBILIZA_SUPABASE_MEMBERS = JSON.stringify({[account.id]: 'legacy-qa'});
    assert.equal((await call()).status, 400);
    assert.equal(calls.length, 0);
  });

  await test('the verified existing account is linked with administrator attribution', async () => {
    const admin = useAdmin();
    const response = await call();
    assert.equal(response.status, 201, await response.clone().text());
    const result = await response.json();
    assert.deepEqual(result, {ok: true, user_id: 'supabase:' + account.id, email: account.email, name: 'Existing QA', role: 'admin', alreadyLinked: false});
    const saved = member(result.user_id);
    assert.equal(saved.status, 'active');
    assert.equal(saved.revision, 1);
    assert.equal(saved.password_change_required, 0);
    assert.equal(saved.approved_by, admin.userId);
    assert.ok(saved.approved_at);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(sqlite.prepare('SELECT count(*) n FROM password_sessions').get().n, 0);
    assert.equal(calls.length, 1);
    assert.ok(!JSON.stringify(result).includes(env.MOBILIZA_SUPABASE_SECRET_KEY));
    assert.equal(Object.keys(result).some(key => /password|token|secret/i.test(key)), false);
  });

  await test('UID and email normalization preserve the selected explicit role', async () => {
    const response = await call(body({provider_user_id: account.id.toUpperCase(), name: ' Existing QA ', email: ' EXISTING@EXAMPLE.TEST ', role: 'administrative_analyst'}));
    assert.equal(response.status, 201);
    assert.equal(member('supabase:' + account.id).role, 'administrative_analyst');
  });

  await test('an exact active replay returns success without changing the row', async () => {
    assert.equal((await call()).status, 201);
    const before = member('supabase:' + account.id);
    const response = await call();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).alreadyLinked, true);
    assert.deepEqual(member(before.user_id), before);
  });

  await test('existing UID conflicts cannot change email, name or role', async () => {
    for (const change of [{email: 'other@example.test'}, {name: 'Different QA'}, {role: 'general_manager'}]) {
      sqlite.exec('DELETE FROM app_members');
      seedMember({userId: 'supabase:' + account.id, email: account.email, name: 'Existing QA', ...change});
      const before = member('supabase:' + account.id);
      assert.equal((await call()).status, 409);
      assert.deepEqual(member(before.user_id), before);
    }
  });

  await test('revoked, pending and provisioning accounts are never reactivated', async () => {
    for (const status of ['revoked', 'pending', 'provisioning']) {
      sqlite.exec('DELETE FROM app_members');
      seedMember({userId: 'supabase:' + account.id, email: account.email, name: 'Existing QA', status});
      const before = member('supabase:' + account.id);
      assert.equal((await call()).status, 409);
      assert.deepEqual(member(before.user_id), before);
    }
  });

  await test('another UID using the same email blocks enrollment in every status', async () => {
    for (const status of ['active', 'revoked', 'provisioning']) {
      sqlite.exec('DELETE FROM app_members');
      const duplicate = seedMember({email: account.email.toUpperCase(), status});
      const before = member(duplicate.userId);
      assert.equal((await call()).status, 409);
      assert.deepEqual(member(duplicate.userId), before);
      assert.equal(member('supabase:' + account.id), undefined);
    }
  });

  await test('an additional conflicting email row prevents an otherwise exact replay', async () => {
    assert.equal((await call()).status, 201);
    seedMember({email: account.email});
    assert.equal((await call()).status, 409);
  });

  await test('provider UID and email must match the administrator selection', async () => {
    const selected = body();
    account.email = 'different@example.test';
    assert.equal((await call(selected)).status, 409);
    account.email = selected.email;
    providerResponse = () => Response.json({...account, id: randomUUID()});
    assert.equal((await call(selected)).status, 409);
    assert.equal(member('supabase:' + account.id), undefined);
  });

  await test('unconfirmed, anonymous, deleted and currently banned users are rejected', async () => {
    for (const fields of [{email_confirmed_at: null}, {email_confirmed_at: 'invalid'}, {is_anonymous: true},
      {deleted_at: '2026-01-01T00:00:00Z'}, {banned_until: '2999-01-01T00:00:00Z'}, {banned_until: 'invalid'}]) {
      providerResponse = () => Response.json({...account, ...fields});
      assert.equal((await call()).status, 409);
    }
    assert.equal(member('supabase:' + account.id), undefined);
  });

  await test('an expired ban is accepted without modifying the provider', async () => {
    account.banned_until = '2000-01-01T00:00:00Z';
    assert.equal((await call()).status, 201);
    assert.deepEqual(calls.map(call => call.method), ['GET']);
  });

  await test('provider failures and redirects never create a membership', async () => {
    for (const status of [404, 401, 403, 429, 503]) {
      providerResponse = () => Response.json({error: 'Synthetic provider refusal'}, {status});
      assert.equal((await call()).status, status === 404 ? 404 : 503);
    }
    providerResponse = () => Response.redirect('https://untrusted.example.test/collect', 307);
    assert.equal((await call()).status, 503);
    providerResponse = () => { throw new Error('Synthetic transport failure'); };
    assert.equal((await call()).status, 503);
    providerResponse = () => new Response('invalid json', {status: 200});
    assert.equal((await call()).status, 503);
    assert.equal(member('supabase:' + account.id), undefined);
  });

  await test('revocation during the provider request stops enrollment', async () => {
    const admin = useAdmin();
    providerHook = () => sqlite.prepare("UPDATE app_members SET status='revoked',revision=revision+1 WHERE user_id=?").run(admin.userId);
    assert.equal((await call()).status, 401);
    assert.equal(member('supabase:' + account.id), undefined);
  });

  await test('the atomic insertion guard catches a last-moment administrator downgrade', async () => {
    const admin = useAdmin();
    beforeInsert = () => sqlite.prepare("UPDATE app_members SET role='general_manager',revision=revision+1 WHERE user_id=?").run(admin.userId);
    assert.equal((await call()).status, 401);
    assert.equal(member('supabase:' + account.id), undefined);
  });

  await test('a conflicting concurrent email insertion is preserved', async () => {
    let conflicting;
    beforeInsert = () => { conflicting = seedMember({email: account.email}); };
    assert.equal((await call()).status, 409);
    assert.equal(member('supabase:' + account.id), undefined);
    assert.equal(member(conflicting.userId).status, 'active');
  });

  await test('concurrent exact submissions create one membership', async () => {
    const responses = await Promise.all([call(), call()]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
    assert.equal(sqlite.prepare('SELECT count(*) n FROM app_members').get().n, 1);
  });

  await test('a retry after lost insertion response returns the committed member', async () => {
    loseInsertResponse = true;
    assert.equal((await call()).status, 503);
    const before = member('supabase:' + account.id);
    assert.ok(before);
    const response = await call();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).alreadyLinked, true);
    assert.deepEqual(member(before.user_id), before);
  });

  console.log(JSON.stringify({passed: results.filter(result => result.passed).length, total: results.length}));
  if (results.some(result => !result.passed)) process.exitCode = 1;
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  global.fetch = originalFetch;
  sqlite.close();
});
