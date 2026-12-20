/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the real SQL and regional facade in memory. */
const assert = require('node:assert/strict');
const {after, afterEach, beforeEach, test} = require('node:test');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const {sqlite, d1} = require('./n8n-service-harness.cjs').database();

const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  const {outputText} = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  });
  function resolve(id) {
    if (id === 'cloudflare:workers') return {env:{DB:d1}};
    if (id === './owner-access') return {SITE_OWNER_ID:'owner'};
    if (id.startsWith('.')) return load(path.resolve(path.dirname(file), id + '.ts'));
    return require(id);
  }
  new Function('require', 'exports', outputText)(resolve, exports);
  return exports;
}

const {hubActivity} = load(path.resolve(__dirname, '../lib/hub-activity.ts'));
const {hubRequests} = load(path.resolve(__dirname, '../lib/hub-requests.ts'));
const {hubData} = load(path.resolve(__dirname, '../lib/hub-data.ts'));
const {runWithRegionalAccess} = load(path.resolve(__dirname, '../lib/regional-access.ts'));
const {EMPTY_FILTERS} = load(path.resolve(__dirname, '../lib/operation-filter-values.ts'));
const today = '2026-12-31';
const pa = randomUUID(), mg = randomUUID(), client = randomUUID(), center = randomUUID();
const insert = (table, fields) => {
  const columns = Object.keys(fields);
  const marks = columns.map(() => '?').join(',');
  sqlite.prepare('INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+marks+')').run(...Object.values(fields));
};
const record = {owner_id:'owner', created_at:today};
const service = {...record, service_date:today, service_time:'08:00', responsible:'QA', checklist:'[]', completion_status:'completed'};
function air(values = {}) {
  const id = randomUUID();
  insert('maintenance', {...service, id, equipment_id:pa, photo_count:0, request_id:id, ...values});
  return id;
}
function cleaning(values = {}) {
  const id = randomUUID();
  insert('cleaning_records', {...service, id, location_id:pa, request_id:id, frequency:'daily',
    evidence_status:'checklist', recorded_via:'owner', ...values});
}
function order(values = {}) {
  insert('work_orders', {...record, id:randomUUID(), property_id:pa, property_name:'QA', address:'QA',
    description:'QA', responsible:'QA', priority:'normal', status:'open', opened_on:today, last_event_id:'event',
    created_by:'owner', updated_by:'owner', updated_at:today, ...values});
}
const linked = id => ({property_id:id, state_code:id===pa?'PA':'MG', worksite_id:id===pa?center:null, scope_version:0});
function intake(values = {}) {
  const id = randomUUID();
  insert('request_intakes', {id, owner_id:'owner', kind:'maintenance', protocol:id, values_json:'{}',
    received_at:today+'T12:00:00.000Z', last_event_id:id, request_id:id, request_fingerprint:id, ...values});
}
function report(values = {}) {
  insert('property_services', {...record, ...linked(pa), id:randomUUID(), service_kind:'pest_control',
    property_name:'QA', address:'QA', performed_on:today, responsible:'QA', last_event_id:randomUUID(),
    updated_at:today, ...values});
}
const day = values => ({date:today, air:0, cleaning:0, orders:0, requests:0, reports:0, ...values});
const read = async (filters = {}, owner = 'owner') =>
  (await hubActivity(owner, {...EMPTY_FILTERS, ...filters}, today)).map(row => ({...row}));

insert('clients', {...record, id:client, name:'Client', request_id:randomUUID(), created_by:'owner'});
insert('cost_centers', {...record, id:center, client_id:client, name:'Center', request_id:randomUUID(), created_by:'owner'});
for (const [id,state] of [[pa,'PA'],[mg,'MG']]) {
  insert('properties', {...record, id, state_code:state, name:state, address:'QA', worksite_id:id===pa?center:null});
  insert('equipment', {...record, id, property_id:id, name:'QA', location:'QA'});
  insert('cleaning_locations', {...record, id, property_id:id, name:'QA', catalog:'[]'});
}
beforeEach(() => sqlite.exec('SAVEPOINT fixture'));
afterEach(() => sqlite.exec('ROLLBACK TO fixture; RELEASE fixture'));
after(() => sqlite.close());

test('usa 365 dias inclusivos, ignora datas inválidas e devolve somente totais em dias com movimento', async () => {
  air({service_date:'2025-12-31'});
  air({service_date:'2026-01-01'});
  cleaning({service_date:'2026-02-30'});
  cleaning({service_date:'2027-01-01'});
  cleaning();
  order();
  order({status:'completed'});
  sqlite.exec('PRAGMA query_only=ON');
  try {
    assert.deepEqual(await read(), [
      day({date:'2026-01-01', air:1}),
      day({cleaning:1, orders:2}),
    ]);
  } finally { sqlite.exec('PRAGMA query_only=OFF'); }
});

