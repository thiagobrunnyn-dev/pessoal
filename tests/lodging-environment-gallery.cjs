const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const test = require('node:test');
const {crc32, deflateSync} = require('node:zlib');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const modules = new Map();
function load(file) {
  const absolute = path.resolve(root, file);
  if (modules.has(absolute)) return modules.get(absolute).exports;
  const mod = {exports: {}};
  modules.set(absolute, mod);
  const js = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const resolve = id => {
    if (id === 'cloudflare:workers') return {env: {}};
    return id.startsWith('.') ? load(path.resolve(path.dirname(absolute), id) + '.ts') : require(id);
  };
  new Function('require', 'module', 'exports', js)(resolve, mod, mod.exports);
  return mod.exports;
}

const {createLodgingGalleryApi} = load('lib/lodging-environment-gallery.ts');
const {runWithRegionalAccess, scopedSelect, scopedReadArgs, isRegionalRequest, regionalWriteGuard} = load('lib/regional-access.ts');
const origin = 'https://qa.example.test';
const url = origin + '/api/lodging/gallery';
const owner = 'qa-owner', other = 'qa-other';
function chunk(name, bytes) {
  const content = Buffer.concat([Buffer.from(name), bytes]);
  const header = Buffer.alloc(4), trailer = Buffer.alloc(4);
  header.writeUInt32BE(bytes.length);
  trailer.writeUInt32BE(crc32(content));
  return Buffer.concat([header, content, trailer]);
}
const image = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
  chunk('tEXt', Buffer.from('Comentario\0Marcador QA de metadados')),
  chunk('IDAT', deflateSync(Buffer.from([0, 20, 30, 40]))),
  chunk('IEND', Buffer.alloc(0)),
]);

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const migration of require('../drizzle/meta/_journal.json').entries) {
    sqlite.exec(fs.readFileSync(path.join(root, 'drizzle', migration.tag + '.sql'), 'utf8'));
  }
  const property = randomUUID(), second = randomUUID();
  const addProperty = sqlite.prepare('INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES(?,?,?,?,?,?)');
  addProperty.run(property, owner, 'Imóvel QA', 'Endereço QA', 'PA', new Date().toISOString());
  addProperty.run(second, owner, 'Outro imóvel QA', 'Outro endereço QA', 'MG', new Date().toISOString());
  const objects = new Map();
  const op = {ownerId: owner, role: 'owner', revision: 0, actor: {userId: owner}};
  const mocks = {op, beforePut: null, beforeRead: null};
  const d1 = {
    prepare(sql) {
      return {
        async first() {return sqlite.prepare(sql).get() ?? null;},
        bind(...args) {return {async first() {return sqlite.prepare(sql).get(...args) ?? null;}};},
      };
    },
  };
  const first = async (sql, ...args) => sqlite.prepare(scopedSelect(sql)).get(...scopedReadArgs(args)) ?? null;
  const all = async (sql, ...args) => sqlite.prepare(scopedSelect(sql)).all(...scopedReadArgs(args));
  const bucket = {
    async put(key, bytes) {objects.set(key, Uint8Array.from(bytes)); await mocks.beforePut?.();},
    async delete(key) {objects.delete(key);},
    async get(key) {
      await mocks.beforeRead?.();
      const bytes = objects.get(key);
      return bytes ? {size: bytes.byteLength, arrayBuffer: async () => bytes.buffer} : null;
    },
  };
  const api = createLodgingGalleryApi({
    getOperator: async () => mocks.op, recheckOperator: async () => {}, operatorGuard: regionalWriteGuard,
    isRegionalRequest, first, all, db: () => d1, bucket: () => bucket, noCache: {'Cache-Control': 'private, no-store'},
  });
  const get = (id = property, query = '') => api.GET(new Request(url + '?property_id=' + id + query));
  const photo = id => api.PHOTO(new Request(url + '/' + id), {params: Promise.resolve({id})});
  const count = () => sqlite.prepare('SELECT count(*) total FROM lodging_environment_photos').get().total;
  const post = ({id = property, scope = 0, requestId = randomUUID(), environment = '  Suíte  1  ', host = origin, file = image} = {}) => {
    const body = new FormData();
    body.set('property_id', id);
    body.set('expected_scope', String(scope));
    body.set('request_id', requestId);
    body.set('environment', environment);
    body.set('photo', new Blob([file], {type: 'image/png'}), 'foto.png');
    return api.POST(new Request(url, {method: 'POST', headers: {Origin: host}, body}));
  };
  return {sqlite, property, second, objects, mocks, op, d1, get, post, photo, count};
}

