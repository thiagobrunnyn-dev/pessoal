// Six authenticated API adapters, with actual handlers and SQLite migrations.
// Transport/RPC are local fakes: no production database, workflow or WhatsApp send.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const {DatabaseSync} = require('node:sqlite'), {randomUUID} = require('node:crypto');
const root = path.resolve(__dirname, '..'), OWNER = 'owner-n8n-api-qa', LEGACY_OWNER = 'legacy-owner-qa';
const TOKEN = 'a'.repeat(64), ORIGIN = 'https://qa.example', NOW = new Date('2026-12-03T20:00:00.000Z');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for (const file of fs.readdirSync(path.join(root, 'drizzle')).filter(f => /^\d{4}.*\.sql$/.test(f)).sort()) sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', file), 'utf8'));
class Statement {
  constructor(sql, args = []) {this.sql = sql; this.args = args;}
  bind(...args) {return new Statement(this.sql, args);}
  async first() {return sqlite.prepare(this.sql).get(...this.args) || null;}
  async all() {return {results: sqlite.prepare(this.sql).all(...this.args)};}
  async run() {return {meta: sqlite.prepare(this.sql).run(...this.args)};}
}
const db = {
  prepare: sql => new Statement(sql),
  batch: async statements => {
    sqlite.exec('BEGIN IMMEDIATE');
    try {const result = statements.map(s => ({meta: sqlite.prepare(s.sql).run(...s.args)})); sqlite.exec('COMMIT'); return result;}
    catch (error) {sqlite.exec('ROLLBACK'); throw error;}
  },
};
const cache = {};
function load(file, runtimeStub) {
  file = path.resolve(root, file);
  if (!runtimeStub && cache[file]) return cache[file].exports;
  const mod = {exports: {}};
  if (!runtimeStub) cache[file] = mod;
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true}}).outputText;
  const req = id => {
    if (runtimeStub && id.endsWith('/n8n-runtime')) return {n8nApi: runtimeStub};
    if (id.startsWith('.')) {
      const target = path.resolve(path.dirname(file), id) + (path.extname(id) ? '' : '.ts');
      if (target.endsWith('.json')) return JSON.parse(fs.readFileSync(target, 'utf8'));
      return load(target, runtimeStub);
    }
    return require(id);
  };
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports);
  return mod.exports;
}
const {createN8nApi} = load('lib/n8n-api.ts');
const {createWhatsappApi} = load('lib/whatsapp-api.ts');
const {RequestError} = load('lib/http-security.ts');
const run = (sql, ...args) => sqlite.prepare(sql).run(...args);
const row = (sql, ...args) => sqlite.prepare(sql).get(...args);
const calls = {rpc: [], delivery: [], ready: 0, ingest: []};
let rpcImpl = async name => name === 'mobiliza_omie_claim' ? {job: null} : name === 'mobiliza_laundry_claim' ? {item: null} : {ok: true};
let requestReceiptImpl = async () => ({found: false});
let readyImpl = async () => {};
let deliveryImpl = async payload => ({provider_id: 'qa-provider-' + payload.event_id});
const op = {actor: {userId: 'integration:qa', displayName: 'QA', fullName: 'QA', email: ''}, ownerId: OWNER, role: 'operator', title: 'QA', revision: 0, integrationId: 'n8n-qa'};
const central = createWhatsappApi({getOperator: async () => op, recheckOperator: async () => {}, operatorGuard: () => ({sql: '1', args: []}), isRegionalRequest: () => false,
  first: async (sql, ...args) => row(sql, ...args) || null, all: async (sql, ...args) => sqlite.prepare(sql).all(...args), db: () => db, noCache: {}, now: () => NOW});