test('aplica as regras de testes, conclusão e evidências, inclusive as três fotos de cada fase', async () => {
  air({is_test:1});
  air({completion_status:'pending'});
  air({evidence_version:2});
  cleaning({is_test:1});
  cleaning({completion_status:'with_pending'});
  cleaning({evidence_status:'pending'});
  assert.deepEqual(await read(), []);
  const maintenance = air({evidence_version:2, photo_count:6});
  for (let i=0; i<6; i++) {
    insert('photos', {id:randomUUID(), owner_id:'owner', maintenance_id:maintenance,
      object_key:'asset-'+i, content_type:'image/jpeg', size:128, position:i, phase:i<3?'before':'after'});
  }
  air();
  cleaning();
  assert.deepEqual(await read(), [day({air:2, cleaning:1})]);
});

test('solicitações usam o dia de Belém, inclusive na virada de ano, em qualquer situação', async () => {
  intake({received_at:'2026-01-01T02:59:59.999Z'});
  intake({received_at:'2026-01-01T03:00:00.000Z', kind:'purchase', status:'closed'});
  intake({received_at:'2026-12-31T02:59:59.999Z'});
  intake({received_at:'2026-12-31T03:00:00.000Z'});
  intake({received_at:'2027-01-01T02:59:59.999Z'});
  intake({received_at:'2027-01-01T03:00:00.000Z'});
  intake({received_at:'inválida'});
  assert.deepEqual(await read(), [
    day({date:'2026-01-01', requests:1}), day({date:'2026-12-30', requests:1}), day({requests:2}),
  ]);
  assert.deepEqual(await read({state_code:'PA'}), []);
});

test('linhas de solicitações contam 30 dias de recebimentos em Belém por situação atual e preservam totais e alertas antigos', async () => {
  intake({received_at:'2026-12-02T02:59:59.999Z'});
  intake({received_at:'2026-12-02T03:00:00.000Z'});
  intake({received_at:'2026-12-31T02:59:59.999Z'});
  intake({received_at:'2026-12-31T03:00:00.000Z'});
  intake({received_at:'2027-01-01T02:59:59.999Z'});
  intake({received_at:'2027-01-01T03:00:00.000Z'});
  intake({received_at:'inválida'});
  intake({kind:'purchase', status:'reviewing', received_at:'2026-12-01T12:00:00Z', values_json:'{"needed_on":"2026-12-31"}'});
  intake({kind:'purchase', status:'reviewing', received_at:'2026-12-15T12:00:00Z', values_json:'{"needed_on":"2026-12-30"}'});
  intake({kind:'purchase', status:'closed', values_json:'{"needed_on":"2026-12-30"}'});
  sqlite.exec('PRAGMA query_only=ON');
  try {
    const [m,p] = await hubRequests('owner', EMPTY_FILTERS, today);
    const series = values => Array.from({length:30}, (_,i) => values[i] || 0);
    assert.equal(m.total,7);
    assert.deepEqual(m.daily.received,series({0:1,28:1,29:2}));
    assert.deepEqual(m.daily.reviewing,series({}));
    assert.deepEqual(p.daily.reviewing,series({13:1}));
    assert.deepEqual(p.daily.closed,series({29:1}));
    assert.deepEqual(p.daily.received,series({}));
    assert.deepEqual([p.total,p.statuses.reviewing,p.past_due,p.due_today],[3,2,1,1]);
  } finally { sqlite.exec('PRAGMA query_only=OFF'); }
});

test('doze meses de Belém preservam outubro, cruzam a virada do ano e somam os dias do mês atual só até hoje', async () => {
  intake({received_at:'2026-02-01T02:59:59.999Z'});
  intake({received_at:'2026-02-01T03:00:00.000Z'});
  intake({received_at:'2026-10-08T12:00:00Z'});
  intake({received_at:'2026-10-08T13:00:00Z',kind:'purchase'});
  intake({received_at:'2027-01-01T02:59:59.999Z'});
  intake({received_at:'2027-01-01T03:00:00Z'});
  intake({received_at:'2027-01-16T02:59:59.999Z'});
  intake({received_at:'2027-01-16T03:00:00Z'});
  const [m,p]=await hubRequests('owner',EMPTY_FILTERS,'2027-01-15');
  assert.deepEqual(m.monthly.received,[1,0,0,0,0,0,0,0,1,0,1,2]);
  assert.deepEqual(p.monthly.received,[0,0,0,0,0,0,0,0,1,0,0,0]);
  assert.deepEqual(p.daily.received,Array(30).fill(0));
  assert.deepEqual(m.monthly.reviewing,Array(12).fill(0));
  assert.equal(m.total,7);
  assert.equal(m.daily.received.reduce((a,b)=>a+b,0),3);
});

