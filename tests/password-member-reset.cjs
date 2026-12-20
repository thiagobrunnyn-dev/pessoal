/* eslint-disable @typescript-eslint/no-require-imports -- Match the backend test harness. */
const assert = require('node:assert/strict');
const {randomUUID, createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {test, beforeEach, after} = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for (const {tag} of require('../drizzle/meta/_journal.json').entries) {
  sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', tag + '.sql'), 'utf8'));
}

class Statement {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...args) { return new Statement(this.sql, args); }
  async first() { return sqlite.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return {results: sqlite.prepare(this.sql).all(...this.args)}; }
  async run() { return {meta: sqlite.prepare(this.sql).run(...this.args)}; }
}

const env = {
  MOBILIZA_SUPABASE_AUTH: '1',
  MOBILIZA_SUPABASE_URL: 'https://syntheticproject0001.supabase.co',
  MOBILIZA_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_login_only',
  MOBILIZA_SUPABASE_SECRET_KEY: 'sb_secret_test_member_reset',
  MOBILIZA_SUPABASE_OWNER_ID: '00000000-0000-4000-8000-000000000001',
  DB: {
    prepare: sql => new Statement(sql),
    batch: statements => Promise.all(statements.map(statement => statement.run())),
  },
};

let actor;
const modules = new Map();
function load(file) {
  if (modules.has(file)) return modules.get(file);
  const exports = {};
  modules.set(file, exports);
  const {outputText} = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  });
  const resolve = id => {
    if (id === 'cloudflare:workers') return {env, waitUntil: task => background.push(task)};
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
const {POST} = load('app/api/password-members/route.ts');
const {POST: recovery} = load('app/api/password-session/recovery/route.ts');
const {passwordMemberAdminReady, resolvePasswordSession, signInWithPassword} = load('lib/supabase-auth.ts');
const app = 'https://portal.example.test';
const owner = {userId: SITE_OWNER_ID, email: 'owner@example.test'};
const previousPassword = 'Senha anterior, QA!';
const fixedPassword = 'Minha nova senha, QA!';
const oldFetch = global.fetch;
let member;
let providerAccount;
let providerPassword;
let providerCalls;
let onLookup;
let onReset;
let onIdentity;
let refused;
let background, challenge, authCode, sent, mailStatus, onExchange;

function seedMember(email, role) {
  const userId = 'supabase:' + randomUUID();
  sqlite.prepare(`INSERT INTO app_members (user_id, email, display_name, role, revision, status, requested_at)
    VALUES (?, ?, ?, ?, 1, 'active', '2026-01-01T00:00:00Z')`).run(userId, email, 'Pessoa de teste', role);
  return {userId, email, passwordSession: true, passwordSessionRevision: 1};
}

function data() {
  return sqlite.prepare('SELECT revision, status, password_change_required AS phase FROM app_members WHERE user_id=?').get(member.userId);
}

function request(options = {}, origin = app) {
  return POST(new Request(app + '/api/password-members', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: origin},
    body: JSON.stringify({action: 'reset_password', user_id: member.userId, revision: data().revision, confirmed: true, ...options}),
  }));
}

function login(password, newPassword) {
  return signInWithPassword(new Request(app + '/api/password-session'), env, member.email, password, newPassword)
    .then(session => session.cookie);
}

function readSession(cookie) {
  return resolvePasswordSession(new Request(app, {headers: {cookie: cookie.split(';')[0]}}), env);
}