const dependencies = {
  db: () => db, ownerId: OWNER, now: () => NOW,
  config: () => ({token: TOKEN, session: 'cg', legacyOwnerId: LEGACY_OWNER}),
  rpc: async (name, body) => {calls.rpc.push({name, body}); return name === 'mobiliza_request_receipt' ? requestReceiptImpl(body) : rpcImpl(name, body);},
  ready: async () => {calls.ready++; return readyImpl();},
  deliver: async payload => {calls.delivery.push(payload); return deliveryImpl(payload);},
  ingest: async body => {
    calls.ingest.push(body);
    return central.POST(new Request(ORIGIN + '/api/whatsapp', {method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/json'}, body: JSON.stringify(body)}));
  },
};
const api = createN8nApi(dependencies);
const PATHS = {
  events: '/api/whatsapp/events', groups: '/api/whatsapp/group-automation', requests: '/api/request-messaging/automation',
  health: '/api/operations-health/events', omie: '/api/omie/worker', laundry: '/api/laundry/automation',
};
const totals = () => ({rpc: calls.rpc.length, delivery: calls.delivery.length, ready: calls.ready, ingest: calls.ingest.length,
  health: row('SELECT count(*) n FROM n8n_health_events').n, messages: row('SELECT count(*) n FROM whatsapp_messages').n});
async function call(kind, body, options = {}) {
  const method = options.method || 'POST', handlers = (options.api || api).route(kind);
  const headers = {'content-type': 'application/json', authorization: 'Bearer ' + TOKEN, ...(options.headers || {})};
  if (options.anonymous) delete headers.authorization;
  const req = new Request(ORIGIN + PATHS[kind] + (options.query || ''), {method, headers, ...(body === undefined ? {} : {body: options.raw === undefined ? JSON.stringify(body) : options.raw})});
  const response = await (method === 'POST' ? handlers.POST : handlers.GET)(req);
  let data;
  try {data = await response.json();} catch {data = null;}
  return {status: response.status, headers: response.headers, data};
}
function group(monitored = 1) {
  const id = randomUUID(), jid = '120363' + Math.floor(Math.random() * 1e12).toString().padStart(12, '0') + '@g.us';
  run('INSERT INTO whatsapp_chats (id,owner_id,chat_jid,name,monitored,monitored_changed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)', id, OWNER, jid, 'Grupo QA', monitored, '2026-12-03T19:00:00.000Z', NOW.toISOString(), NOW.toISOString());
  return {id, jid};
}
function notice(status = 'queued') {
  const id = randomUUID();
  run('INSERT INTO request_notices (id,owner_id,source,source_id,protocol,event,event_key,target,requester_jid,body,status,created_at,claimed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', id, OWNER, 'intake', randomUUID(), 'MAN-QA-100', 'received', randomUUID(), 'requester', '5591999990000@c.us', 'Mensagem de teste isolado', status, NOW.toISOString(), status === 'sending' ? NOW.toISOString() : null);
  return id;
}
function groupSend(chat, status = 'queued') {
  const id = randomUUID();
  run('INSERT INTO whatsapp_outbox (id,owner_id,chat_id,body,status,created_by_user_id,created_by_name,request_id,created_at,claimed_at) VALUES (?,?,?,?,?,?,?,?,?,?)', id, OWNER, chat.id, 'Mensagem de grupo QA', status, 'qa', 'QA', randomUUID(), NOW.toISOString(), status === 'sending' ? NOW.toISOString() : null);
  return id;
}
let passed = 0;
async function test(name, fn) {
  try {await fn(); passed++; console.log('PASS', name);} catch (error) {console.error('FAIL', name, error.stack); process.exitCode = 1;}
}

(async () => {
  await test('all six exported route files bind the intended factory handler', () => {
    for (const [kind, url] of Object.entries(PATHS)) {
      const sentinel = {GET: () => 'GET ' + kind, POST: () => 'POST ' + kind};
      const route = load('app' + url + '/route.ts', {route: selected => {assert.equal(selected, kind); return sentinel;}});
      assert.equal(route.dynamic, 'force-dynamic'); assert.equal(route.GET, sentinel.GET); assert.equal(route.POST, sentinel.POST);
    }
  });
  await test('missing, wrong and existing read/agent credentials fail before side effects', async () => {
    const before = totals();
    for (const kind of Object.keys(PATHS)) {
      assert.equal((await call(kind, {action: 'dispatch'}, {anonymous: true})).status, 401);
      for (const credential of ['Bearer ' + 'b'.repeat(64), 'Bearer mbl_read_only_qa', 'Bearer old-agent-qa', 'Basic qa']) {
        assert.equal((await call(kind, {action: 'dispatch'}, {headers: {authorization: credential}})).status, 401);
      }
    }
    assert.deepEqual(totals(), before);
  });
  await test('visitor origins and cookies are rejected even with the machine token', async () => {
    const before = totals();
    for (const kind of Object.keys(PATHS)) for (const headers of [{origin: ORIGIN}, {origin: ''}, {cookie: 'session=qa'}, {cookie: ''}]) assert.equal((await call(kind, {action: 'dispatch'}, {headers})).status, 403);
    assert.deepEqual(totals(), before);
  });
  await test('unconfigured authentication is unavailable and never falls back to another key', async () => {
    const unconfigured = createN8nApi({...dependencies, config: () => ({session: 'cg', legacyOwnerId: LEGACY_OWNER})});
    const result = await call('omie', {action: 'claim'}, {api: unconfigured});
    assert.equal(result.status, 503); assert.equal(result.data.retryable, false);
  });
  await test('GET readiness has no claims, delivery, ingestion or database writes', async () => {
    const before = totals();
    for (const kind of Object.keys(PATHS)) {
      const result = await call(kind, undefined, {method: 'GET'});
      assert.equal(result.status, 200); assert.deepEqual(result.data, {ready: true, route: kind, contract_version: 1});
      assert.match(result.headers.get('cache-control'), /no-store/); assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
    }
    assert.deepEqual(totals(), before);
  });
  await test('unsupported methods and POST query parameters cannot trigger work', async () => {
    const before = totals();
    assert.equal((await call('requests', undefined, {method: 'DELETE'})).status, 405);
    assert.equal((await call('requests', {action: 'dispatch'}, {query: '?owner_id=another'})).status, 400);
    assert.deepEqual(totals(), before);
  });
  await test('invalid JSON, content types and non-object payloads are rejected', async () => {
    const before = totals();
    assert.equal((await call('requests', {}, {raw: '{bad json'})).status, 400);
    assert.equal((await call('requests', {action: 'dispatch'}, {headers: {'content-type': 'text/plain'}})).status, 415);
    for (const body of [null, [], 'dispatch']) assert.equal((await call('requests', body)).status, 400);
    assert.deepEqual(totals(), before);
  });
  await test('owner overrides and unknown actions fail across worker contracts', async () => {
    const before = totals();
    for (const [kind, action] of [['groups', 'dispatch'], ['requests', 'dispatch'], ['omie', 'claim'], ['laundry', 'dispatch']]) {
      assert.equal((await call(kind, {action, owner_id: 'another-owner'})).status, 400);
      assert.equal((await call(kind, {action: 'delete'})).status, 400);
    }
    assert.equal((await call('health', {owner_id: 'another-owner'})).status, 400);
    assert.deepEqual(totals(), before);
  });
  await test('Omie claim uses the fixed legacy owner without checking WhatsApp', async () => {
    const before = totals();
    readyImpl = async () => {throw new RequestError('WhatsApp indisponível.', 503);};
    rpcImpl = async name => name === 'mobiliza_omie_claim' ? {job: {id: 'job-qa', lease: 'lease-qa', path: 'geral/departamentos', call: 'ListarDepartamentos', param: [{pagina: 1}]}} : {ok: true};
    const result = await call('omie', {action: 'claim'});
    assert.equal(result.status, 200); assert.equal(result.data.job.id, 'job-qa');
    assert.equal(calls.ready, before.ready); assert.equal(calls.delivery.length, before.delivery);
    assert.deepEqual(calls.rpc.at(-1), {name: 'mobiliza_omie_claim', body: {p_owner_id: LEGACY_OWNER}});
    readyImpl = async () => {};
  });
  await test('Omie completion validates the contract and redacts upstream errors', async () => {
    rpcImpl = async () => ({status: 'done'});
    assert.equal((await call('omie', {action: 'complete', job_id: 'job-qa', lease: 'lease-qa', http_status: 200, retry_after: 0, response: {total: 1}})).status, 200);
    assert.equal(calls.rpc.at(-1).body.p_owner_id, LEGACY_OWNER);
    const before = calls.rpc.length;
    assert.equal((await call('omie', {action: 'complete', job_id: 'job-qa', lease: 'lease-qa', http_status: 200, retry_after: 0, response: {app_secret: 'qa-secret'}})).status, 400);
    assert.equal(calls.rpc.length, before);
    rpcImpl = async () => {throw Error('private payload qa-secret and financial row');};
    const result = await call('omie', {action: 'claim'});
    assert.equal(result.status, 503); assert.ok(!JSON.stringify(result.data).includes('qa-secret'));
  });
  await test('Omie business errors and ambiguous completions cannot become successful executions', async () => {
    const complete = {action: 'complete', job_id: 'job-qa', lease: 'lease-qa', http_status: 200, retry_after: 0, response: {total: 1}};
    for (const [result, status] of [
      [{status: 'done'}, 200], [{status: 'done', duplicate: true}, 200],
      [{status: 'error', review_required: true}, 422], [{status: 'error', duplicate: true}, 422],
      [{status: 'uncertain', retry_automatic: false}, 502], [{status: 'uncertain', duplicate: true}, 502],
      [{status: 'cancelled', duplicate: true}, 409], [{status: 'queued', duplicate: true}, 409],
    ]) {
      rpcImpl = async () => result;
      assert.equal((await call('omie', complete)).status, status, JSON.stringify(result));
      assert.equal(calls.rpc.at(-1).name, 'mobiliza_omie_complete');
    }
  });
  await test('legacy queues require an explicit owner link', async () => {
    const unlinked = createN8nApi({...dependencies, config: () => ({token: TOKEN, session: 'cg'})});
    const before = totals();
    for (const kind of ['omie', 'laundry']) {
      assert.equal((await call(kind, {action: kind === 'omie' ? 'claim' : 'dispatch'}, {api: unlinked})).status, 503);
      assert.equal((await call(kind, undefined, {method: 'GET', api: unlinked})).status, 503);
    }
    assert.deepEqual(totals(), before);
  });
  await test('laundry dispatch checks delivery before reserving a historical item', async () => {
    const before = calls.rpc.length;
    readyImpl = async () => {throw new RequestError('WhatsApp indisponível.', 503);};
    assert.equal((await call('laundry', {action: 'dispatch'})).status, 503);
    assert.equal(calls.rpc.length, before);
    readyImpl = async () => {};
    rpcImpl = async name => name === 'mobiliza_laundry_claim' ? {item: null} : {ok: true};
    const result = await call('laundry', {action: 'dispatch'});
    assert.equal(result.status, 200); assert.deepEqual(result.data, {sent: 0, uncertain: 0, failed: 0});
    assert.equal(calls.rpc.at(-1).body.p_owner_id, LEGACY_OWNER);
  });
  await test('laundry ambiguous or invalid delivery produces HTTP failure for monitoring', async () => {
    for (const mode of ['uncertain', 'failed']) {
      let pending = {id: randomUUID(), kind: mode === 'failed' ? 'invalid' : 'rol', whatsapp: '5591999990000', protocol: 'ROL-QA-001', week_start: '2026-11-30', snapshot: {name: 'QA isolado'}, items: {camisa: 1}};
      const settlements = [];
      rpcImpl = async (name, args) => {
        if (name === 'mobiliza_laundry_claim') {const item = pending; pending = null; return {item};}
        settlements.push(args); return {status: args.p_status};
      };
      deliveryImpl = async () => {throw Error('timeout isolado');};
      const result = await call('laundry', {action: 'dispatch'});
      assert.equal(result.status, 502, mode);
      assert.equal(result.data[mode], 1); assert.equal(settlements[0].p_status, mode);
    }
    deliveryImpl = async payload => ({provider_id: 'qa-provider-' + payload.event_id});
  });
  await test('laundry receipts acknowledge only sent events and preserve conflicts without delivery', async () => {
    const previous = rpcImpl, before = totals();
    const receipt = {action: 'receipt', event_id: randomUUID(), provider_id: 'qa-laundry-receipt'};
    try {
      for (const [outcome, status] of [
        [{status: 'sent'}, 200], [{status: 'sent', duplicate: true}, 200],
        [{status: 'queued', duplicate: true}, 409], [{status: 'failed', duplicate: true}, 409],
        [{status: 'uncertain'}, 502], [{status: 'uncertain', duplicate: true}, 502],
        [{status: 'error'}, 409], [{}, 409],
      ]) {
        rpcImpl = async (name, body) => {
          assert.equal(name, 'mobiliza_laundry_receipt');
          assert.deepEqual(body, {p_owner_id: LEGACY_OWNER, p_event_id: receipt.event_id, p_provider_id: receipt.provider_id});
          return outcome;
        };
        const result = await call('laundry', receipt);
        assert.equal(result.status, status, JSON.stringify(outcome));
        assert.deepEqual(result.data, outcome);
      }
      assert.equal(calls.delivery.length, before.delivery);
      assert.equal(calls.ready, before.ready);
    } finally {rpcImpl = previous;}
  });
  await test('request/group dispatch keeps queued messages intact when transport is down', async () => {
    const requestId = notice(), chat = group(), groupId = groupSend(chat), before = calls.delivery.length;
    readyImpl = async () => {throw new RequestError('WhatsApp indisponível.', 503);};
    for (const kind of ['requests', 'groups']) assert.equal((await call(kind, {action: 'dispatch'})).status, 503);
    assert.equal(row('SELECT status FROM request_notices WHERE id=?', requestId).status, 'queued');
    assert.equal(row('SELECT status FROM whatsapp_outbox WHERE id=?', groupId).status, 'queued');
    assert.equal(calls.delivery.length, before);
    run("UPDATE request_notices SET status='cancelled' WHERE id=?", requestId); run("UPDATE whatsapp_outbox SET status='cancelled' WHERE id=?", groupId);
    readyImpl = async () => {};
  });
  await test('concurrent request dispatch sends one current D1 notice only once', async () => {
    const id = notice(), before = calls.delivery.length;
    deliveryImpl = async payload => {await new Promise(resolve => setImmediate(resolve)); return {provider_id: 'qa-parallel-' + payload.event_id};};
    const results = await Promise.all([call('requests', {action: 'dispatch'}), call('requests', {action: 'dispatch'})]);
    assert.ok(results.every(r => r.status === 200));
    assert.equal(results.reduce((sum, r) => sum + r.data.sent, 0), 1);
    assert.equal(calls.delivery.length - before, 1); assert.equal(calls.delivery.at(-1).event_id, id);
    assert.equal(row('SELECT status FROM request_notices WHERE id=?', id).status, 'sent');
    const again = await call('requests', {action: 'dispatch'}); assert.equal(again.data.claimed, 0); assert.equal(calls.delivery.length - before, 1);
  });
  await test('group dispatch reaches the existing panel outbox with an isolated payload', async () => {
    const chat = group(), id = groupSend(chat), before = calls.delivery.length;
    assert.equal((await call('groups', {action: 'dispatch'})).status, 200);
    const delivery = calls.delivery.at(-1);
    assert.equal(calls.delivery.length - before, 1); assert.deepEqual(Object.keys(delivery).sort(), ['chatId', 'event_id', 'text']);
    assert.equal(delivery.event_id, id); assert.equal(delivery.chatId, chat.jid);
    assert.equal(row('SELECT status FROM whatsapp_outbox WHERE id=?', id).status, 'sent');
    assert.equal(row('SELECT count(*) n FROM whatsapp_messages WHERE chat_id=?', chat.id).n, 1);
  });
  await test('ambiguous delivery returns an HTTP error and is not automatically repeated', async () => {
    const id = notice(), before = calls.delivery.length;
    deliveryImpl = async () => {throw Error('private transport failure');};
    const result = await call('requests', {action: 'dispatch'});
    assert.equal(result.status, 502); assert.equal(result.data.failed, 1); assert.equal(row('SELECT status FROM request_notices WHERE id=?', id).status, 'failed');
    assert.equal((await call('requests', {action: 'dispatch'})).data.claimed, 0); assert.equal(calls.delivery.length - before, 1);
    deliveryImpl = async payload => ({provider_id: 'qa-provider-' + payload.event_id});
  });
  await test('receipts require IDs, reject unsupported group actions and never invent events', async () => {
    const before = totals(), id = notice('sending');
    assert.equal((await call('requests', {action: 'receipt', provider_id: 'qa'})).status, 404);
    assert.equal((await call('requests', {action: 'receipt', event_id: id})).status, 400);
    assert.equal((await call('requests', {action: 'receipt', event_id: randomUUID(), provider_id: 'qa'})).status, 404);
    assert.equal((await call('groups', {action: 'receipt', event_id: id, provider_id: 'qa'})).status, 400);
    assert.equal(calls.delivery.length, before.delivery);
    const first = await call('requests', {action: 'receipt', event_id: id, provider_id: 'qa-receipt'});
    assert.equal(first.status, 200); assert.equal(first.data.replayed, false);
    const replay = await call('requests', {action: 'receipt', event_id: id, provider_id: 'qa-receipt'});
    assert.equal(replay.status, 200); assert.equal(replay.data.replayed, true);
    assert.equal((await call('requests', {action: 'receipt', event_id: id, provider_id: 'qa-different'})).status, 409);
  });
  await test('historical request receipts use the fixed owner and preserve genuine not-found/conflict outcomes', async () => {
    const id = randomUUID(), body = {action: 'receipt', event_id: id, provider_id: 'qa-historical-receipt'};
    requestReceiptImpl = async () => ({found: false});
    assert.equal((await call('requests', body)).status, 404);
    assert.deepEqual(calls.rpc.at(-1), {name: 'mobiliza_request_receipt', body: {p_owner_id: LEGACY_OWNER, p_event_id: id, p_provider_id: body.provider_id}});
    requestReceiptImpl = async () => ({found: true, status: 'sent', duplicate: false});
    const first = await call('requests', body); assert.equal(first.status, 200); assert.equal(first.data.status, 'sent');
    requestReceiptImpl = async () => ({found: true, status: 'sent', duplicate: true});
    const replay = await call('requests', body); assert.equal(replay.status, 200); assert.equal(replay.data.replayed, true);
    requestReceiptImpl = async () => ({found: true, status: 'conflict'});
    assert.equal((await call('requests', body)).status, 409);
    const before = calls.rpc.length, queued = notice();
    assert.equal((await call('requests', {...body, event_id: queued})).status, 409);
    assert.equal((await call('requests', {...body, provider_id: 'invalid\nprovider'})).status, 400);
    assert.equal((await call('requests', {...body, owner_id: 'another'})).status, 400);
    assert.equal(calls.rpc.length, before, 'local conflicts and invalid data must not fall through to the historical queue');
    run("UPDATE request_notices SET status='cancelled' WHERE id=?", queued);
    requestReceiptImpl = async () => ({found: false});
  });
  await test('health events are stored once with metadata only and fixed owner', async () => {
    const body = {workflow_id: 'example-workflow-01', execution_id: '12345', event_type: 'workflow_failed', occurred_at: NOW.toISOString()};
    const first = await call('health', body), replay = await call('health', body);
    assert.equal(first.status, 200); assert.deepEqual(first.data, {stored: true, duplicate: false});
    assert.deepEqual(replay.data, {stored: false, duplicate: true});
    const stored = row('SELECT * FROM n8n_health_events WHERE execution_id=?', '12345');
    assert.equal(stored.owner_id, OWNER); assert.deepEqual(Object.keys(stored).sort(), ['event_type', 'execution_id', 'id', 'occurred_at', 'owner_id', 'received_at', 'workflow_id']);
    const before = totals();
    for (const extra of [{error: 'private text'}, {owner_id: 'another'}, {occurred_at: '2099-01-01T00:00:00Z'}, {workflow_id: 'unknown'}, {event_type: 'arbitrary'}]) assert.equal((await call('health', {...body, ...extra})).status, 400);
    assert.deepEqual(totals(), before);
  });
  await test('authenticated WAHA envelope reaches only normalized owner-scoped Central ingest', async () => {
    const chat = group(), before = calls.ingest.length;
    const body = {session: 'cg', event: 'message.any', payload: {id: 'false_' + chat.jid + '_qa-event', chatId: chat.jid, from: chat.jid, to: '5591999990000@c.us', participant: '5591999990001@c.us', fromMe: false, timestamp: Math.floor(NOW.getTime() / 1000) - 30, body: 'Mensagem QA', type: 'chat'}};
    const first = await call('events', body), replay = await call('events', body);
    assert.equal(first.status, 200); assert.equal(first.data.stored, 1); assert.equal(replay.data.duplicates, 1);
    assert.equal(calls.ingest.length - before, 2);
    assert.equal(calls.ingest.at(-1).action, 'ingest'); assert.deepEqual(Object.keys(calls.ingest.at(-1)).sort(), ['action', 'messages']);
    assert.equal(row('SELECT owner_id FROM whatsapp_messages WHERE wa_message_id=?', body.payload.id).owner_id, OWNER);
    assert.equal((await call('events', {...body, session: 'another'})).status, 403);
    assert.equal((await call('events', {action: 'send', owner_id: 'another'})).status, 400);
  });
  await test('foreign-key integrity is preserved by every adapter', () => assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []));
  console.log(`${passed} n8n API tests passed`);
  sqlite.close();
})();
