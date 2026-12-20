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
async function checkBrowserErrors() {
  const js = ts.transpileModule(fs.readFileSync(path.join(root,'lib/google-maps-browser.ts'),'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  {
    const api = {}, logs = [], listeners = new Map();
    const error = (...args) => logs.push(['error', ...args]);
    const warn = (...args) => logs.push(['warn', ...args]);
    const capture = {error,warn};
    const win = {parent:{},console:capture,addEventListener:(k,v)=>listeners.set(k,v),
      removeEventListener:(k,v)=>{if(listeners.get(k)===v)listeners.delete(k);}};
    new Function('exports','window','console',js)(api,win,capture);
    const stop = api.observeMapsErrors();
    const sentinel='SYNTHETIC_PRIVATE_TEXT';
    // A console call does not dispatch an ErrorEvent.
    capture.error('Google Maps JavaScript API error: RefererNotAllowedMapError\n'+sentinel,{detail:sentinel});
    assert.ok(!JSON.stringify(logs).includes(sentinel), 'a saída de console não foi sanitizada');
    assert.deepEqual(logs.pop(),['error','[Mobíliza Maps]','console.error','RefererNotAllowedMapError']);
    capture.warn('Google Maps JavaScript API warning: %s', 'NoApiKeys', sentinel);
    assert.deepEqual(logs.pop(),['warn','[Mobíliza Maps]','console.warn','NoApiKeys']);
    capture.error('Google Maps JavaScript API error: '+sentinel);
    assert.deepEqual(logs.pop(),['error','[Mobíliza Maps]','console.error','unknown_sdk_error']);
    listeners.get('error')({message:'Google Maps JavaScript API error: InvalidKeyMapError '+sentinel});
    assert.deepEqual(logs.pop(),['warn','[Mobíliza Maps]','window.error','InvalidKeyMapError']);
    listeners.get('error')({message:'Other message '+sentinel});
    assert.equal(logs.length,0);
    capture.error('Outro módulo');
    assert.deepEqual(logs.pop(),['error','Outro módulo']);
    stop();
    assert.equal(capture.warn,warn);
    assert.equal(capture.error,error);
    assert.equal(listeners.size,0);
    win.parent = win;
    api.observeMapsErrors()();
    assert.equal(capture.error,error);
    console.log('PASS Maps SIMULATION: console.error without event, warning, window.error, redaction and cleanup');
  }
  for (const mode of ['network','timeout','auth','lateAuth','invalid']) {
    const api = {}, auth = [];
    let script, timer;
    const win = {location:{origin:production}, setTimeout(fn) {timer = fn; return 1;}, clearTimeout() {}};
    const doc = {createElement: () => ({remove() {}}), querySelector: () => null, head:{appendChild(s) {script = s;}}};
    const codes=[];
    new Function('exports','window','document','console',js)(api,win,doc,{warn:(...args)=>codes.push(args)});
    const unsubscribe = api.listenForMapsAuthFailure(message => auth.push(message));
    const loading = api.loadGoogleMaps('no-real-key');
    assert.equal(script.referrerPolicy,'origin');
    if (mode === 'lateAuth') {
      win.google = {maps:{Map:class {}, OverlayView:class {}}};
      win.__mblGoogleReady();
      await loading;
    }
    if (mode === 'network') script.onerror();
    if (mode === 'timeout') timer();
    if (mode === 'invalid') win.__mblGoogleReady();
    const refused = mode === 'auth' || mode === 'lateAuth';
    if (refused) win.gm_authFailure();
    if (mode !== 'lateAuth') {
      await assert.rejects(loading, error => {
        assert.match(error.message,/OpenStreetMap/);
        assert.doesNotMatch(error.message,/no-real-key/);
        assert.equal(error.message.includes('Google Cloud'),refused);
        return true;
      });
    }
    timer();
    assert.deepEqual(codes,[['[Mobíliza Maps]',refused?'gm_authFailure':
      {network:'script_error',timeout:'timeout',invalid:'incomplete_sdk'}[mode]]]);
    assert.equal(auth.length,refused ? 1 : 0);
    if (refused) {
      assert.ok(auth[0].includes(production));
      assert.doesNotMatch(auth[0],/no-real-key/);
      await assert.rejects(api.loadGoogleMaps('no-real-key'), /Google Cloud/);
    } else {
      const retry=api.loadGoogleMaps('no-real-key');
      assert.notEqual(retry,loading);
      win.google = {maps:{Map:class {}, OverlayView:class {}}};
      win.__mblGoogleReady();
      assert.equal(await retry,win.google.maps);
    }
    unsubscribe();
  }
  console.log('PASS Google Maps: network, timeout, incomplete SDK and early/late authorization refusal');
}
const req = (destination, origin, fetchSite = 'same-origin', body = {}) => new Request(destination + '/api/maps/bootstrap', {
  method: 'POST', headers: {...(origin === null ? {} : {origin}), 'sec-fetch-site': fetchSite, 'content-type': 'application/json'}, body: JSON.stringify(body),
});
async function main() {
  await checkBrowserErrors();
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
  config.enabled = false;
  const status = await api.settingsGet();
  assert.deepEqual(await status.json(), {configured:true, enabled:false, revision:1});
  assert.match(status.headers.get('Cache-Control'), /no-store/);
  const disabled = await api.bootstrapPost(req(production, production, 'same-origin', consent));
  assert.equal(disabled.status, 409);
  assert.match((await disabled.json()).error, /OpenStreetMap/);
  config.enabled = true;
  assert.deepEqual(await (await api.settingsGet()).json(), {configured:true, enabled:true, revision:1});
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