global.fetch = async (url, init) => {
  const address = new URL(url);
  assert.equal(address.origin, env.MOBILIZA_SUPABASE_URL);
  assert.equal(init.redirect, 'manual');
  if (address.pathname.startsWith('/auth/v1/admin/users/')) {
    providerCalls.push(init.method);
    assert.equal(init.headers.get('apikey'), env.MOBILIZA_SUPABASE_SECRET_KEY);
    if (refused) return new Response(null, {status: 401});
    if (address.pathname.endsWith('/' + env.MOBILIZA_SUPABASE_OWNER_ID)) {
      assert.equal(init.method, 'GET');
      return Response.json({id: env.MOBILIZA_SUPABASE_OWNER_ID});
    }
    assert.equal(address.pathname, '/auth/v1/admin/users/' + providerAccount.id);
    if (init.method === 'GET') {
      await onLookup?.();
      return Response.json(providerAccount);
    }
    assert.equal(init.method, 'PUT');
    const credentials = JSON.parse(init.body);
    assert.deepEqual(Object.keys(credentials), ['password']);
    const errorResponse = await onReset?.();
    if (errorResponse) return errorResponse;
    providerPassword = credentials.password;
    return Response.json(providerAccount);
  }
  assert.equal(init.headers.get('apikey'), env.MOBILIZA_SUPABASE_PUBLISHABLE_KEY);
  if (address.pathname === '/auth/v1/recover') {
    assert.equal(init.method, 'POST');
    assert.equal(address.searchParams.get('redirect_to'), app + '/entrar?redefinir=1');
    const payload = JSON.parse(init.body);
    assert.deepEqual(Object.keys(payload).sort(), ['code_challenge','code_challenge_method','email']);
    assert.equal(payload.email, member.email);
    assert.equal(payload.code_challenge_method, 's256');
    assert.match(payload.code_challenge, /^[\w-]{43}$/);
    if (mailStatus !== 200) return new Response(null, {status: mailStatus});
    challenge = payload.code_challenge;
    sent++;
    authCode = randomUUID();
    return Response.json({});
  }
  if (address.pathname === '/auth/v1/token' && address.searchParams.get('grant_type') === 'pkce') {
    const {auth_code, code_verifier} = JSON.parse(init.body);
    if (auth_code !== authCode || createHash('sha256').update(code_verifier).digest('base64url') !== challenge) {
      return new Response(null, {status: 400});
    }
    authCode = null;
    await onExchange?.();
    return Response.json({access_token: 'test.test.test', user: providerAccount});
  }
  if (address.pathname === '/auth/v1/token') {
    const {email, password} = JSON.parse(init.body);
    return email === member.email && password === providerPassword
      ? Response.json({access_token: 'test.test.test', expires_in: 3600})
      : new Response(null, {status: 400});
  }
  assert.equal(address.pathname, '/auth/v1/user');
  assert.equal(init.headers.get('authorization'), 'Bearer test.test.test');
  await onIdentity?.();
  if (init.method === 'PUT') providerPassword = JSON.parse(init.body).password;
  return Response.json(providerAccount);
};

beforeEach(() => {
  sqlite.exec('DELETE FROM app_members; DELETE FROM password_sessions; DELETE FROM visit_rate_limits;');
  member = seedMember('member@example.test', 'general_manager');
  providerAccount = {id: member.userId.slice('supabase:'.length), email: member.email, email_confirmed_at: '2026-01-01T00:00:00Z'};
  providerPassword = previousPassword;
  providerCalls = [];
  onLookup = onReset = onIdentity = null;
  refused = false;
  background = [];
  challenge = authCode = onExchange = null;
  sent = 0;
  mailStatus = 200;
  env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS = JSON.stringify({[providerAccount.id]: member.email});
  env.MOBILIZA_PASSWORD_RECOVERY_ORIGIN = app;
  actor = owner;
});

after(() => {
  global.fetch = oldFetch;
  sqlite.close();
});

test('consulta de prontidão usa a chave administrativa sem gravação', async () => {
  assert.equal(await passwordMemberAdminReady({...env, MOBILIZA_SUPABASE_SECRET_KEY: ''}), false);
  assert.deepEqual(providerCalls, []);
  assert.equal(await passwordMemberAdminReady(env), true);
  refused = true;
  assert.equal(await passwordMemberAdminReady(env), false);
  assert.deepEqual(providerCalls, ['GET', 'GET']);
});