test('registra por ambiente, preserva um único comprovante do envio e serve a imagem privada', async t => {
  const f = fixture(t);
  const requestId = randomUUID();
  const requests = await Promise.all([f.post({requestId}), f.post({requestId})]);
  assert.deepEqual(requests.map(response => response.status).sort(), [200, 201]);
  const result = requests.find(response => response.status === 201);
  assert.equal(result.status, 201, JSON.stringify(await result.clone().json()));
  const saved = (await result.json()).photo;
  assert.equal(saved.environment, 'Suíte 1');
  assert.equal(saved.environment_key, 'suite 1');
  assert.ok(Number.isFinite(Date.parse(saved.created_at)));
  const repeated = await f.post({requestId});
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).photo.id, saved.id);
  assert.equal((await f.post({requestId, environment: 'Cozinha'})).status, 409);
  assert.equal(f.count(), 1);
  assert.equal(f.objects.size, 1);

  const page = await (await f.get()).json();
  assert.deepEqual(page.photos, [saved]);
  assert.equal(Object.hasOwn(page.photos[0], 'object_key'), false);
  assert.equal((await (await f.get(f.second)).json()).photos.length, 0);
  const binary = await f.photo(saved.id);
  assert.equal(binary.status, 200);
  assert.equal(binary.headers.get('Content-Type'), 'image/png');
  assert.match(binary.headers.get('Cache-Control'), /private.*no-store/);
  assert.equal(binary.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
  assert.equal(Buffer.from(await binary.arrayBuffer()).includes('Marcador QA de metadados'), false);
});

test('bloqueia acesso externo, credencial de integração, upload inválido e mutação após mudança de escopo', async t => {
  const f = fixture(t);
  f.mocks.op = null;
  assert.equal((await f.get()).status, 401);
  assert.equal((await f.post()).status, 401);
  assert.equal((await f.photo(randomUUID())).status, 401);
  f.mocks.op = {...f.op, integrationId: 'qa-integration'};
  assert.equal((await f.get()).status, 401);
  assert.equal((await f.post()).status, 401);
  f.mocks.op = {...f.op, ownerId: other};
  assert.equal((await f.get()).status, 404);
  assert.equal((await f.post()).status, 404);
  f.mocks.op = f.op;
  assert.equal((await f.post({host: 'https://untrusted.example.test'})).status, 403);
  assert.equal((await f.post({file: Buffer.from('invalid')})).status, 400);
  assert.equal((await f.post({environment: ' \n '})).status, 400);
  f.mocks.beforePut = () => f.sqlite.prepare("UPDATE properties SET state_code='MG' WHERE id=?").run(f.property);
  assert.equal((await f.post()).status, 409);
  assert.equal(f.count(), 0);
  assert.equal(f.objects.size, 0);
});

test('a leitura binária verifica o escopo novamente após consultar o armazenamento', async t => {
  const f = fixture(t);
  const saved = (await (await f.post()).json()).photo;
  f.mocks.beforeRead = () => f.sqlite.prepare("UPDATE properties SET state_code='MG' WHERE id=?").run(f.property);
  assert.equal((await f.photo(saved.id)).status, 404);
  assert.deepEqual((await (await f.get()).json()).photos, []);
  f.mocks.beforeRead = null;
  f.sqlite.prepare("UPDATE properties SET state_code='PA' WHERE id=?").run(f.property);
  assert.equal((await f.photo(saved.id)).status, 404);
  assert.equal(f.count(), 1);
});

test('paginação mantém todas as fotos quando têm a mesma data e não mistura imóveis', async t => {
  const f = fixture(t);
  const posts = await Promise.all(Array.from({length: 38}, () => f.post()));
  assert.ok(posts.every(response => response.status === 201));
  f.sqlite.prepare('UPDATE lodging_environment_photos SET created_at=? WHERE property_id=?').run('2026-12-08T12:00:00.000Z', f.property);
  const first = await (await f.get()).json();
  const second = await (await f.get(f.property, '&before=' + encodeURIComponent(first.next))).json();
  assert.equal(first.photos.length, 36);
  assert.equal(second.photos.length, 2);
  assert.equal(new Set([...first.photos, ...second.photos].map(photo => photo.id)).size, 38);
  assert.equal(second.next, null);
  assert.equal((await (await f.get(f.second)).json()).photos.length, 0);
  assert.equal((await f.get(f.property, '&before=invalid')).status, 400);
});

test('região enxerga apenas a galeria do seu escopo e pode consultar foto sem receber chave interna', async t => {
  const f = fixture(t);
  const member = 'supabase:' + randomUUID();
  const request = new Request(url, {headers: {'oai-authenticated-user-id': member, 'oai-authenticated-user-email': 'qa@example.test'}});
  f.sqlite.prepare("INSERT INTO app_members(user_id,email,display_name,role,status,requested_at) VALUES(?,?,?,'maintenance_lead','active',?)")
    .run(member, 'qa@example.test', 'Gestão regional QA', new Date().toISOString());
  const first = (await (await f.post()).json()).photo;
  const outside = (await (await f.post({id: f.second})).json()).photo;
  f.mocks.op = {...f.op, role: 'operator', actor: {userId: member}};
  await runWithRegionalAccess(request, f.d1, async () => {
    assert.equal((await (await f.get()).json()).photos[0].id, first.id);
    assert.equal((await f.photo(first.id)).status, 200);
    assert.equal((await f.get(f.second)).status, 404);
    assert.equal((await f.photo(outside.id)).status, 404);
    assert.equal((await f.post({id: f.second})).status, 404);
  });
});
