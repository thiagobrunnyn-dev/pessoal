/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const root = path.resolve(__dirname, '..'), cache = {};
function load(file) {
  file = path.resolve(root, file);
  if (cache[file]) return cache[file].exports;
  const mod = {exports: {}}; cache[file] = mod;
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  new Function('require', 'module', 'exports', js)(id => id.startsWith('.') ? load(path.resolve(path.dirname(file), id) + '.ts') : require(id), mod, mod.exports);
  return mod.exports;
}
const {MAPS_SITE_ORIGINS, isMapsSiteOrigin, isMapsSameOriginRequest} = load('lib/google-maps-origins.ts');
const {createMapsApi} = load('lib/google-maps-policy.ts');
const [production, platform] = MAPS_SITE_ORIGINS;
const req = (destination, origin, fetchSite = 'same-origin', body = {}) => new Request(destination + '/api/maps/bootstrap', {
  method: 'POST', headers: {...(origin === null ? {} : {origin}), 'sec-fetch-site': fetchSite, 'content-type': 'application/json'}, body: JSON.stringify(body),
});
async function main() {
  for (const origin of MAPS_SITE_ORIGINS) {
    assert.equal(isMapsSiteOrigin(origin), true);
    assert.equal(isMapsSameOriginRequest(req(origin, origin)), true);
  }
  for (const origin of [null, '*', 'null', 'http://mobilizafacilities.com.br', production + '.evil.example', 'https://www.mobilizafacilities.com.br', 'https://unrelated.chatgpt.site', production + '/']) {
    assert.equal(isMapsSiteOrigin(origin), false);
    assert.equal(isMapsSameOriginRequest(req(production, origin)), false);
  }
  assert.equal(isMapsSameOriginRequest(req(production, platform)), false);
  assert.equal(isMapsSameOriginRequest(req(platform, production)), false);
  assert.equal(isMapsSameOriginRequest(req(production, production, 'cross-site')), false);
  assert.equal(isMapsSameOriginRequest(req(production, production, 'same-site')), false);
  let reads = 0, writes = 0;
  const op = {actor: {userId: 'owner'}, ownerId: 'owner'};
  const config = {version: 1, browser_key: 'test-only', enabled: true, revision: 1};
  const api = createMapsApi({
    getAdministrator: async () => op, getOperator: async () => op, recheckOperator: async () => {},
    propertyAllowed: async (_, id) => id === 'allowed', readJson: request => request.json(),
    store: {read: async () => {reads++; return {config, etag: '1'};}, write: async () => {writes++; return true;}},
  });
  const consent = {action: 'load_google_map', property_id: 'allowed', data_sharing_confirmed: true};
  for (const origin of MAPS_SITE_ORIGINS) {
    assert.equal((await api.bootstrapPost(req(origin, origin, 'same-origin', consent))).status, 200);
    assert.equal((await api.bootstrapPost(req(origin, origin, 'same-origin', {...consent, data_sharing_confirmed: false}))).status, 400);
    assert.equal((await api.bootstrapPost(req(origin, origin, 'same-origin', {...consent, property_id: 'other'}))).status, 404);
  }
  const previousReads = reads;
  for (const [destination, origin] of [[production, platform], [platform, production], [production, null], ['https://evil.example', 'https://evil.example']]) {
    assert.equal((await api.bootstrapPost(req(destination, origin, 'same-origin', consent))).status, 403);
    assert.equal((await api.settingsPost(req(destination, origin))).status, 403);
  }
  assert.equal(reads, previousReads); assert.equal(writes, 0);
  for (const file of ['app/components/property-map.tsx', 'app/mapa/editor/map-frame.tsx']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(source.includes('isMapsSiteOrigin(siteOrigin)'));
    assert.ok(source.includes('event.origin !== siteOrigin'));
    assert.ok(source.includes('event.source !=='));
    assert.ok(source.includes('data.property_id !== propertyId'));
    assert.ok(source.includes('data.token !== token'));
    assert.ok(source.includes('frame_id'));
    assert.equal(source.includes("}, '*')"), false);
  }
  const frame = fs.readFileSync(path.join(root, 'app/mapa/editor/map-frame.tsx'), 'utf8');
  assert.ok(frame.includes('window.parent === window'));
  assert.ok(frame.includes('onClick={() => load.current?.()}'));
  assert.ok(frame.includes('data.frame_id === frameId'));
  console.log('Google Maps: exact official origins, same-origin isolation, consent, scoped property and message guards passed.');
}
main().catch(error => {console.error(error); process.exitCode = 1;});