test('ADM redefine conta de outra pessoa, encerra a sessão anterior e exige senha definitiva', async () => {
  actor = seedMember('admin@example.test', 'admin');
  const originalCookie = await login(previousPassword);
  assert.ok(await readSession(originalCookie));
  const response = await request();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const body = await response.json();
  assert.equal(body.email, member.email);
  assert.equal(body.temporary_password, providerPassword);
  assert.notEqual(body.temporary_password, previousPassword);
  assert.equal(data().revision, 2);
  assert.equal(data().phase, 1);
  assert.equal(await readSession(originalCookie), null);
  await assert.rejects(login(previousPassword), {status: 401});
  await assert.rejects(login(providerPassword), {status: 409});
  const newCookie = await login(providerPassword, fixedPassword);
  assert.ok(await readSession(newCookie));
  assert.equal(data().phase, 0);
  assert.equal(data().revision, 3);
  assert.equal(providerPassword, fixedPassword);
});

test('verifica perfil, origem, confirmação, revisão e impede redefinição da própria conta', async () => {
  actor = member;
  assert.equal((await request()).status, 403);
  actor = seedMember('admin@example.test', 'admin');
  assert.equal((await request({user_id: actor.userId})).status, 400);
  assert.equal((await request({}, 'https://elsewhere.example.test')).status, 403);
  assert.equal((await request({confirmed: false})).status, 400);
  assert.equal((await request({password: 'external password'})).status, 400);
  assert.equal((await request({revision: 2})).status, 409);
  assert.deepEqual(providerCalls, []);
});

test('rejeita vínculo cujo e-mail diverge da conta no Supabase', async () => {
  providerAccount.email = 'changed@example.test';
  assert.equal((await request()).status, 409);
  assert.deepEqual(providerCalls, ['GET']);
  assert.equal(data().phase, 0);
  assert.equal(data().revision, 1);
});

test('rejeita concorrência com autotroca e revalida a revisão antes de gravar no Supabase', async () => {
  const setPhase = phase => sqlite.prepare('UPDATE app_members SET password_change_required=? WHERE user_id=?').run(phase, member.userId);
  setPhase(Math.floor(Date.now() / 1000));
  assert.equal((await request()).status, 409);
  assert.deepEqual(providerCalls, []);
  setPhase(0);
  onLookup = () => sqlite.prepare('UPDATE app_members SET revision=revision+1 WHERE user_id=?').run(member.userId);
  assert.equal((await request()).status, 409);
  assert.deepEqual(providerCalls, ['GET']);
});

test('em recusa explícita do Supabase, a senha não é revelada e a conta volta a aceitar login', async () => {
  const originalCookie = await login(previousPassword);
  onReset = () => new Response(null, {status: 422});
  const response = await request();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).temporary_password, undefined);
  assert.equal(data().phase, 0);
  assert.equal(await readSession(originalCookie), null);
  assert.ok(await readSession(await login(previousPassword)));
});

test('em resposta perdida, mantém bloqueio até nova redefinição e não revela a senha', async () => {
  onReset = () => { throw new Error('Simulated timeout'); };
  const response = await request();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).temporary_password, undefined);
  assert.ok(data().phase < 0);
  await assert.rejects(login(previousPassword, fixedPassword), {status: 409});
  assert.equal((await request()).status, 409);
  sqlite.prepare('UPDATE app_members SET password_change_required=password_change_required+61 WHERE user_id=?').run(member.userId);
  onReset = null;
  assert.equal((await request()).status, 200);
  assert.equal(data().phase, 1);
  assert.deepEqual(providerCalls, ['GET', 'PUT', 'GET', 'PUT']);
});

test('confirmações concorrentes da mesma revisão fazem uma única redefinição', async () => {
  const outcomes = await Promise.all([request(), request()]);
  assert.deepEqual(outcomes.map(response => response.status).sort(), [200, 409]);
  assert.equal(providerCalls.filter(method => method === 'PUT').length, 1);
  assert.equal(data().revision, 2);
});

test('uma sessão que autenticou a senha anterior em paralelo não herda a nova revisão', async () => {
  onIdentity = async () => {
    onIdentity = null;
    assert.equal((await request()).status, 200);
  };
  await assert.rejects(login(previousPassword, fixedPassword), {status: 401});
  assert.equal(data().phase, 1);
  assert.notEqual(providerPassword, fixedPassword);
});

