// Service/security contracts with transport mocks and real migrations + SQLite.
// All credentials, destinations, PDF bytes and event metadata are synthetic.
const assert = require('node:assert/strict');
const {createHash, randomUUID} = require('node:crypto');
const {load, database} = require('./n8n-service-harness.cjs');
const service = load('lib/n8n-service.ts');
const {RequestError} = load('lib/http-security.ts');
const {createN8nDelivery} = load('lib/n8n-delivery.ts');
const {createN8nSupabaseRpc} = load('lib/n8n-supabase-rpc.ts');
const {createN8nHealthEvents, HEALTH_WORKFLOWS} = load('lib/n8n-health-events.ts');
const {sqlite, d1} = database();
const TOKEN = 'a'.repeat(64), WRONG = 'b'.repeat(64);
const DELIVERY_URL = 'https://n8n.example.invalid/webhook/mobiliza-api-delivery';
const SUPABASE = 'https://' + 'a'.repeat(20) + '.supabase.co';
const SUPABASE_KEY = 'sb_secret_' + 'A'.repeat(32);
const NOW = new Date('2026-12-03T20:00:00.000Z');
const OWNER = 'owner-n8n-service-qa', OTHER = 'other-n8n-service-qa';
const request = (headers = {}) => new Request('https://qa.example/api/operations-health/events', {method: 'POST', headers});
const deliveryConfig = changes => ({url: DELIVERY_URL, token: TOKEN, session: 'cg', ...changes});
const rpcConfig = changes => ({origin: SUPABASE, key: SUPABASE_KEY, ...changes});
const payload = changes => ({event_id: '00000000-0000-4000-8000-000000000001', chatId: '5591000000000@c.us', text: 'Mensagem QA sintética', ...changes});
const pdf = changes => ({mimetype: 'application/pdf', filename: 'Mobiliza-QA.pdf', data: Buffer.from('%PDF-1.7\n% Offline QA fixture\n').toString('base64'), ...changes});
const metadata = changes => ({workflow_id: HEALTH_WORKFLOWS[0], execution_id: '123456', event_type: 'workflow_failed', occurred_at: '2026-12-03T19:59:00.000Z', ...changes});
const health = createN8nHealthEvents({db: () => d1, ownerId: OWNER, now: () => NOW});
const otherHealth = createN8nHealthEvents({db: () => d1, ownerId: OTHER, now: () => NOW});
const count = (where = '1', ...args) => sqlite.prepare('SELECT count(*) n FROM n8n_health_events WHERE ' + where).get(...args).n;
const rejectsStatus = (fn, status) => assert.rejects(Promise.resolve().then(fn), error => {
  assert.ok(error instanceof RequestError, error?.constructor?.name);
  assert.equal(error.status, status);
  return true;
});
async function withTimeouts(run, abort = false) {
  const original = AbortSignal.timeout;
  const durations = [];
  AbortSignal.timeout = milliseconds => {
    durations.push(milliseconds);
    const controller = new AbortController();
    if (abort) queueMicrotask(() => controller.abort(new DOMException('Synthetic timeout', 'TimeoutError')));
    return controller.signal;
  };
  try {await run(durations);} finally {AbortSignal.timeout = original;}
}
const outcomes = [];
async function test(name, fn) {
  try {await fn(); outcomes.push(true); console.log('PASS', name);}
  catch (error) {outcomes.push(false); console.error('FAIL', name, error.stack);}
}
(async () => {
  await test('machine auth rejects missing/wrong/browser credentials and accepts the configured bearer', () => {
    assert.throws(() => service.authorizeN8n(request(), TOKEN), error => error.status === 401);
    for (const authorization of ['Bearer ' + WRONG, 'Bearer short', 'bearer ' + TOKEN, 'Bearer  ' + TOKEN, 'Bearer ' + TOKEN.toUpperCase()]) {
      assert.throws(() => service.authorizeN8n(request({authorization}), TOKEN), error => error.status === 401);
    }
    for (const browser of [{origin: 'https://qa.example'}, {cookie: 'session=synthetic'}, {origin: 'null'}]) {
      assert.throws(() => service.authorizeN8n(request({authorization: 'Bearer ' + TOKEN, ...browser}), TOKEN), error => error.status === 403);
    }
    assert.doesNotThrow(() => service.authorizeN8n(request({authorization: 'Bearer ' + TOKEN}), TOKEN));
    for (const token of [undefined, '', 'bad', 'A'.repeat(64)]) {
      assert.throws(() => service.authorizeN8n(request({authorization: 'Bearer ' + TOKEN}), token), error => error.status === 503);
    }
  });
  await test('error responses and object field allowlists hide upstream data and reject PII extras', async () => {
    const secret = 'PRIVATE_PROVIDER_BODY https://private.invalid/financial-record';
    const unknown = service.n8nError(new Error(secret));
    assert.equal(unknown.status, 503);
    assert.doesNotMatch(await unknown.text(), /PRIVATE_PROVIDER_BODY|private\.invalid/);
    const known = service.n8nError(new RequestError('Metadados inválidos.', 400));
    assert.equal(known.status, 400);
    assert.equal(known.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.equal(known.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(known.headers.get('referrer-policy'), 'no-referrer');
    for (const value of [null, [], 'text', 1, true]) assert.throws(() => service.objectBody(value), error => error.status === 400);
    assert.deepEqual(service.objectBody({action: 'claim'}), {action: 'claim'});
    assert.throws(() => service.onlyFields({action: 'claim', phone: 'synthetic'}, ['action']), error => error.status === 400);
    assert.throws(() => service.onlyFields(JSON.parse('{"__proto__":{"token":"synthetic"}}'), ['action']), error => error.status === 400);
  });
  await test('upstream JSON reader enforces actual byte bounds, valid JSON and nonempty body', async () => {
    assert.deepEqual(await service.boundedResponse(Response.json({ok: true}), 100), {ok: true});
    await rejectsStatus(() => service.boundedResponse(new Response(null)), 502);
    await rejectsStatus(() => service.boundedResponse(new Response('PRIVATE_INVALID_JSON')), 502);
    await rejectsStatus(() => service.boundedResponse(new Response('"' + 'é'.repeat(60) + '"', {headers: {'Content-Length': '1'}}), 100), 502);
    let cancelled = false;
    const stream = new ReadableStream({start(controller) {controller.enqueue(new Uint8Array(101));}, cancel() {cancelled = true;}});
    await rejectsStatus(() => service.boundedResponse(new Response(stream), 100), 502);
    assert.equal(cancelled, true);
  });
  await test('delivery health uses fixed host, no redirects, secret header and bounded 12s timeout', async () => {
    const calls = [];
    await withTimeouts(async durations => {
      const bridge = createN8nDelivery(() => deliveryConfig(), async (url, init) => {
        calls.push({url, init});
        return Response.json({ready: true, session_status: 'WORKING', messages_sent: 0});
      });
      await bridge.ready();
      assert.deepEqual(durations, [12000]);
    });
    assert.equal(calls.length, 1);
    const {url, init} = calls[0];
    assert.equal(url, DELIVERY_URL);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.headers.Authorization, 'Bearer ' + TOKEN);
    assert.deepEqual(JSON.parse(init.body), {dry_run: true, session: 'cg'});
    assert.ok(!url.includes(TOKEN) && !init.body.includes(TOKEN));
  });
  await test('delivery rejects absent/unsafe configuration before transport', async () => {
    let calls = 0;
    const transport = async () => {calls++; return Response.json({});};
    for (const changes of [{url: undefined}, {token: undefined}, {session: undefined}, {token: 'short'}, {session: 'bad session'},
      {url: DELIVERY_URL + '?redirect=https://evil.invalid'}, {url: DELIVERY_URL + '/'},
      {url: DELIVERY_URL.replace('https:', 'http:')}, {url: DELIVERY_URL.replace(new URL(DELIVERY_URL).hostname, 'untrusted.example.invalid')},
      {url: DELIVERY_URL.replace('/webhook/', '/webhook-test/')}, {url: DELIVERY_URL.replace('https://', 'https://user:pass@')}]) {
      await rejectsStatus(() => createN8nDelivery(() => deliveryConfig(changes), transport).ready(), 503);
    }
    assert.equal(calls, 0);
  });
  await test('delivery timeout/redirect/provider errors are safe and never automatically retried', async () => {
    let calls = 0;
    await withTimeouts(async durations => {
      const bridge = createN8nDelivery(() => deliveryConfig(), async (_url, init) => {
        calls++;
        return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), {once: true}));
      });
      await rejectsStatus(() => bridge.deliver(payload()), 502);
      assert.deepEqual(durations, [12000]);
    }, true);
    assert.equal(calls, 1);
    for (const response of [new Response(null, {status: 302, headers: {location: 'https://private.invalid'}}),
      new Response('PRIVATE_UPSTREAM_DATA', {status: 500}), new Response('PRIVATE_BAD_JSON'), Response.json({padding: 'x'.repeat(4100)})]) {
      const bridge = createN8nDelivery(() => deliveryConfig(), async () => {calls++; return response;});
      await assert.rejects(bridge.deliver(payload()), error => error.status === 502 && !/PRIVATE_|private\.invalid/.test(error.message));
    }
    assert.equal(calls, 5);
    for (const body of [{ready: false, session_status: 'WORKING', messages_sent: 0},
      {ready: true, session_status: 'STOPPED', messages_sent: 0}, {ready: true, session_status: 'WORKING', messages_sent: 1}]) {
      await rejectsStatus(() => createN8nDelivery(() => deliveryConfig(), async () => Response.json(body)).ready(), 503);
    }
  });
  await test('delivery validates provider acknowledgement identity and exposes only provider id', async () => {
    const valid = payload({file: pdf()});
    const bridge = createN8nDelivery(() => deliveryConfig(), async (_url, init) => {
      const sent = JSON.parse(init.body);
      assert.equal(sent.file.mimetype, 'application/pdf');
      assert.equal(Buffer.from(sent.file.data, 'base64').subarray(0, 4).toString(), '%PDF');
      return Response.json({event_id: valid.event_id, provider_id: 'true_5591000000000@c.us_QA', ignored: 'PRIVATE_RESPONSE_FIELD'});
    });
    assert.deepEqual(await bridge.deliver(valid), {provider_id: 'true_5591000000000@c.us_QA'});
    for (const body of [{event_id: randomUUID(), provider_id: 'qa'}, {event_id: valid.event_id},
      {event_id: valid.event_id, provider_id: ''}, {event_id: valid.event_id, provider_id: 'x'.repeat(201)},
      {event_id: valid.event_id, provider_id: {id: 'qa'}}, {event_id: valid.event_id, provider_id: 'has space'},
      {event_id: valid.event_id, provider_id: 'https://private.invalid/ack'}]) {
      await rejectsStatus(() => createN8nDelivery(() => deliveryConfig(), async () => Response.json(body)).deliver(valid), 502);
    }
  });
  await test('delivery runtime rejects malformed identity, destination, text and unsafe PDF before transport', async () => {
    let calls = 0;
    const bridge = createN8nDelivery(() => deliveryConfig(), async (_url, init) => {
      calls++; return Response.json({event_id: JSON.parse(init.body).event_id, provider_id: 'qa'});
    });
    for (const value of [payload({event_id: 'not-a-uuid'}), payload({chatId: 'https://evil.invalid'}),
      payload({chatId: 'status@broadcast'}), payload({text: 'x'.repeat(4001)}), payload({text: {body: 'invalid'}}),
      payload({file: pdf({mimetype: 'text/html'})}), payload({file: pdf({filename: '../../private.pdf'})}),
      payload({file: null}), payload({file: false}),
      payload({file: pdf({filename: 'payload.txt'})}), payload({file: pdf({filename: 'x'.repeat(100) + '.pdf'})}),
      payload({file: pdf({data: Buffer.from('%PDF-1.7\n').toString('base64') + 'not valid base64!'})}),
      payload({file: pdf({data: Buffer.from('NOT A PDF').toString('base64')})}),
      payload({file: pdf({data: Buffer.from('%PDF-1.7\n').toString('base64') + 'A'.repeat(3000004)})})]) {
      await assert.rejects(bridge.deliver(value), error => error instanceof RequestError && [400, 413].includes(error.status));
    }
    assert.equal(calls, 0);
    await bridge.deliver(payload({chatId: '120363000000000001@g.us'}));
    assert.equal(calls, 1);
  });
  await test('Supabase RPC enforces fixed function/schema allowlists and header-only secret', async () => {
    const allowed = ['mobiliza_omie_claim', 'mobiliza_omie_complete', 'mobiliza_laundry_claim', 'mobiliza_laundry_settle', 'mobiliza_laundry_receipt', 'mobiliza_request_receipt'];
    const calls = [];
    await withTimeouts(async durations => {
      const rpc = createN8nSupabaseRpc(() => rpcConfig(), async (url, init) => {calls.push({url, init}); return Response.json({job: null});});
      for (const name of allowed) assert.deepEqual(await rpc(name, {p_owner_id: OWNER}), {job: null});
      for (const name of ['query', 'mobiliza_omie_claim?schema=private', 'private.mobiliza_omie_claim', 'mobiliza_laundry_drop', '../tables']) {
        await rejectsStatus(() => rpc(name, {}), 400);
      }
      assert.deepEqual(durations, allowed.map(() => 8000));
    });
    assert.equal(calls.length, allowed.length);
    for (const [index, {url, init}] of calls.entries()) {
      assert.equal(url, SUPABASE + '/rest/v1/rpc/' + allowed[index]);
      assert.equal(init.headers['Content-Profile'], 'public');
      assert.equal(init.headers.apikey, SUPABASE_KEY);
      assert.equal(init.redirect, 'manual');
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(init.body), {p_owner_id: OWNER});
      assert.ok(!url.includes(SUPABASE_KEY) && !init.body.includes(SUPABASE_KEY));
    }
  });
  await test('Supabase RPC fails closed for absent configuration and unsafe hosts', async () => {
    let calls = 0;
    for (const changes of [{origin: undefined}, {key: undefined}, {key: 'anon-key'}, {key: SUPABASE_KEY + '\n'},
      {origin: SUPABASE.replace('https:', 'http:')}, {origin: SUPABASE + '/rest/v1'}, {origin: SUPABASE + '?schema=app'},
      {origin: SUPABASE.replace('https://', 'https://user:pass@')}, {origin: 'https://127.0.0.1'},
      {origin: SUPABASE.replace('.supabase.co', '.supabase.co.evil.invalid')}]) {
      await rejectsStatus(() => createN8nSupabaseRpc(() => rpcConfig(changes), async () => {calls++; return Response.json({});})('mobiliza_omie_claim', {}), 503);
    }
    assert.equal(calls, 0);
    assert.deepEqual(await createN8nSupabaseRpc(() => rpcConfig({origin: SUPABASE + '/'}), async () => Response.json({job: null}))('mobiliza_omie_claim', {}), {job: null});
  });
  await test('Supabase RPC timeout/error/redirect handling is bounded, safe and does not retry', async () => {
    let calls = 0;
    await withTimeouts(async durations => {
      const rpc = createN8nSupabaseRpc(() => rpcConfig(), async (_url, init) => {
        calls++; return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), {once: true}));
      });
      await rejectsStatus(() => rpc('mobiliza_omie_claim', {}), 503);
      assert.deepEqual(durations, [8000]);
    }, true);
    assert.equal(calls, 1);
    for (const [status, expected] of [[302, 503], [401, 503], [409, 409], [500, 503]]) {
      const rpc = createN8nSupabaseRpc(() => rpcConfig(), async () => {calls++; return new Response('PRIVATE_DB_RECORD', {status});});
      await assert.rejects(rpc('mobiliza_omie_claim', {}), error => error.status === expected && !error.message.includes('PRIVATE_DB_RECORD'));
    }
    assert.equal(calls, 5);
    await rejectsStatus(() => createN8nSupabaseRpc(() => rpcConfig(), async () => new Response('PRIVATE_INVALID_JSON'))('mobiliza_omie_claim', {}), 502);
    await rejectsStatus(() => createN8nSupabaseRpc(() => rpcConfig(), async () => Response.json({data: 'x'.repeat(2 * 1024 * 1024)}))('mobiliza_omie_claim', {}), 502);
  });
  await test('health hashes dedupe by owner/workflow/execution/type without storing raw errors', async () => {
    const event = metadata();
    assert.deepEqual(await health(event), {stored: true, duplicate: false});
    assert.deepEqual(await health({...event, occurred_at: '2026-12-03T19:58:00.000Z'}), {stored: false, duplicate: true});
    const stored = sqlite.prepare('SELECT * FROM n8n_health_events WHERE owner_id=? AND execution_id=?').get(OWNER, event.execution_id);
    assert.equal(stored.id, createHash('sha256').update(JSON.stringify([OWNER, event.workflow_id, event.execution_id, event.event_type])).digest('hex'));
    assert.deepEqual(Object.keys(stored).sort(), ['id', 'owner_id', 'workflow_id', 'execution_id', 'event_type', 'occurred_at', 'received_at'].sort());
    assert.equal(stored.occurred_at, event.occurred_at);
    assert.deepEqual(await health({...event, event_type: 'trigger_failed'}), {stored: true, duplicate: false});
    assert.deepEqual(await health({...event, workflow_id: HEALTH_WORKFLOWS[1]}), {stored: true, duplicate: false});
    assert.deepEqual(await otherHealth(event), {stored: true, duplicate: false});
    const ids = sqlite.prepare('SELECT id FROM n8n_health_events WHERE workflow_id=? AND execution_id=? AND event_type=?').all(event.workflow_id, event.execution_id, event.event_type);
    assert.equal(new Set(ids.map(v => v.id)).size, 2);
  });
  await test('health null execution id uses canonical event timestamp and is not a global null bucket', async () => {
    const event = metadata({execution_id: null, occurred_at: '2026-12-03T19:57:00Z'});
    assert.deepEqual(await health(event), {stored: true, duplicate: false});
    assert.deepEqual(await health({...event, occurred_at: '2026-12-03T16:57:00-03:00'}), {stored: false, duplicate: true});
    assert.deepEqual(await health({...event, occurred_at: '2026-12-03T19:57:01Z'}), {stored: true, duplicate: false});
    const id = createHash('sha256').update(JSON.stringify([OWNER, event.workflow_id, '2026-12-03T19:57:00.000Z', event.event_type])).digest('hex');
    assert.equal(sqlite.prepare('SELECT execution_id FROM n8n_health_events WHERE id=?').get(id).execution_id, null);
  });
  await test('health admits only known workflow/type/scalar schemas and rejects PII fields without writes', async () => {
    const before = count();
    for (const value of [null, [], metadata({workflow_id: 'unregistered'}), metadata({event_type: 'message_body'}),
      metadata({event_type: ['workflow_failed']}), metadata({event_type: {toString: 'workflow_failed'}}),
      metadata({execution_id: undefined}), metadata({execution_id: 42}), metadata({execution_id: '1'.repeat(31)}),
      metadata({execution_id: 'sender@c.us'}), metadata({occurred_at: 'invalid'}),
      metadata({occurred_at: new Date(NOW.getTime() + 300001).toISOString()}),
      metadata({occurred_at: new Date(NOW.getTime() - 90 * 86400000 - 1).toISOString()})]) await rejectsStatus(() => health(value), 400);
    for (const field of ['body', 'phone', 'sender', 'email', 'error', 'stack', 'node', 'credentials', 'metadata', 'owner_id']) {
      await rejectsStatus(() => health({...metadata(), [field]: 'SYNTHETIC_PRIVATE_DATA'}), 400);
    }
    assert.equal(count(), before);
    assert.equal(HEALTH_WORKFLOWS.length, 8);
    for (const [index, workflow_id] of HEALTH_WORKFLOWS.entries()) {
      assert.equal((await health(metadata({workflow_id, execution_id: String(800000 + index)}))).stored, true);
    }
  });
  await test('health retention removes at most 100 expired rows for its owner and preserves other owners', async () => {
    const expired = new Date(NOW.getTime() - 91 * 86400000).toISOString();
    const insert = sqlite.prepare('INSERT INTO n8n_health_events(id,owner_id,workflow_id,execution_id,event_type,occurred_at,received_at) VALUES(?,?,?,?,?,?,?)');
    for (let index = 0; index < 105; index++) insert.run(createHash('sha256').update('old-owner-' + index).digest('hex'), OWNER, HEALTH_WORKFLOWS[0], String(900000 + index), 'workflow_failed', expired, expired);
    insert.run(createHash('sha256').update('old-other').digest('hex'), OTHER, HEALTH_WORKFLOWS[0], '999999', 'workflow_failed', expired, expired);
    await health(metadata({execution_id: 'retention-invalid'})).then(() => assert.fail('invalid execution accepted'), error => assert.equal(error.status, 400));
    assert.equal(count('owner_id=? AND received_at=?', OWNER, expired), 105);
    await health(metadata({execution_id: '1000001'}));
    assert.equal(count('owner_id=? AND received_at=?', OWNER, expired), 5);
    assert.equal(count('owner_id=? AND received_at=?', OTHER, expired), 1);
    await health(metadata({execution_id: '1000002'}));
    assert.equal(count('owner_id=? AND received_at=?', OWNER, expired), 0);
    assert.equal(count('owner_id=? AND received_at=?', OTHER, expired), 1);
    assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  });
  sqlite.close();
  if (outcomes.some(ok => !ok)) process.exitCode = 1;
})().catch(error => {sqlite.close(); console.error(error); process.exitCode = 1;});
