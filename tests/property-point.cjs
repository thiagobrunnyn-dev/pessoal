// Real property card, map message handshake and HTTP handlers, isolated SQLite.
// No user sessions, external URLs, map SDK, GPS or device are used.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const path = require('node:path'), fs = require('node:fs'), ts = require('typescript');
const {database} = require('./n8n-service-harness.cjs');
const {harness, words} = require('./request-hooks-harness.cjs');
const {sqlite, d1} = database();
const root = path.resolve(__dirname, '..');
const owner = 'map-test', propertyId = randomUUID(), other = randomUUID(), outside = randomUUID();
const op = {ownerId: owner, actor: {userId: owner, fullName: 'Gestão de teste'}};
const cache = {};
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file];
  const exports = cache[file] = {};
  const js = ts.transpileModule(fs.readFileSync(file,'utf8'), {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  }}).outputText;
  const req = id => id === 'cloudflare:workers' ? {env: {DB: d1}} :
    id.startsWith('.') ? load(path.resolve(path.dirname(file), id) + '.ts') : require(id);
  new Function('require', 'exports', js)(req, exports);
  return exports;
}
cache[path.resolve(root,'lib/app-access.ts')] = {
  getOperator: async () => op, recheckOperator: async () => {}, operatorGuard: () => ({sql: '1', args: []}),
};
const route = load('app/api/property-location/route.ts');
const {MAPS_SITE_ORIGINS} = load('lib/google-maps-origins.ts');
const origin = MAPS_SITE_ORIGINS[0];
const card = () => harness('app/components/service-location.tsx', {propertyId}, 'PropertyLocation');
const external = view => view.find(el => el.type === 'a' && el.props.target === '_blank')[0];
const editor = view => view.find(el => el.props.propertyId && el.props.onSave)[0].props;
async function serve(view, n, status=200, drop=false) {
  const {url, init, resolve, reject} = view.requests[n];
  const req = new Request(origin + url, init);
  req.headers.set('Origin', origin);
  const response = await route[req.method](req);
  assert.equal(response.status, status, await response.clone().text());
  if (drop) reject(new TypeError('connection closed'));
  else resolve(response);
  await view.settle();
}
async function main() {
  for (const id of [propertyId, other, outside]) sqlite.prepare('INSERT INTO properties (id, owner_id, name, address, created_at, state_code) VALUES (?,?,?,?,?,?)')
    .run(id, id===outside?'another':owner, 'Local', 'Rua A & B, 123', new Date().toISOString(), 'PA');
  const view = card();
  await serve(view, 0);
  assert.match(view.words, /Sem localização cadastrada/);
  assert.match(words(external(view)), /Pesquisar endereço/);
  assert.equal(new URL(external(view).props.href).searchParams.get('query'), 'Rua A & B, 123');
  assert.equal(view.requests.length, 1);
  view.button('Escolher ponto no mapa').props.onClick();
  view.flush();
  const frame = harness('app/components/property-map.tsx', editor(view), 'default');
  frame.button('Abrir editor Google Maps').props.onClick();
  frame.flush();
  assert.match(frame.words, /domínios oficiais/);
  assert.equal(frame.find(node => node.type==='iframe').length, 0);
  frame.location.origin = origin;
  frame.button('Abrir editor Google Maps').props.onClick();
  frame.flush();
  let init;
  const source = {postMessage(message, destination) {assert.equal(destination, origin); init = message;}};
  frame.find(node => node.type==='iframe')[0].props.ref.current.contentWindow = source;
  const send = data => frame.dispatch('message', {origin, source, data:{property_id:propertyId,...data}});
  send({type:'mbl-map-frame-ready',frame_id:randomUUID()});
  assert.equal(init.initial, null);
  const token = init.token;
  send({type:'mbl-map-ready',token});
  const point = {latitude:-6.125,longitude:-49.375,accuracy_m:8};
  send({type:'mbl-map-point',token,point,property_id:other});
  assert.equal(frame.button('Salvar este ponto').props.disabled, true);
  send({type:'mbl-map-point',token,point});
  assert.equal(frame.button('Salvar este ponto').props.disabled, false);
  assert.equal(view.requests.length, 1, 'selection alone must not write');
  const sendSave = frame.button('Salvar este ponto').props.onClick;
  const first = sendSave();
  await sendSave();
  assert.equal(view.requests.length, 2, 'fast double tap ignored');
  await serve(view, 1, 200, true);
  assert.equal(await first, false);
  assert.match(editor(view).error, /conexão/);
  const retry = sendSave();
  assert.equal(view.requests[2].init.body, view.requests[1].init.body);
  await serve(view, 2);
  await serve(view, 3);
  assert.equal(await retry, true);
  assert.match(view.words, /Ponto salvo e conferido/);
  frame.unmount(); view.unmount();
  const reopened = card();
  await serve(reopened, 0);
  assert.match(reopened.words, /Localização cadastrada/);
  assert.match(words(external(reopened)), /Abrir no Google Maps/);
  assert.equal(new URL(external(reopened).props.href).searchParams.get('query'), '-6.125,-49.375');
  reopened.button('Ajustar localização').props.onClick();
  reopened.flush();
  assert.deepEqual(editor(reopened).initial, point);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM correction_events WHERE entity_type='property_point'").get().n, 1);
  const previous = JSON.parse(view.requests[1].init.body);
  const post = values => route.POST(new Request(origin+'/api/property-location',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({...previous,request_id:randomUUID(),...values})}));
  assert.equal((await post({latitude:0})).status, 409);
  assert.equal((await post({property_id:outside})).status, 404);
  assert.equal((await post({latitude:91,expected_revision:previous.expected_revision+1})).status, 400);
  assert.equal((await post({latitude:0,longitude:0,expected_revision:previous.expected_revision+1})).status, 200);
  const stale = editor(reopened).onSave(point);
  reopened.setProps({propertyId:other});
  await serve(reopened, 2);
  await serve(reopened, 1, 409);
  assert.equal(await stale, false);
  assert.match(reopened.words, /Sem localização cadastrada/);
  assert.doesNotMatch(reopened.words, /Outra sessão/);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM property_geolocations').get().n, 1);
  reopened.unmount();
  console.log('PASS property point: external address search, origin guard, map selection, explicit save, double tap, lost response, retry, reopen, property scoping and conflict');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>sqlite.close());