test('login iniciado durante a reserva da redefinição não aceita a senha anterior ao final da operação', async () => {
  let continueLogin;
  const resetInProgress = Promise.withResolvers();
  let attempt;
  onReset = async () => {
    attempt = login(previousPassword, fixedPassword);
    await resetInProgress.promise;
  };
  onIdentity = () => {
    resetInProgress.resolve();
    return new Promise(resolve => { continueLogin = resolve; });
  };
  assert.equal((await request()).status, 200);
  continueLogin();
  await assert.rejects(attempt, {status: 401});
  assert.equal(data().phase, 1);
  assert.notEqual(providerPassword, fixedPassword);
});

test('revogação durante a escrita não permite revelar a senha gerada', async () => {
  onReset = () => {
    sqlite.prepare("UPDATE app_members SET revision=revision+1, status='revoked' WHERE user_id=?").run(member.userId);
  };
  const response = await request();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).temporary_password, undefined);
  assert.equal(data().status, 'revoked');
});

const sendLink = (body = {}) => request({action: 'send_password_link', ...body});
const recover = (body = {}, origin = app) => recovery(new Request(app + '/api/password-session/recovery', {
  method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin, 'cf-connecting-ip': '192.0.2.25'},
  body: JSON.stringify({action: 'request', email: member.email, ...body}),
}));
const finish = (code = authCode, password = fixedPassword) => recover({action: 'finish', code, password});

// Exercise the actual submit handler and endpoint with an in-memory browser and provider.
function openRecovery(query) {
  const fileName = 'app/entrar/password-recovery-form.tsx';
  const {outputText} = ts.transpileModule(fs.readFileSync(path.join(root, fileName), 'utf8'), {
    fileName, compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
  });
  let index = 0, mounted = false;
  const slots = [], listeners = {}, calls = [];
  const hooks = {
    useRef: current => slots[index++] ??= {current},
    useEffect: setup => { if (!mounted) setup(); },
    useState: initial => {
      const i = index++;
      return [slots[i] ??= initial, value => {slots[i] = value;}];
    },
  };
  const location = new URL('/entrar?' + query, app);
  const window = {
    location,
    history: {replaceState: (_state, _title, path) => {location.href = new URL(path, app).href;}},
    addEventListener: (event, fn) => {listeners[event] = fn;},
  };
  const send = async (url, init) => {
    const response = await recovery(new Request(app + url, {...init, headers: {...init.headers, Origin: app, 'cf-connecting-ip': '192.0.2.25'}}));
    calls.push([url, init.cache, init.credentials, init.redirect, response.status, response.headers.get('Cache-Control')?.includes('no-store')]);
    return response;
  };
  const exports = {};
  new Function('require', 'exports', 'window', 'fetch', 'FormData', outputText)(
    id => id === 'react' ? hooks : require(id), exports, window, send, class { constructor(form) {return form.fields;} });
  const render = () => {
    index = 0;
    const node = exports.default({finish: query.startsWith('redefinir'), enabled: true, loginHref: '/entrar?reautenticar=1'});
    mounted = true;
    return node.props.children.filter(Boolean);
  };
  const form = {fields: new Map(), reset() {this.fields.clear();}};
  const findForm = () => render().find(child => child.type === 'form');
  const first = findForm();
  if (first) first.props.ref.current = form;
  return {
    location, calls, listeners, fields: form.fields, findForm,
    success: () => render().some(child => child.props.role === 'status'),
    async submit(fields) {
      form.fields = new Map(Object.entries({email: member.email, ...fields}));
      await findForm().props.onSubmit({preventDefault() {}, currentTarget: form});
    },
  };
}

