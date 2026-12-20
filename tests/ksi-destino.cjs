// Offline only. Exercise the multipart gateway and read back through the panel's
// Vistorias route. Authentication, bucket and D1 are local test doubles.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createHash, randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {PDFDocument} = require('pdf-lib');
const {database} = require('./n8n-service-harness.cjs');

test('KSI simulado → gateway → Vistorias do imóvel → abertura e integridade do PDF', async t => {
  const {sqlite, d1} = database();
  t.after(() => sqlite.close());
  const objects = new Map();
  const bucket = {
    put: async (key, bytes) => objects.set(key, new Uint8Array(bytes)),
    delete: async key => objects.delete(key),
    get: async key => {
      const bytes = objects.get(key);
      return bytes && {size: bytes.length, arrayBuffer: async () => bytes.slice().buffer};
    },
  };
  const ownerId = randomUUID(), propertyId = randomUUID(), other = randomUUID();
  for (const id of [propertyId, other]) sqlite.prepare(
    'INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES(?,?,?,?,?,?)'
  ).run(id, ownerId, id === propertyId ? 'Destino' : 'Controle', 'Local', 'PA', '2026-01-01');
  const endpoint = 'inspection-pdf-imports';
  const grant = {id: 'in-memory', ownerId, name: 'local', permission: 'write'};
  const mocks = {
    'cloudflare:workers': {env: {DB: d1, BUCKET: bucket}},
    'lib/app-access.ts': {
      getOperator: async () => context.currentIntegration() ? context.integrationOperator(grant)
        : {ownerId, actor: {userId: 'local'}, role: 'owner'},
      recheckOperator: async operator => assert.equal(operator.ownerId, ownerId),
      operatorGuard: () => ({sql: '1', args: []}),
    },
    'lib/service-providers.ts': {serviceReadGuard: async op => assert.equal(op.ownerId, ownerId)},
    'lib/integration-keys.ts': {authenticateIntegration: async () => grant, integrationError: error => {throw error;}},
    'lib/integration-docs.ts': {integrationCatalog: require('../lib/integration-catalog.json')},
  };
  const modules = new Map();
  function load(file) {
    if (mocks[file]) return mocks[file];
    if (modules.has(file)) return modules.get(file);
    const out = {};
    modules.set(file, out);
    const source = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    const {outputText} = ts.transpileModule(source, {compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    }});
    new Function('require', 'exports', 'fetch', outputText)(id => id.startsWith('.')
      ? load(path.posix.join(path.posix.dirname(file), id + '.ts'))
      : mocks[id] ?? require(id), out, () => assert.fail('offline'));
    return out;
  }
  const context = load('lib/integration-context.ts');
  const route = load('app/api/' + endpoint + '/route.ts');
  mocks['lib/integration-handlers.ts'] = {integrationHandlers: {[endpoint]: route}};
  const {integrationGateway} = load('lib/integration-gateway.ts');
  const api = 'https://example.test/api/';
  const panel = query => route.GET(new Request(api + endpoint + '?' + query));
  const list = async id => (await panel('property_id=' + id)).json();
  const gateway = (query, body) => integrationGateway(new Request(api + 'integrations/v1/' + endpoint + query,
    body ? {method: 'POST', body} : {}), {params: Promise.resolve({path: [endpoint]})});

  const initial = await (await gateway('?property_id=' + propertyId)).json();
  assert.equal(initial.property.id, propertyId);
  assert.deepEqual(initial.imports, []);
  const doc = await PDFDocument.create();
  doc.addPage().drawText('Vistoria local');
  const original = await doc.save(), requestId = randomUUID();
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const upload = (bytes = original, id = requestId, filename = 'vistoria.pdf', target = propertyId) => {
    const body = new FormData();
    for (const [k, v] of Object.entries({
      property_id: target, property_revision: initial.property.revision, scope_version: initial.property.scope_version,
      confirmed: 'yes', mode: 'attachment_only', request_id: id,
    })) body.set(k, String(v));
    body.set('file', new File([bytes], filename, {type: 'application/pdf'}));
    return gateway('', body);
  };
  const rejected = await upload('texto');
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /PDF válido/);
  assert.equal(objects.size, 0);
  const saved = await (await upload()).json();
  assert.ok(saved.id);
  for (const repeat of [await upload(), await upload(original, randomUUID(), 'renomeado.pdf')]) {
    assert.deepEqual(await repeat.json(), {id: saved.id, alreadySaved: true});
  }
  const conflict = await upload(original, requestId, 'vistoria.pdf', other);
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /outros dados/);
  assert.deepEqual((await list(other)).imports, []);
  assert.deepEqual((await list(propertyId)).imports.map(row => row.id), [saved.id]);
  assert.equal(objects.size, 1);
  const record = sqlite.prepare('SELECT property_id,sha256,object_key FROM inspection_pdf_imports WHERE id=?').get(saved.id);
  assert.equal(record.property_id, propertyId);
  assert.equal(record.sha256, hash(original));
  const open = () => panel('file=' + saved.id);
  const response = await open();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /application\/pdf/);
  const read = new Uint8Array(await response.arrayBuffer());
  assert.equal(hash(read), hash(original));
  assert.equal((await PDFDocument.load(read)).getPageCount(), 1);
  objects.get(record.object_key)[100] ^= 1;
  assert.equal((await open()).status, 404);
});
