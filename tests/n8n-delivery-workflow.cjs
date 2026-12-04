// Pure workflow topology/code-node tests. HTTP nodes are interpreted by mocks;
// this file never connects to n8n, WAHA or a real WhatsApp account.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const ROOT = path.resolve(__dirname, '..');
const ACCOUNT = '5591000000000@c.us';
const GROUP = '120363000000000001@g.us';
const EVENT = '00000000-0000-4000-8000-000000000001';
const CONFIG = {
  credentialId: 'qa-bridge-credential', credentialName: 'Ponte QA',
  wahaCredentialId: 'qa-waha-credential', wahaCredentialName: 'WAHA QA',
  session: 'cg', expectedAccount: ACCOUNT, wahaOrigin: 'https://waha.example.invalid',
};
const pdf = changes => ({mimetype: 'application/pdf', filename: 'Mobiliza-QA.pdf', data: Buffer.from('%PDF-1.7\n% Offline QA fixture\n').toString('base64'), ...changes});
const payload = changes => ({session: 'cg', event_id: EVENT, chatId: ACCOUNT, text: 'Mensagem QA sintética', ...changes});
const connected = changes => ({status: 'WORKING', name: 'cg', me: {id: ACCOUNT}, ...changes});
const outcomes = [];
async function test(name, fn) {
  try {await fn(); outcomes.push(true); console.log('PASS', name);}
  catch (error) {outcomes.push(false); console.error('FAIL', name, error.stack);}
}
function code(source, input, prior = {}) {
  const select = name => ({first: () => ({json: prior[name]})});
  return new Function('$json', '$', source)(input, select);
}
function expression(source, input) {
  assert.ok(source.startsWith('={{') && source.endsWith('}}'));
  return new Function('$json', 'return (' + source.slice(3, -2).trim() + ');')(input);
}
function walk(workflow, start) {
  const seen = new Set(), pending = [start];
  while (pending.length) {
    const current = pending.pop();
    if (seen.has(current)) continue;
    seen.add(current);
    for (const branch of workflow.connections[current]?.main || []) for (const edge of branch) pending.push(edge.node);
  }
  return seen;
}
// Execute only the pure node definitions; every HTTP result is supplied locally.
function simulate(workflow, body, session = connected(), provider = {id: 'qa-provider-id'}, calls = []) {
  const nodes = new Map(workflow.nodes.map(node => [node.name, node]));
  const prior = {};
  let name = 'Receber entrega', input = {body};
  for (let step = 0; step < 30; step++) {
    const node = nodes.get(name);
    assert.ok(node, 'Unknown workflow node: ' + name);
    let branch = 0;
    if (node.type.endsWith('.code')) {
      const items = code(node.parameters.jsCode, input, prior);
      assert.equal(items.length, 1);
      input = items[0].json;
    } else if (node.type.endsWith('.httpRequest')) {
      calls.push({node: name, url: node.parameters.url, method: node.parameters.method || 'GET',
        body: node.parameters.jsonBody ? expression(node.parameters.jsonBody, input) : undefined});
      input = name === 'Consultar sessão' ? session : provider;
    } else if (node.type.endsWith('.if')) {
      branch = expression(node.parameters.conditions.conditions[0].leftValue, input) ? 0 : 1;
    } else if (node.type.endsWith('.respondToWebhook')) {
      return {body: expression(node.parameters.responseBody, input), calls};
    } else assert.ok(node.type.endsWith('.webhook'));
    prior[name] = input;
    const next = workflow.connections[name]?.main?.[branch];
    assert.equal(next?.length, 1, 'Expected exactly one next node at ' + name);
    name = next[0].node;
  }
  throw Error('Workflow did not terminate');
}
(async () => {
  const {buildDeliveryWorkflow, deliveryValidationCode} = await import(pathToFileURL(path.join(ROOT, 'n8n-mobiliza/api-delivery.mjs')).href);
  const workflow = buildDeliveryWorkflow(CONFIG);
  const byName = name => workflow.nodes.find(node => node.name === name);
  const validate = body => code(deliveryValidationCode, {body})[0].json;
  await test('builder injects credential references only and rejects unsafe configuration', () => {
    const built = buildDeliveryWorkflow({...CONFIG, token: 'SYNTHETIC_TOKEN_MUST_NOT_EXPORT', apiKey: 'SYNTHETIC_API_KEY_MUST_NOT_EXPORT'});
    const serialized = JSON.stringify(built);
    assert.doesNotMatch(serialized, /SYNTHETIC_TOKEN_MUST_NOT_EXPORT|SYNTHETIC_API_KEY_MUST_NOT_EXPORT|Bearer /);
    assert.deepEqual(built.nodes.find(node => node.type.endsWith('.webhook')).credentials,
      {httpHeaderAuth: {id: CONFIG.credentialId, name: CONFIG.credentialName}});
    for (const node of built.nodes.filter(node => node.type.endsWith('.httpRequest'))) {
      assert.deepEqual(node.credentials, {httpHeaderAuth: {id: CONFIG.wahaCredentialId, name: CONFIG.wahaCredentialName}});
      assert.equal(node.parameters.authentication, 'genericCredentialType');
      assert.equal(node.parameters.genericAuthType, 'httpHeaderAuth');
    }
    for (const change of [{credentialId: ''}, {wahaCredentialId: ''}, {session: 'bad session'}, {session: 'x'.repeat(81)},
      {expectedAccount: 'someone@lid'}, {expectedAccount: 'https://private.invalid'},
      {wahaOrigin: CONFIG.wahaOrigin + '/'}, {wahaOrigin: CONFIG.wahaOrigin + '.evil.invalid'},
      {wahaOrigin: CONFIG.wahaOrigin.replace('https:', 'http:')}]) assert.throws(() => buildDeliveryWorkflow({...CONFIG, ...change}));
  });
  await test('HTTP nodes disable redirects and automatic retries and bind the fixed WAHA origin', () => {
    for (const node of workflow.nodes.filter(node => node.type.endsWith('.httpRequest'))) {
      assert.equal(new URL(node.parameters.url).origin, CONFIG.wahaOrigin);
      assert.equal(node.parameters.options.redirect.redirect.followRedirects, false);
      assert.equal(node.parameters.options.timeout, 10000);
      assert.notEqual(node.retryOnFail, true);
      assert.ok(!node.maxTries || node.maxTries <= 1);
      assert.ok(!node.onError || node.onError === 'stopWorkflow');
      assert.notEqual(node.continueOnFail, true);
    }
    assert.equal(byName('Consultar sessão').parameters.url, CONFIG.wahaOrigin + '/api/sessions/cg');
    assert.equal(byName('Entregar PDF').parameters.url, CONFIG.wahaOrigin + '/api/sendFile');
    assert.equal(byName('Entregar texto').parameters.url, CONFIG.wahaOrigin + '/api/sendText');
    assert.equal(byName('Receber entrega').parameters.authentication, 'headerAuth');
    assert.equal(byName('Receber entrega').parameters.path, 'mobiliza-api-delivery');
    assert.equal(byName('Receber entrega').parameters.responseMode, 'responseNode');
    assert.equal(workflow.settings.saveDataSuccessExecution, 'none');
    assert.equal(workflow.settings.saveDataErrorExecution, 'none');
    assert.equal(workflow.settings.saveExecutionProgress, false);
    assert.equal(workflow.settings.saveManualExecutions, false);
    assert.equal(workflow.settings.availableInMCP, false);
  });
  await test('topology has unique nodes, no loops and a health branch with no send node', () => {
    assert.equal(new Set(workflow.nodes.map(node => node.name)).size, workflow.nodes.length);
    assert.equal(new Set(workflow.nodes.map(node => node.id)).size, workflow.nodes.length);
    const visit = (name, ancestors = new Set()) => {
      assert.ok(!ancestors.has(name), 'Cycle detected');
      const nextAncestors = new Set([...ancestors, name]);
      for (const branch of workflow.connections[name]?.main || []) for (const edge of branch) {
        assert.ok(byName(edge.node));
        visit(edge.node, nextAncestors);
      }
    };
    visit('Receber entrega');
    assert.equal(walk(workflow, 'Receber entrega').size, workflow.nodes.length);
    const healthStart = workflow.connections['Somente consulta'].main[0][0].node;
    const healthNodes = walk(workflow, healthStart);
    assert.equal(healthStart, 'Responder saúde');
    assert.ok(!healthNodes.has('Entregar texto') && !healthNodes.has('Entregar PDF'));
    assert.equal(workflow.connections['Tem PDF'].main[0][0].node, 'Entregar PDF');
    assert.equal(workflow.connections['Tem PDF'].main[1][0].node, 'Entregar texto');
    for (const name of ['Somente consulta', 'Tem PDF']) {
      const conditions = byName(name).parameters.conditions;
      assert.equal(conditions.options.typeValidation, 'strict');
      assert.equal(conditions.conditions[0].operator.type, 'boolean');
      assert.equal(conditions.conditions[0].operator.operation, 'true');
    }
  });
  await test('validator rejects unexpected fields and returns a fresh retained-fields object', () => {
    const input = payload({file: pdf({private_extra: 'PRIVATE_FILE_METADATA'}), kind: 'rol'});
    const before = JSON.stringify(input);
    const normalized = validate(input);
    assert.equal(JSON.stringify(input), before);
    assert.notEqual(normalized, input);
    assert.deepEqual(Object.keys(normalized).sort(), ['session', 'event_id', 'chatId', 'text', 'file'].sort());
    assert.deepEqual(Object.keys(normalized.file).sort(), ['mimetype', 'filename', 'data'].sort());
    assert.doesNotMatch(JSON.stringify(normalized), /PRIVATE_FILE_METADATA/);
    for (const field of ['authorization', 'token', 'url', 'owner_id', 'callback', 'payload']) assert.throws(() => validate({...payload(), [field]: 'SYNTHETIC_PRIVATE_DATA'}));
    assert.throws(() => validate({dry_run: true, session: 'cg', text: 'not a health request'}));
    assert.deepEqual(validate({dry_run: true, session: 'cg'}), {dry_run: true, session: 'cg'});
  });
  await test('validator enforces identity, destination, kind, text and PDF bounds before send', () => {
    for (const body of [null, [], payload({event_id: 'invalid'}), payload({chatId: 'status@broadcast'}),
      payload({chatId: 'https://private.invalid'}), payload({text: ''}), payload({text: 'x'.repeat(4001)}),
      payload({kind: 'arbitrary'}), payload({file: false}), payload({file: null}),
      payload({file: pdf({mimetype: 'text/html'})}), payload({file: pdf({filename: '../private.pdf'})}),
      payload({file: pdf({filename: 'payload.txt'})}), payload({file: pdf({filename: 'x'.repeat(100) + '.pdf'})}),
      payload({file: pdf({data: Buffer.from('%PDF-1.7\n').toString('base64') + '!invalid!'})}),
      payload({file: pdf({data: Buffer.from('not a pdf').toString('base64')})}),
      payload({file: pdf({data: Buffer.from('%PDF-1.7\n').toString('base64') + 'A'.repeat(3000004)})})]) {
      assert.throws(() => validate(body));
    }
    assert.equal(validate(payload({chatId: GROUP})).chatId, GROUP);
    assert.equal(validate(payload({text: 'x'.repeat(4000)})).text.length, 4000);
  });
  await test('health requires configured cg account and never calls a send node', () => {
    for (const session of [connected(), connected({status: 'STOPPED'}), connected({name: 'other'}), connected({me: {id: '5591000000001@c.us'}})]) {
      const result = simulate(workflow, {dry_run: true, session: 'cg'}, session);
      assert.equal(result.calls.length, 1);
      assert.equal(result.calls[0].node, 'Consultar sessão');
      assert.equal(result.calls[0].method, 'GET');
      assert.equal(result.body.messages_sent, 0);
      assert.equal(result.body.ready, session.status === 'WORKING' && session.name === 'cg' && session.me.id === ACCOUNT);
    }
    const calls = [];
    assert.throws(() => simulate(workflow, {dry_run: true, session: 'other'}, connected(), undefined, calls));
    assert.ok(calls.every(call => call.method === 'GET'));
  });
  await test('disconnected/wrong account/session fails before text or PDF delivery', () => {
    for (const [body, session] of [[payload(), connected({status: 'STOPPED'})],
      [payload(), connected({name: 'other'})], [payload(), connected({me: {id: '5591000000001@c.us'}})],
      [payload({session: 'other', file: pdf()}), connected()]]) {
      const calls = [];
      assert.throws(() => simulate(workflow, body, session, undefined, calls));
      assert.equal(calls.filter(call => call.method === 'POST').length, 0);
    }
  });
  await test('valid text and PDF each call exactly one send and acknowledge original event/provider id', () => {
    const text = simulate(workflow, payload(), connected(), {id: 'qa-text-provider'});
    assert.deepEqual(text.body, {event_id: EVENT, provider_id: 'qa-text-provider'});
    assert.deepEqual(text.calls.map(call => call.node), ['Consultar sessão', 'Entregar texto']);
    assert.deepEqual(text.calls[1].body, {session: 'cg', chatId: ACCOUNT, text: 'Mensagem QA sintética'});
    const body = payload({chatId: GROUP, file: pdf(), kind: 'pickup'});
    const file = simulate(workflow, body, connected(), {id: {_serialized: 'qa-file-provider'}});
    assert.deepEqual(file.body, {event_id: EVENT, provider_id: 'qa-file-provider'});
    assert.deepEqual(file.calls.map(call => call.node), ['Consultar sessão', 'Entregar PDF']);
    assert.deepEqual(file.calls[1].body, {session: 'cg', chatId: GROUP, caption: body.text, file: body.file});
  });
  await test('missing/unsafe provider ids fail after the single send without any retry loop', () => {
    for (const provider of [{}, {id: ''}, {id: 'x'.repeat(201)}, {id: 'has space'}, {id: 42},
      {id: 'https://private.invalid'}, {id: {_serialized: 'has space'}}]) {
      const calls = [];
      assert.throws(() => simulate(workflow, payload(), connected(), provider, calls));
      assert.equal(calls.filter(call => call.method === 'POST').length, 1);
    }
  });
  if (outcomes.some(ok => !ok)) process.exitCode = 1;
})().catch(error => {console.error(error); process.exitCode = 1;});