test('formulário de conta comum até o novo login com provedor em memória, sem retomada ou reutilização do código', async () => {
  sqlite.prepare("UPDATE app_members SET role='administrative_analyst' WHERE user_id=?").run(member.userId);
  const old = await login(previousPassword);
  const request = openRecovery('esqueci=1');
  await request.submit({});
  await Promise.all(background);
  assert.equal(sent, 1);
  assert.ok(request.success());
  const code = authCode;
  const reset = openRecovery('redefinir=1&code=' + code);
  assert.equal(reset.location.search === '?redefinir=1', true);
  await reset.submit({password: fixedPassword, confirm_password: previousPassword});
  assert.equal(reset.calls.length, 0);
  await reset.submit({password: fixedPassword, confirm_password: fixedPassword});
  assert.ok(reset.success());
  for (const screen of [request, reset]) {
    assert.deepEqual(screen.calls, [['/api/password-session/recovery', 'no-store', 'same-origin', 'error', 200, true]]);
    assert.ok(!screen.findForm());
  }
  assert.equal(await readSession(old), null);
  await assert.rejects(login(previousPassword), {status: 401});
  assert.equal((await readSession(await login(fixedPassword))).userId, member.userId);
  assert.equal((await finish(code)).status, 400);
  assert.equal(sqlite.prepare('SELECT role FROM app_members WHERE user_id=?').get(member.userId).role, 'administrative_analyst');
});

test('retorno pelo histórico e código ambíguo não permitem reenvio de senha', () => {
  const code = randomUUID();
  const restored = openRecovery('redefinir=1&code=' + code);
  restored.fields.set('password', fixedPassword);
  restored.listeners.pagehide();
  assert.equal(restored.fields.size, 0);
  assert.ok(!restored.findForm());
  assert.equal(restored.calls.length, 0);
  const duplicate = openRecovery('redefinir=1&code=' + code + '&code=' + code);
  assert.ok(!duplicate.findForm());
  assert.equal(duplicate.location.search === '?redefinir=1', true);
});

test('recuperação pública responde igual e não envia para endereço desconhecido, revogado ou sem caixa validada', async () => {
  const enabled = env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS;
  for (const email of ['unknown@example.test', member.email]) {
    if (email === member.email) env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS = JSON.stringify({[providerAccount.id]: 'other@example.test'});
    const result = await recover({email});
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {ok: true});
  }
  env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS = enabled;
  sqlite.exec("UPDATE app_members SET status='revoked'");
  assert.deepEqual(await (await recover()).json(), {ok: true});
  await Promise.all(background);
  assert.equal(sent, 0);
  assert.deepEqual(providerCalls, []);
});

test('recuperação pública com PKCE encerra sessões ao trocar senha e não recria o colaborador', async () => {
  const session = await login(previousPassword);
  const result = await recover({email: member.email.toUpperCase()});
  assert.equal(result.status, 200);
  assert.match(result.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await result.json(), {ok: true});
  assert.equal(background.length, 1);
  await Promise.all(background);
  assert.equal(sent, 1);
  const code = authCode;
  assert.ok(await readSession(session));
  assert.equal((await finish(code, 'short')).status, 400);
  assert.equal((await finish(randomUUID())).status, 400);
  assert.equal(providerPassword, previousPassword);
  const done = await finish(code);
  assert.equal(done.status, 200);
  assert.equal(done.headers.get('Set-Cookie'), null);
  assert.deepEqual(await done.json(), {ok: true});
  assert.deepEqual({...data()}, {revision: 2, phase: 0, status: 'active'});
  assert.equal(await readSession(session), null);
  assert.equal((await finish(code)).status, 400);
  await assert.rejects(login(previousPassword), {status: 401});
  assert.ok(await readSession(await login(fixedPassword)));
  assert.equal(sqlite.prepare('SELECT count(*) n FROM app_members').get().n, 1);
});

test('ADM pede um link para conta vinculada, sem receber código ou senha e sem trocar o perfil', async () => {
  actor = seedMember('admin@example.test', 'admin');
  const answer = await sendLink();
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), {ok: true});
  assert.equal(sent, 1);
  assert.equal(providerPassword, previousPassword);
  assert.equal((await sendLink()).status, 429);
  assert.equal((await finish()).status, 200);
  assert.equal(sqlite.prepare('SELECT role FROM app_members WHERE user_id=?').get(member.userId).role, 'general_manager');
});

