// Current D1 queues, real migrations and handlers. All transports are local fakes;
// this suite does not call n8n, WAHA or the production database.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const {DatabaseSync} = require('node:sqlite'), {randomUUID} = require('node:crypto');
const root = path.resolve(__dirname, '..'), OWNER = 'owner-n8n-qa', OTHER = 'another-owner-qa';
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for (const file of fs.readdirSync(path.join(root, 'drizzle')).filter(name => /^\d{4}.*\.sql$/.test(name)).sort()) sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', file), 'utf8'));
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
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file].exports;
  const mod = {exports: {}}; cache[file] = mod;
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const req = id => id.startsWith('.') ? load(path.resolve(path.dirname(file), id) + '.ts') : require(id);
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports);
  return mod.exports;
}
const {createN8nMessageAutomation} = load('lib/n8n-message-automation.ts');
const {createWhatsappApi} = load('lib/whatsapp-api.ts');
const run = (sql, ...args) => sqlite.prepare(sql).run(...args);
const row = (sql, ...args) => sqlite.prepare(sql).get(...args);
const NOW = '2026-12-03T20:00:00.000Z', OLD = '2026-08-01T00:00:00.000Z';
let clock = new Date(NOW);
function group(monitored = 1, owner = OWNER) {
  const id = randomUUID();
  run('INSERT INTO whatsapp_chats (id,owner_id,chat_jid,name,monitored,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', id, owner, `${Date.now()}${Math.floor(Math.random() * 1e7)}@g.us`, 'Grupo QA', monitored, NOW, NOW);
  return id;
}
function notice({owner = OWNER, chat = null, target = chat ? 'group' : 'requester', status = 'queued', created = NOW, claimed = null, waId = null} = {}) {
  const id = randomUUID();
  run('INSERT INTO request_notices (id,owner_id,source,source_id,protocol,event,event_key,target,chat_id,requester_jid,body,status,created_at,claimed_at,wa_message_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', id, owner, 'intake', randomUUID(), 'MAN-QA-001', 'received', randomUUID(), target, chat, target === 'requester' ? '5591999990000@c.us' : null, 'Aviso de teste isolado', status, created, claimed, waId);
  return id;
}
function sendRow(chat, {owner = OWNER, status = 'queued', created = NOW, claimed = null, waId = null} = {}) {
  const id = randomUUID();
  run('INSERT INTO whatsapp_outbox (id,owner_id,chat_id,body,status,created_by_user_id,created_by_name,request_id,created_at,claimed_at,wa_message_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, owner, chat, 'Mensagem de teste isolado', status, 'qa', 'QA', randomUUID(), created, claimed, waId);
  return id;
}
function api(send, extra = {}) {return createN8nMessageAutomation({db: () => db, ownerId: OWNER, now: () => clock, send, ...extra});}
const state = (table, id) => row(`SELECT * FROM ${table} WHERE id=?`, id);
const failed = (promise, status) => assert.rejects(promise, e => e.status === status);
let passed = 0;
async function test(name, fn) {
  try {await fn(); passed++; console.log('PASS', name);} catch (e) {console.error('FAIL', name, e.stack); process.exitCode = 1;}
}

(async () => {
  await test('empty queues are real queries and return no message data', async () => {
    const adapter = api(async () => {throw Error('unexpected transport');});
    assert.deepEqual(await adapter.dispatch('requests'), {claimed: 0, sent: 0, failed: 0});
    assert.deepEqual(await adapter.dispatch('groups'), {claimed: 0, sent: 0, failed: 0});
  });
  await test('readiness failure preserves queued rows', async () => {
    const id = notice();
    await assert.rejects(api(async () => {throw Error('unexpected transport');}, {ready: async () => {throw Error('not ready');}}).dispatch('requests'), /not ready/);
    assert.equal(state('request_notices', id).status, 'queued');
    run('DELETE FROM request_notices WHERE id=?', id);
  });
  await test('request dispatch marks a real notice sent and does not consume group sends', async () => {
    const chat = group(), id = notice({chat}), groupSend = sendRow(chat), calls = [];
    const result = await api(async m => {calls.push(m); return {provider_id: 'qa-request-1'};}).dispatch('requests');
    assert.deepEqual(result, {claimed: 1, sent: 1, failed: 0});
    assert.equal(calls[0].event_id, id); assert.equal(calls[0].queue, 'requests');
    assert.equal(state('request_notices', id).wa_message_id, 'qa-request-1');
    assert.equal(state('whatsapp_outbox', groupSend).status, 'queued');
    assert.equal(row('SELECT count(*) n FROM whatsapp_messages WHERE chat_id=?', chat).n, 1);
    run("UPDATE whatsapp_outbox SET status='cancelled' WHERE id=?", groupSend);
  });
  await test('group dispatch records delivery in a followed group and leaves request notices alone', async () => {
    const chat = group(), id = sendRow(chat), request = notice(), calls = [];
    assert.deepEqual(await api(async m => {calls.push(m); return {provider_id: 'qa-group-1'};}).dispatch('groups'), {claimed: 1, sent: 1, failed: 0});
    assert.equal(calls[0].event_id, id); assert.equal(calls[0].queue, 'groups');
    assert.equal(state('whatsapp_outbox', id).status, 'sent');
    assert.equal(state('request_notices', request).status, 'queued');
    assert.equal(row('SELECT count(*) n FROM whatsapp_messages WHERE chat_id=?', chat).n, 1);
    run("UPDATE request_notices SET status='cancelled' WHERE id=?", request);
  });
  await test('unfollowed group delivery stores no message history or participant text', async () => {
    const chat = group(0); sendRow(chat);
    await api(async () => ({provider_id: 'qa-unfollowed'})).dispatch('groups');
    assert.equal(row('SELECT count(*) n FROM whatsapp_messages WHERE chat_id=?', chat).n, 0);
    assert.equal(row('SELECT last_message_at FROM whatsapp_chats WHERE id=?', chat).last_message_at, null);
  });
  await test('parallel consumers send each row at most once', async () => {
    const id = notice(), calls = [];
    const send = async m => {calls.push(m.event_id); await new Promise(resolve => setImmediate(resolve)); return {provider_id: 'qa-parallel'};};
    const results = await Promise.all([api(send).dispatch('requests'), api(send).dispatch('requests')]);
    assert.deepEqual(calls, [id]);
    assert.equal(results.reduce((sum, x) => sum + x.claimed, 0), 1);
    assert.equal(state('request_notices', id).status, 'sent');
  });
  await test('existing outbox_claim and compatibility consumer share the reservation', async () => {
    const chat = group(), id = sendRow(chat);
    const op = {actor: {userId: 'qa', fullName: 'QA', displayName: 'QA'}, ownerId: OWNER, role: 'operator', revision: 0, title: 'QA', integrationId: 'qa-integration'};
    const legacy = createWhatsappApi({getOperator: async () => op, recheckOperator: async () => {}, operatorGuard: () => ({sql: '1', args: []}), isRegionalRequest: () => false, first: async (sql, ...args) => row(sql, ...args) || null, all: async (sql, ...args) => sqlite.prepare(sql).all(...args), db: () => db, noCache: {}, now: () => clock});
    const response = await legacy.POST(new Request('https://qa.invalid/api/whatsapp', {method: 'POST', headers: {origin: 'https://qa.invalid', 'content-type': 'application/json'}, body: JSON.stringify({action: 'outbox_claim', limit: 10})}));
    assert.equal(response.status, 200); assert.ok((await response.json()).messages.some(m => m.id === id));
    assert.deepEqual(await api(async () => {throw Error('must not send');}).dispatch('groups'), {claimed: 0, sent: 0, failed: 0});
    await api(async () => ({})).receipt(id, 'qa-legacy', 'groups');
  });
  await test('uncertain transport failure becomes failed and is never automatically retried', async () => {
    const id = notice(), calls = [];
    const adapter = api(async m => {calls.push(m.event_id); throw Error('timeout with private destination 5591988887777');});
    assert.deepEqual(await adapter.dispatch('requests'), {claimed: 1, sent: 0, failed: 1});
    assert.equal(state('request_notices', id).status, 'failed');
    assert.ok(!state('request_notices', id).error.includes('5591988887777'));
    assert.deepEqual(await adapter.dispatch('requests'), {claimed: 0, sent: 0, failed: 0});
    assert.deepEqual(calls, [id]);
  });
  await test('missing or malformed provider acknowledgements never mark a row sent', async () => {
    for (const value of [undefined, '', 'invalid\nack']) {
      const id = notice();
      assert.equal((await api(async () => ({provider_id: value})).dispatch('requests')).failed, 1);
      assert.equal(state('request_notices', id).status, 'failed');
    }
  });
  await test('receipt requires an existing reserved row and preserves owner boundaries', async () => {
    const adapter = api(async () => ({})), other = notice({owner: OTHER, status: 'sending', claimed: NOW}), queued = notice();
    await failed(adapter.receipt(other, 'qa-other'), 404);
    await failed(adapter.receipt(randomUUID(), 'qa-absent'), 404);
    await failed(adapter.receipt(queued, 'qa-queued'), 409);
    assert.equal(state('request_notices', other).status, 'sending');
    assert.equal(state('request_notices', queued).status, 'queued');
    run("UPDATE request_notices SET status='cancelled' WHERE id IN (?,?)", other, queued);
  });
  await test('replayed receipt is idempotent and divergent provider IDs are rejected', async () => {
    const chat = group(), id = notice({chat, status: 'sending', claimed: NOW}), adapter = api(async () => ({}));
    const first = await adapter.receipt(id, 'qa-receipt');
    assert.equal(first.replayed, false);
    assert.equal((await adapter.receipt(id, 'qa-receipt')).replayed, true);
    await failed(adapter.receipt(id, 'qa-divergent'), 409);
    assert.equal(row('SELECT count(*) n FROM whatsapp_messages WHERE chat_id=?', chat).n, 1);
  });
  await test('a receipt arriving before dispatch returns is acknowledged without another send', async () => {
    const id = notice(), calls = []; let adapter;
    adapter = api(async m => {calls.push(m.event_id); await adapter.receipt(m.event_id, 'qa-early-receipt'); return {provider_id: 'qa-early-receipt'};});
    assert.deepEqual(await adapter.dispatch('requests'), {claimed: 1, sent: 1, failed: 0});
    assert.deepEqual(calls, [id]); assert.equal(state('request_notices', id).status, 'sent');
  });
  await test('simultaneous divergent receipts cannot add a second history message', async () => {
    const chat = group(), id = notice({chat, status: 'sending', claimed: NOW}), adapter = api(async () => ({}));
    const results = await Promise.allSettled([adapter.receipt(id, 'qa-race-a'), adapter.receipt(id, 'qa-race-b')]);
    assert.equal(results.filter(x => x.status === 'fulfilled').length, 1);
    assert.equal(results.find(x => x.status === 'rejected').reason.status, 409);
    const messages = sqlite.prepare('SELECT wa_message_id FROM whatsapp_messages WHERE chat_id=?').all(chat);
    assert.equal(messages.length, 1); assert.equal(messages[0].wa_message_id, state('request_notices', id).wa_message_id);
  });
  await test('stale reservations fail without replaying messages and expired notices cancel', async () => {
    const stale = '2026-12-03T19:00:00.000Z', noticeId = notice({status: 'sending', claimed: stale});
    const chat = group(), groupId = sendRow(chat, {status: 'sending', claimed: stale}), expired = notice({created: OLD});
    const adapter = api(async () => {throw Error('must not send');});
    await adapter.dispatch('requests'); await adapter.dispatch('groups');
    assert.equal(state('request_notices', noticeId).status, 'failed');
    assert.equal(state('whatsapp_outbox', groupId).status, 'failed');
    assert.equal(state('request_notices', expired).status, 'cancelled');
  });
  await test('dispatch limit is three messages per queue and does not leak destination data', async () => {
    const ids = Array.from({length: 4}, () => notice()), adapter = api(async m => ({provider_id: 'qa-limit-' + m.event_id}));
    const result = await adapter.dispatch('requests');
    assert.deepEqual(result, {claimed: 3, sent: 3, failed: 0});
    assert.equal(ids.filter(id => state('request_notices', id).status === 'queued').length, 1);
    assert.deepEqual(Object.keys(result), ['claimed', 'sent', 'failed']);
    await adapter.dispatch('requests');
  });
  await test('foreign keys remain valid after delivery and receipt races', () => assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []));
  console.log(`${passed} n8n message automation tests passed`);
  sqlite.close();
})();
