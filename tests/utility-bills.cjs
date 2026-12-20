const assert = require('node:assert/strict');
const {readFileSync, readdirSync} = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {test, after} = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for (const name of readdirSync(path.join(root, 'drizzle')).filter(name => /^\d{4}.*\.sql$/.test(name)).sort()) {
  sqlite.exec(readFileSync(path.join(root, 'drizzle', name), 'utf8'));
}
if (!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='utility_bills'").get()) {
  sqlite.exec(readFileSync(path.join(root, 'utility-bills.sql'), 'utf8'));
}
after(() => sqlite.close());

class Statement {
  constructor(sql, args = []) {this.sql = sql; this.args = args;}
  bind(...args) {return new Statement(this.sql, args);}
  async all() {return {results: sqlite.prepare(this.sql).all(...this.args)};}
  async first() {return sqlite.prepare(this.sql).get(...this.args) || null;}
  async run() {return {meta: sqlite.prepare(this.sql).run(...this.args)};}
}
const owner = 'utility-owner-fixture';
const actor = {userId: owner, email: 'fixture@example.invalid', displayName: 'Gestão fixture', fullName: 'Gestão fixture'};
const origin = 'https://fixture.invalid';
let session = actor;
let guardEnabled = true;
const cache = new Map();
function load(file) {
  const target = path.resolve(root, file);
  if (cache.has(target)) return cache.get(target).exports;
  const module = {exports: {}};
  cache.set(target, module);
  const {outputText} = ts.transpileModule(readFileSync(target, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}});
  function requireDependency(id) {
    if (id === 'cloudflare:workers') return {env: {DB: {prepare: sql => new Statement(sql)}}};
    if (id === 'next/navigation') return {};
    if (id === './owner-access') return {SITE_OWNER_ID: owner};
    if (id.endsWith('app/chatgpt-auth')) return {getChatGPTUser: async () => session};
    if (id === './app-access' && target.endsWith('utility-bills-server.ts')) {
      const access = load('lib/app-access.ts');
      return {...access, operatorGuard: op => guardEnabled ? access.operatorGuard(op) : {sql: '0', args: []}};
    }
    if (!id.startsWith('.')) return require(id);
    const dependency = path.resolve(path.dirname(target), id);
    return load(dependency.endsWith('.ts') ? dependency : dependency + '.ts');
  }
  new Function('require', 'module', 'exports', outputText)(requireDependency, module, module.exports);
  return module.exports;
}