test('nega origem divergente, destino injetado, falta de confirmação, revisão vencida e ator sem perfil ADM', async () => {
  assert.equal((await recover({}, 'https://another.example.test')).status, 403);
  assert.equal((await recover({redirect_to: 'https://another.example.test'})).status, 400);
  assert.equal((await sendLink({confirmed: false})).status, 400);
  assert.equal((await sendLink({revision: 99})).status, 409);
  assert.equal((await sendLink({email: 'outside@example.test'})).status, 400);
  actor = member;
  assert.equal((await sendLink()).status, 403);
  assert.equal(sent, 0);
});

test('bloqueia configuração sem allowlist ou origem segura e rejeita endereço não confirmado no provedor', async () => {
  env.MOBILIZA_PASSWORD_RECOVERY_ORIGIN = 'http://portal.example.test';
  assert.equal((await sendLink()).status, 409);
  env.MOBILIZA_PASSWORD_RECOVERY_ORIGIN = app;
  const pairs = env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS;
  env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS = '{}';
  assert.equal((await sendLink()).status, 409);
  env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS = pairs;
  providerAccount.email_confirmed_at = null;
  assert.equal((await sendLink()).status, 409);
  assert.equal(sent, 0);
});

test('link vencido ou anterior à alteração do perfil não pode redefinir', async () => {
  assert.equal((await sendLink()).status, 200);
  sqlite.exec("UPDATE app_members SET revision=revision+1");
  assert.equal((await finish()).status, 400);
  sqlite.exec("UPDATE app_members SET revision=1; UPDATE visit_rate_limits SET expires_at=0");
  assert.equal((await finish()).status, 400);
  assert.equal(providerPassword, previousPassword);
});

test('falha de envio é visível ao ADM, sem afetar sessões', async () => {
  const cookie = await login(previousPassword);
  mailStatus = 429;
  assert.equal((await sendLink()).status, 503);
  assert.ok(await readSession(cookie));
  assert.equal(sent, 0);
});

test('a revisão e a identidade são conferidas de novo antes da escrita', async () => {
  assert.equal((await sendLink()).status, 200);
  onExchange = () => sqlite.exec("UPDATE app_members SET status='revoked', revision=revision+1");
  assert.equal((await finish()).status, 409);
  assert.equal(providerPassword, previousPassword);
});

test('nunca atualiza outra conta, mesmo se o provedor retornar outro UID', async () => {
  assert.equal((await sendLink()).status, 200);
  onExchange = () => { providerAccount.id = randomUUID(); };
  assert.equal((await finish()).status, 400);
  assert.equal(providerPassword, previousPassword);
});

test('limite por origem não depende de o e-mail existir', async () => {
  for (let i = 0; i < 12; i++) assert.equal((await recover({email: 'unknown@example.test'})).status, 200);
  assert.equal((await recover()).status, 429);
  await Promise.all(background);
  assert.equal(sent, 0);
});

