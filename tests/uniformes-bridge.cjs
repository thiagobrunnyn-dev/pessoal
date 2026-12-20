/* eslint-disable @typescript-eslint/no-require-imports -- Uses the existing CommonJS test runtime for TypeScript sources. */
const assert = require('node:assert/strict');
const {createHash, createHmac} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const ts = require('typescript');

const env = {
  MOBILIZA_UNIFORMES_BRIDGE_KEY: 'a'.repeat(64),
  MOBILIZA_UNIFORMES_SITE_TOKEN: 'site-test-token',
};

function load(file) {
  const source = fs.readFileSync(file, 'utf8');
  const {outputText} = ts.transpileModule(source, {compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  }});
  const mod = {exports: {}};
  function requireForTest(name) {
    if (name === 'cloudflare:workers') return {env};
    if (name.endsWith('/chatgpt-auth')) return {getChatGPTUser: async () => null};
    if (name.endsWith('/uniformes-access')) return {uniformesAccess: async () => null};
    return name.startsWith('.') ? load(path.resolve(path.dirname(file), name + '.ts')) : require(name);
  }
  new Function('require', 'module', 'exports', outputText)(requireForTest, mod, mod.exports);
  return mod.exports;
}

const root = path.resolve(__dirname, '..');
const {forwardUniformes} = load(path.join(root, 'lib/uniformes-bridge.ts'));
const route = load(path.join(root, 'app/lavanderia/controle/[...modulePath]/route.ts'));
const base = 'https://mobiliza.test';
const request = (target, options) => new Request(base + '/lavanderia/controle/' + target, options);
const bridge = {
  access: {role: 'owner', actor: 'mobiliza-uniformes-bridge'},
  key: env.MOBILIZA_UNIFORMES_BRIDGE_KEY,
  siteToken: env.MOBILIZA_UNIFORMES_SITE_TOKEN,
};

test('the Uniformes route denies visitors without the module grant before forwarding', async () => {
  const response = await route.GET(request('api/state', {
    headers: {'X-Mobiliza-Uniformes-Signature': 'a'.repeat(64), Authorization: 'Bearer visitor'},
  }), {params: Promise.resolve({modulePath: ['api', 'state']})});
  assert.equal(response.status, 403);
});

test('signs only the permitted operation and body, using service credentials from the server', async () => {
  const body = JSON.stringify({type: 'receive', note: 'Peça de algodão'});
  const access = {role: 'operator', actor: 'mobiliza:supabase:12345678-1234-1234-1234-123456789abc'};
  const response = await forwardUniformes(request('api/action?mode=live', {
    method: 'POST', headers: {
      Origin: base, 'Content-Type': 'application/json',
      Cookie: 'session=browser-secret', Authorization: 'Bearer browser-secret',
      'X-Mobiliza-Uniformes-Role': 'owner', 'X-Mobiliza-Uniformes-Actor': 'browser-actor',
    }, body,
  }), 'api/action', {...bridge, access, fetcher: async (url, init) => {
    assert.equal(new URL(url).pathname, '/__mobiliza/api/action');
    assert.equal(new URL(url).search, '');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.get('Cookie'), null);
    assert.equal(init.headers.get('Origin'), null);
    assert.equal(init.headers.get('Authorization'), null);
    assert.equal(init.headers.get('OAI-Sites-Authorization'), 'Bearer site-test-token');
    assert.equal(init.headers.get('X-Mobiliza-Uniformes-Role'), access.role);
    assert.equal(init.headers.get('X-Mobiliza-Uniformes-Actor'), access.actor);
    assert.equal(Buffer.from(init.body).toString('utf8'), body);
    const hash = createHash('sha256').update(body).digest('hex');
    const time = init.headers.get('X-Mobiliza-Uniformes-Time');
    assert.equal(init.headers.get('X-Mobiliza-Uniformes-Signature'),
      createHmac('sha256', bridge.key).update(['POST', '/__mobiliza/api/action', time, hash, access.role, access.actor].join('\n')).digest('hex'));
    return Response.json({error: 'Outro aparelho atualizou os dados.'}, {status: 409});
  }});
  assert.equal(response.status, 409);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store, max-age=0');
});