const {suggestUtilityBill, utilityAmountCents} = load('lib/utility-bills.ts');
const route = load('app/api/settings/utility-bills/route.ts');
const query = search => route.GET(new Request(origin + '/api/settings/utility-bills' + (search || '')));
const submit = (body, source = origin) => route.POST(new Request(origin + '/api/settings/utility-bills', {
  method: 'POST', headers: {origin: source, 'content-type': 'application/json'}, body: JSON.stringify(body),
}));
const now = new Date().toISOString();
function seed(account, archived = null, archivedClient = null) {
  const [property, client, center] = Array.from({length: 3}, randomUUID);
  sqlite.prepare('INSERT INTO properties(id,owner_id,name,address,created_at,archived_at) VALUES(?,?,?,?,?,?)')
    .run(property, account, 'Imóvel da fixture', 'Endereço isolado', now, archived);
  sqlite.prepare('INSERT INTO clients(id,owner_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?)')
    .run(client, account, 'Empresa da fixture', randomUUID(), account, now);
  sqlite.prepare('INSERT INTO cost_centers(id,owner_id,client_id,name,request_id,created_by,created_at,archived_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(center, account, client, 'Centro da fixture', randomUUID(), account, now, archived);
  if (archivedClient) sqlite.prepare('UPDATE clients SET archived_at=? WHERE id=?').run(archivedClient, client);
  return {propertyId: property, costCenterId: center};
}
const valid = seed(owner), archived = seed(owner, now), foreign = seed('other-fixture-owner'), archivedClient = seed(owner, null, now);
const bill = {
  ...valid, utility: 'water', provider: 'Concessionária X', installation: '000-123',
  competence: '2026-11', dueOn: '2026-12-15', amount: '1.234,56', reviewed: true,
};

test('sugere campos identificados no PDF e conserva zeros iniciais', () => {
  const suggested = suggestUtilityBill([{text: [
    'Conta de água', 'Concessionária: Abastecimento da Serra', 'Matrícula', '00123-04',
    'Mês de referência: NOV / 2026', 'Vencimento: 10/12/2026', 'Total a pagar: R$ 1.020,89', 'Tributos: R$ 4,50',
  ].join('\n')}, {text: 'Total a pagar: 1020,89'}]);
  assert.deepEqual(suggested, {
    utility: 'water', provider: 'Abastecimento da Serra', installation: '00123-04',
    competence: '2026-11', dueOn: '2026-12-10', amount: '1020,89',
  });
  assert.equal(utilityAmountCents('1.020,89'), 102089);
  assert.equal(utilityAmountCents('0,00'), 0);
  assert.equal(utilityAmountCents('1,239'), null);
});

test('não sugere campos vazios, acompanhantes ou conflitantes', () => {
  const suggested = suggestUtilityBill([{text: 'Conta de energia elétrica\nServiço: Água\nVencimento: 31/02/2026\nTotal anterior: R$ 30,00\nTotal a pagar: 40,00\nTotal a pagar: 50,00\nCNPJ: 00000'}]);
  assert.deepEqual(Object.values(suggested).filter(value => value !== undefined), []);
  assert.deepEqual(Object.values(suggestUtilityBill([{text: ''}])).filter(Boolean), []);
  assert.equal(suggestUtilityBill([{text: 'Tipo da conta: Energia elétrica\nReferência: Janeiro de 2026'}]).competence, '2026-01');
});

test('só permite consulta e cadastro de administrador, com origem e revisão', async () => {
  session = null;
  try {
    assert.equal((await query()).status, 403);
    assert.equal((await submit(bill)).status, 403);
  } finally {session = actor;}
  assert.equal((await submit(bill, 'https://outra-origem.invalid')).status, 403);
  assert.equal((await submit({...bill, reviewed: false})).status, 400);
  assert.equal((await submit({...bill, dueOn: '2026-02-29'})).status, 400);
  assert.equal((await submit({...bill, amount: '-3,00'})).status, 400);
  guardEnabled = false;
  try {assert.equal((await submit(bill)).status, 409);}
  finally {guardEnabled = true;}
});

test('só lista e valida imóveis e centros ativos do mesmo dono', async () => {
  const response = await query();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  const {properties, cost_centers} = await response.json();
  assert.ok(properties.some(entry => entry.id === valid.propertyId));
  assert.deepEqual(cost_centers.map(entry => entry.id), [valid.costCenterId]);
  assert.ok(!properties.some(entry => [archived.propertyId, foreign.propertyId].includes(entry.id)));
  for (const alternative of [archived, foreign, {costCenterId: archivedClient.costCenterId}]) {
    assert.equal((await submit({...bill, ...alternative})).status, 400);
  }
});

test('salva em centavos e deduplica concorrência sem sobrescrever a revisão', async () => {
  const calls = await Promise.all([submit(bill), submit({...bill, provider: 'CONCESSIONARIA X', installation: '000123'})]);
  assert.deepEqual(calls.map(response => response.status).sort(), [200,201]);
  const [first, second] = await Promise.all(calls.map(response => response.json()));
  assert.equal(first.id, second.id);
  assert.equal((await submit({...bill, amount: '1.500,00'})).status, 409);
  const {records} = await (await query()).json();
  assert.equal(records.length, 1);
  assert.equal(records[0].amount_cents, 123456);
  assert.equal(records[0].property_name, 'Imóvel da fixture');
  assert.equal(records[0].cost_center_name, 'Centro da fixture');
  assert.deepEqual(sqlite.prepare('SELECT created_by FROM utility_bills').get().created_by, owner);
});

test('paginação estável mantém todas as contas da gestão disponíveis', async () => {
  for (let index = 0; index < 52; index++) {
    assert.equal((await submit({...bill, installation: 'fixture-' + index})).status, 201);
  }
  const first = await (await query()).json();
  assert.equal(first.records.length, 50);
  assert.ok(first.next_cursor);
  const second = await (await query('?cursor=' + encodeURIComponent(first.next_cursor))).json();
  assert.equal(second.records.length, 3);
  assert.equal(second.next_cursor, null);
  assert.equal(new Set([...first.records, ...second.records].map(record => record.id)).size, 53);
  assert.equal((await query('?cursor=inválido')).status, 400);
});