// Same SQLite database, provider stub and session validation as the reset tests.
// Keep the binding fixed for the entire case: rebuilding it from the new member
// revision after reset would hide the bug.
function leadFixture() {
  const lead = member.userId, tenant = SITE_OWNER_ID, at = new Date().toISOString();
  sqlite.prepare("UPDATE app_members SET role='maintenance_lead' WHERE user_id=?").run(lead);
  const client = randomUUID(), siteA = randomUUID(), siteB = randomUUID();
  const houseA = randomUUID(), houseB = randomUUID();
  sqlite.prepare('INSERT INTO clients(id,owner_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?)')
    .run(client,tenant,client,randomUUID(),tenant,at);
  for (const [site,house] of [[siteA,houseA],[siteB,houseB]]) {
    sqlite.prepare('INSERT INTO cost_centers(id,owner_id,client_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(site,tenant,client,site,randomUUID(),tenant,at);
    sqlite.prepare("INSERT INTO properties(id,owner_id,name,address,state_code,created_at,worksite_id) VALUES(?,?,?,'QA','PA',?,?)")
      .run(house,tenant,house,at,site);
  }
  const bind = (revision,ids=[siteA]) => ({
    MOBILIZA_MAINTENANCE_WORKSITES: JSON.stringify({[lead]:{revision,worksite_ids:ids}}),
  });
  const binding = bind(data().revision);
  const {runWithRegionalAccess} = load('lib/regional-access.ts');
  const {operatorFor, operatorGuard, recheckOperator} = load('lib/app-access.ts');
  const {first,all} = load('lib/maintenance.ts');
  async function call(cookie, id, write=false, policy=binding) {
    const session = await readSession(cookie);
    assert.ok(session, 'must reach scope checks with an authenticated session');
    const signedIn = {...session,passwordSession:true,passwordSessionRevision:session.revision};
    const api = load('lib/occupancy-api.ts').createOccupancyApi({
      getOperator:()=>operatorFor(signedIn), operatorGuard, recheckOperator, first, all, db:()=>env.DB,
      noCache:{'Cache-Control':'no-store'},
    });
    const req = new Request(app+'/api/occupancy'+(id&&!write?'?property_id='+id:''), {
      method:write?'POST':'GET',
      headers:{Origin:app,'Content-Type':'application/json','oai-authenticated-user-id':session.userId},
      body:write?JSON.stringify({action:'room_create',name:'QA',capacity:1,capacity_confirmed:true,
        property_id:id,property_revision:0,confirmed:true,request_id:randomUUID()}):undefined,
    });
    return runWithRegionalAccess(req,env.DB,()=>api[req.method](req),policy);
  }
  async function verify(cookie) {
    const listing = await call(cookie);
    assert.equal(listing.status,200);
    assert.deepEqual((await listing.json()).properties.map(p=>p.id),[houseA]);
    assert.equal((await call(cookie,houseA)).status,200);
    assert.equal((await call(cookie,houseB)).status,404);
    assert.equal((await call(cookie,houseB,true)).status,404);
    assert.equal((await call(cookie,houseA,true)).status,200);
    const saved = sqlite.prepare('SELECT property_id FROM occupancy_rooms WHERE property_id IN (?,?)').all(houseA,houseB);
    assert.deepEqual(saved.map(row=>row.property_id),[houseA]);
  }
  return {lead,houseA,houseB,bind,binding,call,verify};
}

async function startRecovery() {
  assert.equal((await recover()).status,200);
  await Promise.all(background);
  assert.ok(authCode);
  return authCode;
}

for (const status of [200,422,503]) test('worksite scope after provider response '+status, async()=>{
  const {call,houseA,verify} = leadFixture();
  const old = await login(previousPassword);
  assert.equal((await call(old,houseA)).status,200);
  const code = await startRecovery();
  const provider = global.fetch;
  let writes=0;
  global.fetch = async (url,init)=>{
    if(init.method==='PUT' && new URL(url).pathname==='/auth/v1/user'){
      writes++;
      if(status!==200)return new Response(null,{status});
    }
    return provider(url,init);
  };
  let response;
  try {response=await finish(code);} finally {global.fetch=provider;}
  assert.equal(writes,1);
  assert.equal(response.status,status===422?400:status);
  assert.equal(data().revision,2);
  assert.equal(await readSession(old),null);
  if (status===503) {
    assert.ok(data().phase<0);
    await assert.rejects(login(previousPassword),{status:409});
    return;
  }
  assert.equal(data().phase,0);
  assert.equal((await finish(code)).status,400);
  await verify(await login(status===200?fixedPassword:previousPassword));
});

test('worksite scope survives admin reset followed by mandatory first change',async()=>{
  const {verify} = leadFixture();
  const old = await login(previousPassword);
  const res = await request();
  assert.equal(res.status,200);
  assert.equal(await readSession(old),null);
  assert.equal(data().phase,1);
  await assert.rejects(login(providerPassword),{status:409});
  const cookie = await login(providerPassword,fixedPassword);
  assert.equal(data().revision,3);
  await verify(cookie);
});

test('worksite scope denies missing, malformed, stale and future bindings after reset',async()=>{
  const {call,houseA,bind} = leadFixture();
  assert.equal((await finish(await startRecovery())).status,200);
  const cookie=await login(fixedPassword);
  for (const invalid of [{},{MOBILIZA_MAINTENANCE_WORKSITES:'{'},bind(1,[]),bind(1,['bad']),bind(0),bind(2),bind(7)]) {
    assert.equal((await call(cookie,houseA,false,invalid)).status,403);
    assert.equal((await call(cookie,houseA,true,invalid)).status,403);
  }
  assert.equal(sqlite.prepare('SELECT count(*) n FROM occupancy_rooms WHERE property_id=?').get(houseA).n,0);
});

test('worksite revocation survives reactivation and another reset',async()=>{
  const {call,houseA,lead} = leadFixture();
  assert.equal((await finish(await startRecovery())).status,200);
  const cookie=await login(fixedPassword);
  assert.equal((await call(cookie,houseA)).status,200);
  sqlite.prepare("UPDATE app_members SET status='revoked',revision=revision+1 WHERE user_id=?").run(lead);
  assert.equal(await readSession(cookie),null);
  await assert.rejects(login(fixedPassword));
  sqlite.prepare("UPDATE app_members SET status='active',revision=revision+1 WHERE user_id=?").run(lead);
  assert.equal((await call(await login(fixedPassword),houseA)).status,403);
  sqlite.exec('UPDATE visit_rate_limits SET expires_at=0');
  assert.equal((await finish(await startRecovery(),previousPassword)).status,200);
  const current=await login(previousPassword);
  assert.equal((await call(current,houseA)).status,403);
  assert.equal((await call(current,houseA,true)).status,403);
});

test('worksite revocation during exchange cannot be replaced by password recovery',async()=>{
  const {lead} = leadFixture();
  const old = await login(previousPassword);
  const code=await startRecovery();
  onExchange=()=>sqlite.prepare("UPDATE app_members SET status='revoked',revision=revision+1 WHERE user_id=?").run(lead);
  assert.equal((await finish(code)).status,409);
  assert.equal(data().status,'revoked');
  assert.equal(await readSession(old),null);
  assert.equal(providerPassword,previousPassword);
});

test('worksite removal takes effect immediately and a reset cannot create a missing grant',async()=>{
  const {lead,houseA,call} = leadFixture();
  const old=await login(previousPassword);
  assert.equal((await call(old,houseA)).status,200);
  const removed={MOBILIZA_MAINTENANCE_WORKSITES:'{}'};
  assert.equal((await call(old,houseA,false,removed)).status,403);
  assert.equal((await finish(await startRecovery())).status,200);
  const current=await login(fixedPassword);
  assert.equal((await call(current,houseA,true,removed)).status,403);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM occupancy_rooms WHERE property_id=?').get(houseA).n,0);
  assert.equal(sqlite.prepare('SELECT role FROM app_members WHERE user_id=?').get(lead).role,'maintenance_lead');
});

test('worksite credentials do not restore a previous grant after role changes',async()=>{
  const {lead,houseA,call} = leadFixture();
  assert.equal((await finish(await startRecovery())).status,200);
  const old=await login(fixedPassword);
  assert.equal((await call(old,houseA)).status,200);
  const role=sqlite.prepare('UPDATE app_members SET role=?,revision=revision+1 WHERE user_id=?');
  role.run('administrative_analyst',lead);
  role.run('maintenance_lead',lead);
  assert.equal(await readSession(old),null);
  const current=await login(fixedPassword);
  assert.equal((await call(current,houseA)).status,403);
  assert.equal((await call(current,houseA,true)).status,403);
});

test('worksite scope denies inconsistent markers and does not repair them through password reset',async()=>{
  const {lead,houseA,call} = leadFixture();
  sqlite.prepare('UPDATE app_members SET worksite_member_revision=99 WHERE user_id=?').run(lead);
  assert.equal((await call(await login(previousPassword),houseA)).status,403);
  assert.equal((await finish(await startRecovery())).status,200);
  const cookie=await login(fixedPassword);
  assert.equal((await call(cookie,houseA)).status,403);
  assert.equal((await call(cookie,houseA,true)).status,403);
});
