// Offline WAHA envelope -> real Central ingest -> SQLite/D1 integration checks.
// No network, n8n execution, WAHA connection, message send or production data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {DatabaseSync} = require('node:sqlite');
const {randomUUID} = require('node:crypto');
const root = path.resolve(__dirname, '..');
const cache = {};
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file].exports;
  const module = {exports: {}};
  cache[file] = module;
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  }}).outputText;
  const req = id => id.startsWith('.') ? load(path.resolve(path.dirname(file), id) + (path.extname(id) ? '' : '.ts')) : require(id);
  new Function('require', 'module', 'exports', js)(req, module, module.exports);
  return module.exports;
}
const {createN8nWhatsappEvents, normalizeN8nWhatsappEvent, N8N_WHATSAPP_EVENT_MAX_BODY} = load('lib/n8n-whatsapp-events.ts');
const {createWhatsappApi} = load('lib/whatsapp-api.ts');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for (const name of fs.readdirSync(path.join(root, 'drizzle')).filter(name => /^\d{4}.*\.sql$/.test(name)).sort()) {
  sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', name), 'utf8'));
}
class Statement {
  constructor(sql, args = []) {this.sql = sql; this.args = args;}
  bind(...args) {return new Statement(this.sql, args);}
  async first() {return sqlite.prepare(this.sql).get(...this.args) || null;}
  async all() {return {results: sqlite.prepare(this.sql).all(...this.args)};}
  async run() {return {meta: sqlite.prepare(this.sql).run(...this.args)};}
}
const d1 = {
  prepare: sql => new Statement(sql),
  batch: async statements => {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map(s => ({meta: sqlite.prepare(s.sql).run(...s.args)}));
      sqlite.exec('COMMIT');
      return results;
    } catch (error) {sqlite.exec('ROLLBACK'); throw error;}
  },
};
const NOW = new Date('2026-12-03T18:00:00.000Z');
const OWNER = 'owner-n8n-events-qa';
const GROUP = '120363000000000001@g.us';
const UNMONITORED = '120363000000000002@g.us';
const OTHER_OWNER = 'owner-other-qa';
const ORIGIN = 'https://qa.example';
const operator = {
  actor: {userId: OWNER, email: 'qa@example.test', displayName: 'Integração QA', fullName: 'Integração QA'},
  ownerId: OWNER, role: 'operator', title: 'Integração QA', revision: 0, integrationId: 'events-qa',
};
const central = createWhatsappApi({
  getOperator: async () => operator, recheckOperator: async () => {}, operatorGuard: () => ({sql: '1', args: []}),
  isRegionalRequest: () => false, db: () => d1,
  first: async (sql, ...args) => sqlite.prepare(sql).get(...args) || null,
  all: async (sql, ...args) => sqlite.prepare(sql).all(...args),
  noCache: {'Cache-Control': 'no-store'}, now: () => NOW,
});
const ingested = [];
async function ingest(body) {
  ingested.push(body);
  return central.POST(new Request(ORIGIN + '/api/whatsapp', {
    method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/json'}, body: JSON.stringify(body),
  }));
}
const events = createN8nWhatsappEvents({session: 'cg', now: () => NOW, ingest});
const row = (sql, ...args) => sqlite.prepare(sql).get(...args);
function group(jid, monitored, owner = OWNER) {
  sqlite.prepare(`INSERT INTO whatsapp_chats(id,owner_id,chat_jid,kind,name,monitored,monitored_changed_at,revision,created_at,updated_at)
    VALUES(?,?,?,'group','Grupo QA',?,?,0,?,?)`).run(randomUUID(), owner, jid, monitored,
    '2026-12-03T17:00:00.000Z', NOW.toISOString(), NOW.toISOString());
}
group(GROUP, 1);
group(UNMONITORED, 0);
group(GROUP, 1, OTHER_OWNER);
function envelope(id = 'one', changes = {}, top = {}) {
  return {id: 'evt_delivery_qa', timestamp: NOW.getTime(), session: 'cg', event: 'message', payload: {
    id: `false_${GROUP}_${id}`, from: GROUP, to: '5591000000000@c.us', fromMe: false,
    participant: '5591000000001@c.us', timestamp: Math.floor(NOW.getTime() / 1000) - 60,
    body: 'Registro QA sintético', hasMedia: false, _data: {type: 'chat', notifyName: 'Participante QA'},
    ...changes,
  }, ...top};
}
async function post(value, extra = {}) {
  const response = await events.POST(new Request(ORIGIN + '/api/whatsapp/events', {
    method: 'POST', headers: {'content-type': 'application/json', ...extra.headers},
    body: typeof value === 'string' ? value : JSON.stringify(value),
  }));
  return {status: response.status, headers: response.headers, data: await response.json()};
}
function freeze(value) {
  if (value && typeof value === 'object') {Object.freeze(value); for (const child of Object.values(value)) freeze(child);}
  return value;
}
const outcomes = [];
async function test(name, fn) {
  try {await fn(); outcomes.push(true); console.log('PASS', name);}
  catch (error) {outcomes.push(false); console.error('FAIL', name, error.stack);}
}
(async () => {
  await test('normalization preserves input and copies only retained Central fields', () => {
    const input = freeze(envelope('normalized', {
      id: {_serialized: `false_${GROUP}_normalized`, fromMe: false},
      body: '  Texto QA\nsegunda linha  ', hasMedia: true,
      media: {mimetype: 'image/jpeg', url: 'https://private.invalid/media', data: 'PRIVATE_MEDIA'},
      replyTo: {body: 'PRIVATE_QUOTED_MESSAGE'}, _data: {type: 'image', notifyName: 'Participante QA', internal: 'PRIVATE_ENGINE_DATA'},
    }, {metadata: {token: 'NOT_A_REAL_TOKEN'}, owner_id: OTHER_OWNER, action: 'monitor'}));
    const before = JSON.stringify(input);
    const result = normalizeN8nWhatsappEvent(input, {session: 'cg', now: () => NOW});
    assert.equal(JSON.stringify(input), before);
    assert.equal(result.ignored, 0);
    assert.equal(result.messages.length, 1);
    assert.deepEqual(result.messages[0], {
      chat_jid: GROUP, chat_name: '', wa_message_id: `false_${GROUP}_normalized`,
      timestamp: '2026-12-03T17:59:00.000Z', from_me: false,
      sender_jid: '5591000000001@c.us', sender_name: 'Participante QA',
      kind: 'image', body: 'Texto QA\nsegunda linha', has_media: true,
    });
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_|NOT_A_REAL_TOKEN|owner_id|monitor/);
  });
  await test('real ingest stores once across provider retries and duplicate event subscriptions', async () => {
    const input = envelope('replayed');
    assert.deepEqual((await post(input)).data, {stored: 1, duplicates: 0, unmonitored: 0, ignored: 0});
    const retried = await post({...input, id: 'evt_other_delivery', event: 'message.any', timestamp: NOW.getTime() + 90000});
    assert.deepEqual(retried.data, {stored: 0, duplicates: 1, unmonitored: 0, ignored: 0});
    const stored = row('SELECT * FROM whatsapp_messages WHERE wa_message_id=?', input.payload.id);
    assert.equal(stored.owner_id, OWNER);
    assert.equal(stored.sent_at, '2026-12-03T17:59:00.000Z');
    assert.equal(stored.analyzed_at, null);
    assert.equal(row('SELECT count(*) n FROM whatsapp_messages WHERE owner_id=?', OTHER_OWNER).n, 0);
    assert.ok(ingested.every(body => body.action === 'ingest' && !Object.hasOwn(body, 'owner_id')));
  });
  await test('polling and webhook share the exact persistent message identity', async () => {
    const input = envelope('polling');
    const normalized = normalizeN8nWhatsappEvent(input, {session: 'cg', now: () => NOW});
    assert.equal((await ingest({action: 'ingest', messages: normalized.messages})).status, 200);
    assert.deepEqual((await post(input)).data, {stored: 0, duplicates: 1, unmonitored: 0, ignored: 0});
  });
  await test('monitoring and the original message time remain the storage privacy boundary', async () => {
    const unmonitored = await post(envelope('unmonitored', {from: UNMONITORED, id: `false_${UNMONITORED}_unmonitored`}));
    assert.deepEqual(unmonitored.data, {stored: 0, duplicates: 0, unmonitored: 1, ignored: 0});
    const early = await post(envelope('before-notice', {timestamp: Math.floor(NOW.getTime() / 1000) - 7200}));
    assert.deepEqual(early.data, {stored: 0, duplicates: 0, unmonitored: 1, ignored: 0});
    assert.equal(row("SELECT count(*) n FROM whatsapp_messages WHERE wa_message_id LIKE '%unmonitored' OR wa_message_id LIKE '%before-notice'").n, 0);
    const unknownGroup = '120363000000000003@g.us';
    assert.equal((await post(envelope('unknown', {from: unknownGroup, id: `false_${unknownGroup}_unknown`}))).data.unmonitored, 1);
    assert.equal(row('SELECT monitored FROM whatsapp_chats WHERE owner_id=? AND chat_jid=?', OWNER, unknownGroup).monitored, 0);
  });
  await test('direct chats, statuses, ACKs and reactions never call ingest', async () => {
    const before = ingested.length;
    for (const input of [envelope('direct', {from: '5591000000001@c.us'}),
      envelope('status', {from: 'status@broadcast'}), envelope('ack', {}, {event: 'message.ack'}),
      envelope('reaction', {_data: {type: 'reaction'}}), envelope('session', {}, {event: 'session.status'})]) {
      const result = await post(input);
      assert.equal(result.status, 200);
      assert.deepEqual(result.data, {stored: 0, duplicates: 0, unmonitored: 0, ignored: 1});
    }
    assert.equal(ingested.length, before);
  });
  await test('own sends and media-only messages cannot enter incoming text analysis', async () => {
    const own = envelope('own', {id: `true_${GROUP}_own`, fromMe: true, from: '5591000000000@c.us', to: GROUP}, {event: 'message.any'});
    assert.equal((await post(own)).data.stored, 1);
    const sent = row('SELECT direction,analyzed_at FROM whatsapp_messages WHERE wa_message_id=?', own.payload.id);
    assert.equal(sent.direction, 'out');
    assert.ok(sent.analyzed_at);
    const media = envelope('media', {body: '', hasMedia: true, media: {mimetype: 'image/png', url: 'https://private.invalid/file', data: 'PRIVATE_BYTES'}, _data: {}});
    assert.equal((await post(media)).data.stored, 1);
    const stored = row('SELECT kind,body,analyzed_at FROM whatsapp_messages WHERE wa_message_id=?', media.payload.id);
    assert.equal(stored.kind, 'image');
    assert.equal(stored.body, null);
    assert.ok(stored.analyzed_at);
    assert.doesNotMatch(JSON.stringify(ingested), /private\.invalid|PRIVATE_BYTES/);
  });
  await test('expired messages are ignored without retaining their contents', async () => {
    const before = ingested.length;
    const expired = await post(envelope('expired', {timestamp: Math.floor(NOW.getTime() / 1000) - 91 * 86400}));
    assert.equal(expired.data.ignored, 1);
    assert.equal(ingested.length, before);
    assert.equal(row("SELECT count(*) n FROM whatsapp_messages WHERE wa_message_id LIKE '%expired'").n, 0);
  });
  await test('wrong session and malformed identity/direction/time cannot bypass validation', async () => {
    const before = ingested.length;
    assert.equal((await post(envelope('session', {}, {session: 'other'}))).status, 403);
    for (const change of [{id: 'x'.repeat(201)}, {id: 'has space'}, {fromMe: 'false'},
      {fromMe: true}, {id: {_serialized: `false_${GROUP}_inconsistent`, fromMe: true}},
      {timestamp: undefined}, {timestamp: 'invalid'}, {timestamp: NOW.getTime() + 2 * 86400000},
      {body: {text: 'invalid'}}, {to: UNMONITORED}]) assert.equal((await post(envelope('invalid', change))).status, 400);
    assert.equal((await post({session: 'cg', event: 'message', payload: []})).status, 400);
    assert.equal(ingested.length, before);
    const unavailable = createN8nWhatsappEvents({session: '', now: () => NOW, ingest});
    assert.equal((await unavailable.POST(new Request(ORIGIN, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(envelope())}))).status, 503);
  });
  await test('HTTP parser enforces format and actual streamed byte limit', async () => {
    assert.equal((await post(envelope(), {headers: {'content-type': 'text/plain'}})).status, 415);
    assert.equal((await post('{')).status, 400);
    assert.equal((await post(envelope(), {headers: {'content-length': String(N8N_WHATSAPP_EVENT_MAX_BODY + 1)}})).status, 413);
    assert.equal((await post(envelope('oversized', {_data: {data: 'x'.repeat(N8N_WHATSAPP_EVENT_MAX_BODY)}}))).status, 413);
    const response = await events.POST(new Request(ORIGIN));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'POST');
  });
  await test('acknowledgement awaits storage and preserves domain retry/error responses', async () => {
    let entered, release;
    const called = new Promise(resolve => {entered = resolve;});
    const committed = new Promise(resolve => {release = resolve;});
    const handler = createN8nWhatsappEvents({session: 'cg', now: () => NOW, ingest: async body => {
      assert.equal(body.action, 'ingest'); entered(); await committed;
      return Response.json({error: 'Fila temporariamente indisponível.'}, {status: 429, headers: {'Retry-After': '60'}});
    }});
    let resolved = false;
    const pending = handler.POST(new Request(ORIGIN, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(envelope('await'))})).then(response => {resolved = true; return response;});
    await called;
    assert.equal(resolved, false);
    release();
    const response = await pending;
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '60');
    const failing = createN8nWhatsappEvents({session: 'cg', now: () => NOW, ingest: async () => {throw Error('PRIVATE_PROVIDER_DETAILS');}});
    const failed = await failing.POST(new Request(ORIGIN, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(envelope('failure'))}));
    assert.equal(failed.status, 503);
    assert.doesNotMatch(await failed.text(), /PRIVATE_PROVIDER_DETAILS/);
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  });
  sqlite.close();
  if (outcomes.some(ok => !ok)) process.exitCode = 1;
})().catch(error => {sqlite.close(); console.error(error); process.exitCode = 1;});
