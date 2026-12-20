/* eslint-disable @typescript-eslint/no-require-imports -- Standalone TypeScript harness. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const ts = require('typescript');

function load(file, mocks, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replaceAll('import.meta.env.DEV', 'false');
  const {outputText} = ts.transpileModule(source, {fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  }});
  const exports = {};
  new Function('require', 'exports', ...Object.keys(globals), outputText)(
    id => mocks[id] ?? require(id), exports, ...Object.values(globals));
  return exports.default ?? exports;
}

const env = {MOBILIZA_SUPABASE_AUTH: '1', DB: {}};

function find(node, predicate) {
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean);
  if (!node?.props) return;
  return predicate(node.props) ? node.props : find(node.props.children, predicate);
}

test('falha na consulta da sessão não redireciona, não limpa cookies e não autoriza acesso', async () => {
  let unavailable = true;
  const worker = load('build/sites-worker.ts', {
    './home-images': {serveHomeImage: () => null},
    '../lib/supabase-auth': {resolvePasswordSession: async () => {
      if (unavailable) throw new Error('private D1 failure');
      return {userId: 'staff', email: 'staff@example.test', fullName: null, revision: 2};
    }},
    '../lib/sites-password-identity': load('lib/sites-password-identity.ts', {}),
    '../lib/regional-access': {runWithRegionalAccess: (_req, _db, run) => run()},
    '../lib/connector-context': {runWithConnectorBinding: (_binding, run) => run()},
    'vinext/server/fetch-handler': {default: {fetch: req => new Response(req.headers.get('oai-authenticated-user-id'))}},
  });
  const read = route => worker.fetch(new Request('https://portal.example.test' + route, {
    headers: {cookie: '__Host-mobiliza-password=' + 'a'.repeat(64), 'oai-authenticated-user-id': 'other'},
  }), env, {});
  for (const route of ['/imoveis', '/api/password-session']) {
    const res = await read(route);
    assert.equal(res.status, 503);
    assert.match(res.headers.get('Cache-Control'), /no-store/);
    assert.equal(res.headers.get('Set-Cookie'), null);
    assert.equal(res.headers.get('Location'), null);
    assert.doesNotMatch(await res.text(), /private D1 failure/);
  }
  unavailable = false;
  assert.equal(await (await read('/imoveis')).text(), 'staff');
});

test('sessão de senha válida em /entrar retoma apenas destinos locais sem loop', async () => {
  const identity = new Headers({'oai-authenticated-user-id': 'staff', 'oai-authenticated-user-email': 'staff@example.test'});
  const mocks = {
    'cloudflare:workers': {env},
    'next/headers': {headers: async () => identity},
    'next/navigation': {redirect: target => { throw new Error(target); }},
  };
  let administrator = false;
  const page = load('app/entrar/page.tsx', {
    '../../lib/app-access': {getAdministrator: async () => administrator ? {role: 'admin'} : null},
    ...mocks, '../chatgpt-auth': load('app/chatgpt-auth.ts', mocks),
    './password-sign-in-form': {default: 'form'}, './login.css': {},
    './password-recovery-form': {default: 'form'}, '../../lib/supabase-auth': {recoveryEnabled: () => true},
  });
  const open = return_to => page({searchParams: Promise.resolve({return_to})});
  assert.equal((await open('/imoveis')).type, 'main');
  for (const [path, suffix] of [['/imoveis?aba=quartos', '&return_to=%2Fimoveis%3Faba%3Dquartos'], ['//outside.test', '']]) {
    const button = find(await open(path), props => props.children === 'Esqueci minha senha');
    assert.equal(button.href, '/entrar?esqueci=1' + suffix);
    const request = await page({searchParams: Promise.resolve({esqueci: '1', return_to: path})});
    assert.equal(find(request, props => props.finish === false).loginHref, '/entrar?reautenticar=1' + suffix);
  }
  identity.set('x-mobiliza-password-session', '1');
  for (const [target, expected] of [['/imoveis?aba=quartos', '/imoveis?aba=quartos'], ['/entrar/', '/'], ['//outside.test', '/']]) {
    await assert.rejects(open(target), {message: expected});
  }
  await assert.rejects(open('/lavanderia'), {message: '/lavanderia'});
  await assert.rejects(open('/api/password-session/recovery'), {message: '/'});
  administrator = true;
  const finish = await page({searchParams: Promise.resolve({redefinir: '1', return_to: '/lavanderia'})});
  assert.equal(find(finish, props => props.finish === true).loginHref, '/entrar?reautenticar=1');
  const back = await page({searchParams: Promise.resolve({reautenticar: '1'})});
  assert.equal(find(back, props => props.returnTo === '/').autoResume, false);
  for (const key of ['esqueci', 'redefinir']) {
    const screen = await page({searchParams: Promise.resolve({[key]: '1', return_to: '/lavanderia'})});
    assert.equal(screen.type, 'main');
  }
  for (const target of ['/lavanderia', '/lavanderia?aba=viagens', '/imoveis', '/solicitacoes?overview=1']) {
    await assert.rejects(open(target), {message: '/'});
  }
});

test('em link externo, só retoma com sessão válida no mesmo navegador e sem interromper a digitação', async () => {
  async function open({active = true, edit = false, close = false, returnTo = '/imoveis', override, autoResume} = {}) {
    const navigations = [];
    let cleanup;
    const form = load('app/entrar/password-sign-in-form.tsx', {
      react: {
        useEffect: setup => { cleanup = setup(); }, useRef: current => ({current}), useState: state => [state, () => {}],
      },
    }, {
      window: {location: {origin: 'https://portal.example.test', replace: url => navigations.push(url)}},
      fetch: async (url, init) => {
        assert.equal(url, '/api/password-session');
        assert.equal(init.credentials, 'same-origin');
        assert.equal(init.cache, 'no-store');
        assert.equal(init.redirect, 'error');
        return Response.json({active, return_to: override});
      },
    })({returnTo, autoResume});
    if (edit) form.props.onInput();
    if (close) cleanup();
    await new Promise(resolve => setImmediate(resolve));
    return navigations;
  }
  assert.deepEqual(await open(), ['https://portal.example.test/imoveis']);
  assert.deepEqual(await open({autoResume: false, override: '/'}), []);
  assert.deepEqual(await open({returnTo: '/lavanderia', override: '/'}), ['https://portal.example.test/']);
  assert.deepEqual(await open({returnTo: '/lavanderia', override: '//outside.test'}), ['https://portal.example.test/lavanderia']);
  assert.deepEqual(await open({returnTo: '/lavanderia', override: '/', active: false}), []);
  assert.deepEqual(await open({returnTo: '/lavanderia', override: '/', edit: true}), []);
  for (const options of [{active: false}, {edit: true}, {close: true}, {returnTo: '//outside.test'}]) {
    assert.deepEqual(await open(options), []);
  }
});