test('minigráficos isolam o proprietário e o imóvel e ignoram os testes enviados à lixeira', async () => {
  const archived=randomUUID();
  intake({owner_id:'other'});
  intake({id:archived,...linked(pa),assigned_at:today});
  insert('archived_operational_tests',{owner_id:'owner',item_type:'request_intake',item_id:archived,revision:1,deleted_at:today,deleted_by:'owner'});
  intake({...linked(pa),assigned_at:today});
  intake({...linked(mg),assigned_at:today});
  intake();
  const series=async filters=>(await hubRequests('owner',{...EMPTY_FILTERS,...filters},today))[0].daily.received;
  assert.equal((await series({}))[29],3);
  assert.equal((await series({property_id:pa}))[29],1);
  assert.equal((await series({state_code:'SP'}))[29],0);
  const [scoped]=await hubRequests('owner',{...EMPTY_FILTERS,property_id:pa},today);
  assert.equal(scoped.monthly.received[11],1);
});

test('realizações usam somente a data do serviço, imóvel ativo e escopo vigente', async () => {
  report({performed_on:'2026-01-02', due_on:today, due_confirmed:1});
  report({performed_on:'2026-02-30'});
  report({performed_on:'2027-01-01'});
  report({archived_at:today});
  report({state_code:'MG'});
  report({worksite_id:null});
  report({scope_version:1});
  report(linked(mg));
  sqlite.prepare('UPDATE properties SET archived_at=? WHERE id=?').run(today,mg);
  assert.deepEqual(await read(), [day({date:'2026-01-02', reports:1})]);
  sqlite.prepare("UPDATE properties SET state_code='MG' WHERE id=?").run(pa);
  sqlite.prepare("UPDATE properties SET state_code='PA' WHERE id=?").run(pa);
  assert.deepEqual(await read(), []);
});

test('cada série respeita proprietário, estado, imóvel, centro e empresa', async () => {
  for (const property of [pa,mg]) {
    air({equipment_id:property});
    cleaning({location_id:property});
    order({property_id:property});
    intake({...linked(property), assigned_at:today});
    report(linked(property));
  }
  assert.deepEqual(await read({}, 'other'), []);
  assert.deepEqual(await read(), [day({air:2, cleaning:2, orders:2, requests:2, reports:2})]);
  for (const filter of [{state_code:'PA'}, {worksite_id:center}, {client_id:client}, {property_id:pa}, {client_id:'__none__'}]) {
    assert.deepEqual(await read(filter), [day({air:1, cleaning:1, orders:1, requests:1, reports:1})]);
  }
});

test('o perfil regional depende do imóvel atual, da origem do registro e da autorização vigente', async () => {
  const user = 'supabase:'+randomUUID(), email = 'operator@example.test';
  insert('app_members', {user_id:user, email, display_name:'QA', role:'maintenance_lead', status:'active', requested_at:today});
  air();
  cleaning();
  order();
  order({property_id:mg});
  intake();
  intake({...linked(pa), assigned_at:today});
  intake({...linked(mg), assigned_at:today});
  report(linked(pa));
  report(linked(mg));
  const request = new Request('https://example.test/api/hub', {headers:{
    'oai-authenticated-user-id':user, 'oai-authenticated-user-email':email,
  }});
  await require('./fixtures/worksite.cjs').scoped(sqlite,center,runWithRegionalAccess,request,d1,async () => {
    assert.deepEqual(await read(), [day({air:1, cleaning:1, orders:1, requests:1, reports:1})]);
    const receipts=async ()=>(await hubRequests('owner',EMPTY_FILTERS,today))[0].daily.received;
    assert.equal((await receipts())[29],1);
    sqlite.prepare("UPDATE properties SET state_code='PA',worksite_id=? WHERE id=?").run(center,mg);
    assert.deepEqual(await read({property_id:mg}), []);
    sqlite.prepare("UPDATE properties SET state_code='MG' WHERE id=?").run(pa);
    assert.deepEqual(await read(), []);
    order({property_id:mg});
    const current = {...linked(mg), state_code:'PA', worksite_id:center, scope_version:1};
    report(current);
    intake({...current, assigned_at:today});
    assert.deepEqual(await read(), [day({orders:1, requests:1, reports:1})]);
    sqlite.prepare("UPDATE app_members SET status='revoked' WHERE user_id=?").run(user);
    assert.deepEqual(await read(), []);
    assert.deepEqual(await receipts(),Array(30).fill(0));
  });
});

test('uma falha isolada da série não remove as outras informações do painel', async () => {
  const first = await hubData('owner');
  assert.deepEqual(first.activity, []);
  const prepare = d1.prepare;
  try {
    d1.prepare = sql => {
      if (sql.includes('sum(air) AS air')) throw Error('Unavailable');
      return prepare(sql);
    };
    const summary = await hubData('owner');
    assert.equal(summary.activity, null);
    assert.deepEqual(summary.counts, first.counts);
  } finally { d1.prepare = prepare; }
});