test('keeps the complete backup reserved to the owner', async () => {
  const response = await forwardUniformes(request('api/export'), 'api/export', {...bridge,
    access: {role: 'operator', actor: 'mobiliza:sites:approved-user'},
    fetcher: async () => assert.fail('must not forward operator backup'),
  });
  assert.equal(response.status, 403);
});

test('driver identity is signed only for the dedicated paths', async () => {
  const access = {role: 'driver', actor: 'mobiliza:sites:approved-driver'};
  const path = 'motorista/entrada';
  const response = await forwardUniformes(request(path, {method: 'HEAD'}), path, {...bridge, access,
    fetcher: async (url, init) => {
      const pathname = '/__mobiliza/motorista/entrada';
      const time = init.headers.get('X-Mobiliza-Uniformes-Time');
      const hash = createHash('sha256').update('').digest('hex');
      assert.equal(new URL(url).pathname, pathname);
      assert.equal(init.headers.get('X-Mobiliza-Uniformes-Role'), access.role);
      assert.equal(init.headers.get('X-Mobiliza-Uniformes-Actor'), access.actor);
      assert.equal(init.headers.get('X-Mobiliza-Uniformes-Signature'),
        createHmac('sha256', bridge.key).update(['HEAD', pathname, time, hash, access.role, access.actor].join('\n')).digest('hex'));
      return new Response(null, {headers: {'Content-Type': 'text/html'}});
    },
  });
  assert.equal(response.status, 200);
  const neverFetch = async () => assert.fail('must not forward a request outside the actor scope');
  assert.equal((await forwardUniformes(request('api/state'), 'api/state', {...bridge, access, fetcher: neverFetch})).status, 403);
  const event = 'motorista/api/driver/event';
  assert.equal((await forwardUniformes(request(event, {method: 'POST'}), event, {...bridge, fetcher: neverFetch})).status, 403);
});

test('driver admission distinguishes a missing membership from a service authorization failure', async () => {
  const access = {role: 'driver', actor: 'mobiliza:sites:approved-driver'};
  const path = 'motorista/entrada';
  for (const [signatureAccepted, status] of [[true, 403], [false, 503]]) {
    const response = await forwardUniformes(request(path, {method: 'HEAD'}), path, {...bridge, access,
      fetcher: async () => new Response(null, {status: 403, headers: signatureAccepted ? {'X-Mobiliza-Uniformes-Driver': 'denied'} : {}}),
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('X-Mobiliza-Uniformes-Driver'), null);
  }
});

test('rejects demo, cleanup, unsupported methods and cross-origin writes before fetch', async () => {
  const testBridge = {...bridge, fetcher: async () => assert.fail('must not fetch')};
  const options = {method: 'POST', headers: {Origin: 'https://elsewhere.test', 'Content-Type': 'application/json'}, body: '{}'};
  assert.equal((await forwardUniformes(request('api/state?mode=demo'), 'api/state', testBridge)).status, 400);
  assert.equal((await forwardUniformes(request('api/demo-cleanup', options), 'api/demo-cleanup', testBridge)).status, 404);
  assert.equal((await forwardUniformes(request('app.js', options), 'app.js', testBridge)).status, 404);
  assert.equal((await forwardUniformes(request('api/action', options), 'api/action', testBridge)).status, 403);
});

test('keeps the integrated document framed under the same rules as the panel', async () => {
  const response = await forwardUniformes(request('entrada'), 'entrada', {...bridge,
    frameAncestors: 'https://editor.example.test',
    fetcher: async () => new Response('<h1>Controle de Uniformes</h1>', {headers: {'Content-Type': 'text/html'}}),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'self' https:\/\/editor.example.test/);
  assert.equal(response.headers.get('X-Frame-Options'), null);
  assert.match(response.headers.get('Permissions-Policy'), /camera=\(self\)/);
});

test('does not return an upstream login or redirect to the browser', async () => {
  const response = await forwardUniformes(request('entrada'), 'entrada', {...bridge,
    fetcher: async () => Response.redirect('https://authentication.test/login'),
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Location'), null);
});
