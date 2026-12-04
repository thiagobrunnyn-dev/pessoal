// Real isolated PostgreSQL via PGlite. Every synthetic scenario rolls back.
// PGlite serializes commands in one backend; this exercises overlapping claims
// and the unique single-flight constraint, not a multi-session lock benchmark.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {pathToFileURL} = require('node:url');
let modulePath = process.env.PGLITE_MODULE;
if (!modulePath) {try {modulePath = require.resolve('@electric-sql/pglite');} catch {console.log('SKIP n8n-legacy-sql: configure PGLITE_MODULE to run isolated PostgreSQL checks'); process.exit(0);}}
const root = path.resolve(__dirname, '..'), cases = [];
const test = (name, run) => cases.push([name, run]);
let db, sequence = 0;
const query = async (sql, values = []) => (await db.query(sql, values)).rows;
const scalar = async (sql, values = []) => (await query(sql, values))[0];
const unique = prefix => prefix + '-' + (++sequence);
async function rpc(name, args) {
  await db.exec('SAVEPOINT rpc_call; SET LOCAL ROLE service_role');
  try {
    const values = args.map(x => x && typeof x === 'object' ? JSON.stringify(x) : x);
    const result = (await scalar(`SELECT public.${name}(${values.map((_, i) => '$' + (i + 1)).join(',')}) AS value`, values)).value;
    await db.exec('RESET ROLE; RELEASE SAVEPOINT rpc_call'); return result;
  } catch (error) {await db.exec('ROLLBACK TO SAVEPOINT rpc_call; RESET ROLE; RELEASE SAVEPOINT rpc_call'); throw error;}
}
async function connection(owner) {await query('INSERT INTO app.omie_connections(owner_id,company_code,daily_limit) VALUES($1,$2,80)', [owner, 'synthetic-company']);}
async function catalog(owner, kind = 'partners', payload = null) {
  await connection(owner);
  const sync = unique('sync'), job = unique('job');
  await query('INSERT INTO app.omie_syncs(id,owner_id,kind) VALUES($1,$2,$3)', [sync, owner, kind]);
  const p = payload || {path: 'geral/clientes', call: 'ListarClientes', param: [{pagina: 1, registros_por_pagina: 50}]};
  await query('INSERT INTO app.omie_jobs(id,owner_id,kind,sync_id,payload,fingerprint) VALUES($1,$2,$3,$4,$5,$6)', [job, owner, 'catalog', sync, JSON.stringify(p), 'synthetic-fingerprint']);
  return {sync, job};
}
const page = (number = 1, pages = 1) => ({pagina: number, total_de_paginas: pages, total_de_registros: pages, clientes_cadastro: [{codigo_cliente_omie: number, nome_fantasia: 'Cliente QA ' + number, razao_social: 'Empresa sintética', cnpj_cpf: 'SYNTHETIC', cidade: 'Cidade QA', estado: 'QA', tags: [], inativo: 'N'}]});
async function laundry(owner, {consent = true, profileOwner = owner, status = 'queued', kind = 'rol'} = {}) {
  const point = unique('point'), profile = unique('profile'), rol = unique('rol'), event = `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
  await query('INSERT INTO app.laundry_points(id,owner_id,property_id,client_id,cost_center_id,name,address,city,destination,token) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [point, owner, 'synthetic-property', 'synthetic-client', 'synthetic-center', 'Ponto QA', 'Endereço sintético', 'Cidade QA', 'Destino QA', unique('synthetic-token')]);
  await query('INSERT INTO app.laundry_profiles(id,owner_id,user_id,client_id,point_id,registration,name,job,room,whatsapp,republic,consent) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [profile, profileOwner, unique('synthetic-user'), 'synthetic-client', point, unique('QA'), 'Pessoa sintética', 'Função QA', 'QA', '5591999999999', 'República QA', consent]);
  await query('INSERT INTO app.laundry_rols(id,owner_id,profile_id,point_id,protocol,week_start,snapshot,items) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [rol, owner, profile, point, unique('PROTOCOL-QA'), '2026-12-01', JSON.stringify({name: 'Pessoa sintética'}), JSON.stringify({camisetas: 2})]);
  await query('INSERT INTO app.laundry_outbox(id,rol_id,kind,payload,status) VALUES($1,$2,$3,$4,$5)', [event, rol, kind, JSON.stringify({whatsapp: '5591999999999'}), status]);
  return {event, rol, profile};
}
async function requestMessage(owner, status) {
  const invitation = unique('invitation'), event = `10000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
  await query('INSERT INTO app.request_invitations(id,owner_id) VALUES($1,$2)', [invitation, owner]);
  await query('INSERT INTO app.request_message_outbox(id,invitation_id,kind,status) VALUES($1,$2,$3,$4)', [event, invitation, 'invitation', status]);
  return event;
}

test('RPCs são invoker, negadas a anon/authenticated e executáveis só pelo serviço', async () => {
  const rows = await query("SELECT p.proname,p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') AS anon,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,has_function_privilege('service_role',p.oid,'EXECUTE') AS service FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'mobiliza_%'");
  assert.equal(rows.length, 6); rows.forEach(x => assert.deepEqual([x.prosecdef,x.anon,x.authenticated,x.service], [false,false,false,true]));
  assert.equal((await scalar("SELECT has_schema_privilege('anon','app','USAGE') AS value")).value, false);
});
test('duas reservas sobrepostas entregam só um job; single-flight impede um segundo envio', async () => {
  const owner = unique('owner'); await catalog(owner);
  await db.exec('SET LOCAL ROLE service_role');
  const results = await Promise.all([query('SELECT public.mobiliza_omie_claim($1) AS value', [owner]), query('SELECT public.mobiliza_omie_claim($1) AS value', [owner])]);
  await db.exec('RESET ROLE');
  assert.equal(results.filter(x => x[0].value.job).length, 1);
  assert.equal((await scalar("SELECT count(*)::int AS value FROM app.omie_jobs WHERE owner_id=$1 AND status='sending'", [owner])).value, 1);
});
test('reserva respeita proprietário e limites sem consumir trabalho', async () => {
  const owner = unique('owner'); await catalog(owner);
  assert.deepEqual(await rpc('mobiliza_omie_claim', ['unrelated-owner']), {job: null});
  await query('UPDATE app.omie_connections SET daily_calls=daily_limit WHERE owner_id=$1', [owner]);
  assert.deepEqual(await rpc('mobiliza_omie_claim', [owner]), {job: null});
  assert.equal((await scalar('SELECT status FROM app.omie_jobs WHERE owner_id=$1', [owner])).status, 'queued');
});
test('job sem paginação vira revisão e não impede próximo catálogo válido',async()=>{
  const owner=unique('owner'), bad=await catalog(owner,'partners',{path:'geral/clientes',call:'ListarClientes',param:[{}]});
  const sync=unique('sync'),job=unique('next-job');await query('INSERT INTO app.omie_syncs(id,owner_id,kind) VALUES($1,$2,$3)',[sync,owner,'products']);
  await query('INSERT INTO app.omie_jobs(id,owner_id,kind,sync_id,payload,fingerprint) VALUES($1,$2,$3,$4,$5,$6)',[job,owner,'catalog',sync,JSON.stringify({path:'geral/produtos',call:'ListarProdutos',param:[{pagina:1,registros_por_pagina:50}]}),'synthetic']);
  assert.deepEqual(await rpc('mobiliza_omie_claim',[owner]),{job:null,error:'invalid_job',review_required:true});
  assert.equal((await scalar('SELECT status FROM app.omie_jobs WHERE id=$1',[bad.job])).status,'error');
  assert.equal((await rpc('mobiliza_omie_claim',[owner])).job.id,job);
});
test('compra uncertain ou synced nunca é enviada como uma nova inclusão',async()=>{
  for(const status of ['uncertain','synced']){
    const owner=unique('owner'),order=unique('order'),job=unique('job'),code=unique('integration');await connection(owner);
    const payload={path:'produtos/pedidocompra',call:'IncluirPedCompra',param:[{cabecalho_incluir:{cCodIntPed:code}}]};
    await query('INSERT INTO app.omie_orders(id,owner_id,intake_id,intake_revision,integration_code,company_code,payload,reviewed,actor_id,actor_name,actor_guard,status) VALUES($1,$2,$3,0,$4,$5,$6,$7,$8,$9,$10,$11)',[order,owner,'synthetic-intake',code,'synthetic-company',JSON.stringify(payload.param[0]),'{}','synthetic-actor','Ator QA','{}',status]);
    await query('INSERT INTO app.omie_jobs(id,owner_id,kind,order_id,payload,fingerprint) VALUES($1,$2,$3,$4,$5,$6)',[job,owner,'create',order,JSON.stringify(payload),'synthetic']);
    assert.equal((await rpc('mobiliza_omie_claim',[owner])).error,'invalid_job');
    assert.equal((await scalar('SELECT status FROM app.omie_orders WHERE id=$1',[order])).status,status);
  }
});
test('confirmação de compra exige ID inteiro positivo; ID grande precisa ser string exata',async()=>{
  for(const [providerId,expected] of [[false,'uncertain'],[{},'uncertain'],[0,'uncertain'],[-1,'uncertain'],[1.5,'uncertain'],['1e3','uncertain'],[9007199254740992,'uncertain'],['9999999999999999999999999999999','uncertain'],[42,'done'],['900719925474099312345','done']]){
    const owner=unique('owner'),order=unique('order'),jobId=unique('job'),code=unique('integration');await connection(owner);
    const payload={path:'produtos/pedidocompra',call:'IncluirPedCompra',param:[{cabecalho_incluir:{cCodIntPed:code}}]};
    await query('INSERT INTO app.omie_orders(id,owner_id,intake_id,intake_revision,integration_code,company_code,payload,reviewed,actor_id,actor_name,actor_guard,status) VALUES($1,$2,$3,0,$4,$5,$6,$7,$8,$9,$10,$11)',[order,owner,'synthetic-intake',code,'synthetic-company',JSON.stringify(payload.param[0]),'{}','synthetic-actor','Ator QA','{}','queued']);
    await query('INSERT INTO app.omie_jobs(id,owner_id,kind,order_id,payload,fingerprint) VALUES($1,$2,$3,$4,$5,$6)',[jobId,owner,'create',order,JSON.stringify(payload),'synthetic']);
    const {job}=await rpc('mobiliza_omie_claim',[owner]);const result=await rpc('mobiliza_omie_complete',[owner,job.id,job.lease,200,0,{nCodPed:providerId,cCodIntPed:code,cCodStatus:'0',cNumero:'QA'}]);assert.equal(result.status,expected);
    const saved=await scalar('SELECT status,omie_id FROM app.omie_orders WHERE id=$1',[order]);assert.equal(saved.status,expected==='done'?'synced':'uncertain');assert.equal(saved.omie_id,expected==='done'?String(providerId):null);
  }
});
test('catálogos empresa/categoria mantêm os indicadores de inatividade do provedor',async()=>{
  for(const [kind,path,call,key,row] of [
    ['company','geral/empresas','ListarEmpresas','empresas_cadastro',{codigo_empresa:1,nome_fantasia:'Empresa QA',cnpj:'SYNTHETIC',inativa:'S'}],
    ['categories','geral/categorias','ListarCategorias','categoria_cadastro',{codigo:'QA',descricao:'Categoria QA',conta_inativa:'S'}],
  ]){
    const owner=unique('owner'),{sync}=await catalog(owner,kind,{path,call,param:[{pagina:1,registros_por_pagina:50}]});const {job}=await rpc('mobiliza_omie_claim',[owner]);
    const response={pagina:1,total_de_paginas:1,total_de_registros:1,[key]:[row]};assert.equal((await rpc('mobiliza_omie_complete',[owner,job.id,job.lease,200,0,response])).status,'done');
    assert.equal((await scalar('SELECT active FROM app.omie_catalog WHERE sync_id=$1',[sync])).active,false);
  }
});
test('produtos, estoque, departamentos e parcelas seguem respostas oficiais normalizadas',async()=>{
  // Official transport schemas: app.omie.com.br/api/v1/geral/{produtos,departamentos,parcelas}/ and estoque/consulta/.
  const samples=[
    ['products','geral/produtos','ListarProdutos','produto_servico_cadastro',{codigo_produto:9,descricao:'Produto QA',codigo:'SKU-QA',unidade:'UN',inativo:'N'},'9','sku','SKU-QA'],
    ['stock','estoque/consulta','ListarPosEstoque','produtos',{nCodProd:9,cDescricao:'Produto QA',cCodigo:'SKU-QA',codigo_local_estoque:3,nSaldo:4,estoque_minimo:1,reservado:2},'9:3','balance',4],
    ['departments','geral/departamentos','ListarDepartamentos','departamentos',{codigo:'QA-DEP',descricao:'Departamento QA',inativo:'N'},'QA-DEP',null,null],
    ['terms','geral/parcelas','ListarParcelas','cadastros',{nCodigo:'001',cDescricao:'Parcela QA',nParcelas:1},'001','installments',1],
  ];
  for(const [kind,path,call,key,row,id,dataKey,dataValue] of samples){
    const owner=unique('owner'),stock=kind==='stock',param=stock?{nPagina:1,nRegPorPagina:50,dDataPosicao:'03/12/2026'}:{pagina:1,registros_por_pagina:50};
    const {sync}=await catalog(owner,kind,{path,call,param:[param]}),{job}=await rpc('mobiliza_omie_claim',[owner]);
    const response=stock?{nPagina:1,nTotPaginas:1,nTotRegistros:1,dDataPosicao:'03/12/2026',[key]:[row]}:{pagina:1,total_de_paginas:1,total_de_registros:1,[key]:[row]};
    assert.equal((await rpc('mobiliza_omie_complete',[owner,job.id,job.lease,200,0,response])).status,'done');
    const saved=await scalar('SELECT external_id,active,data FROM app.omie_catalog WHERE sync_id=$1',[sync]);assert.equal(saved.external_id,id);assert.equal(saved.active,true);if(dataKey)assert.equal(saved.data[dataKey],dataValue);
  }
});
test('complete real insere catálogo e página seguinte uma vez, sem concluir sync cedo', async () => {
  const owner = unique('owner'), {sync} = await catalog(owner);
  const {job} = await rpc('mobiliza_omie_claim', [owner]);
  assert.deepEqual(await rpc('mobiliza_omie_complete', [owner, job.id, job.lease, 200, 0, page(1,2)]), {status: 'done'});
  assert.equal((await scalar('SELECT status FROM app.omie_syncs WHERE id=$1', [sync])).status, 'running');
  assert.equal((await scalar('SELECT count(*)::int AS value FROM app.omie_catalog WHERE sync_id=$1', [sync])).value, 1);
  const again = await rpc('mobiliza_omie_complete', [owner, job.id, job.lease, 200, 0, page(1,2)]); assert.equal(again.duplicate, true);
  assert.equal((await scalar('SELECT count(*)::int AS value FROM app.omie_jobs WHERE owner_id=$1', [owner])).value, 2);
  await query("UPDATE app.omie_connections SET next_call_at=now()-interval '1 second' WHERE owner_id=$1", [owner]);
  const next = (await rpc('mobiliza_omie_claim', [owner])).job; assert.equal(next.param[0].pagina, 2);
  await rpc('mobiliza_omie_complete', [owner, next.id, next.lease, 200, 0, page(2,2)]);
  assert.equal((await scalar('SELECT status FROM app.omie_syncs WHERE id=$1', [sync])).status, 'done');
  assert.equal((await scalar('SELECT count(*)::int AS value FROM app.omie_catalog WHERE sync_id=$1', [sync])).value, 2);
});
test('owner/lease incorretos falham sem alterar catálogo ou status', async () => {
  const owner = unique('owner'); await catalog(owner); const {job} = await rpc('mobiliza_omie_claim', [owner]);
  await assert.rejects(rpc('mobiliza_omie_complete', ['other-owner', job.id, job.lease, 200, 0, page()]), /Unknown job or lease/);
  await assert.rejects(rpc('mobiliza_omie_complete', [owner, job.id, 'wrong-lease', 200, 0, page()]), /Unknown job or lease/);
  assert.equal((await scalar('SELECT status FROM app.omie_jobs WHERE id=$1', [job.id])).status, 'sending');
});
test('página inválida reverte todos os writes; resposta não vira sucesso silencioso', async () => {
  const owner = unique('owner'), {sync} = await catalog(owner); const {job} = await rpc('mobiliza_omie_claim', [owner]);
  assert.deepEqual(await rpc('mobiliza_omie_complete', [owner, job.id, job.lease, 200, 0, {...page(), pagina: 2}]), {status:'error',review_required:true});
  assert.equal((await scalar('SELECT count(*)::int AS value FROM app.omie_catalog WHERE sync_id=$1', [sync])).value, 0);
  assert.equal((await scalar('SELECT status FROM app.omie_jobs WHERE id=$1', [job.id])).status, 'error');
});
test('timeout é incerto, recebe duplicate idempotente e nunca volta à fila', async () => {
  const owner = unique('owner'); await catalog(owner); const {job} = await rpc('mobiliza_omie_claim', [owner]);
  assert.equal((await rpc('mobiliza_omie_complete', [owner, job.id, job.lease, 0, 0, null])).status, 'uncertain');
  assert.equal((await rpc('mobiliza_omie_complete', [owner, job.id, job.lease, 200, 0, page()])).duplicate, true);
  await query("UPDATE app.omie_connections SET next_call_at=now()-interval '1 second' WHERE owner_id=$1", [owner]);
  assert.deepEqual(await rpc('mobiliza_omie_claim', [owner]), {job: null});
});
test('reserva antiga em sending permanece bloqueada, sem replay automático', async () => {
  const owner = unique('owner'); await catalog(owner); const {job} = await rpc('mobiliza_omie_claim', [owner]);
  await query("UPDATE app.omie_jobs SET claimed_at=now()-interval '2 days' WHERE id=$1", [job.id]);
  await query("UPDATE app.omie_connections SET next_call_at=now()-interval '1 second' WHERE owner_id=$1", [owner]);
  assert.deepEqual(await rpc('mobiliza_omie_claim', [owner]), {job: null});
});
test('financeiro preserva retorno para revisão e não inventa ou sobrescreve totais', async () => {
  const owner = unique('owner'), run = unique('run'), id = unique('job'); await connection(owner);
  await query('INSERT INTO app.omie_cost_runs(id,owner_id,department_id,department_name,company_code,date_from,date_to,actor_id,actor_guard) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [run, owner, 'QA', 'Departamento QA', 'synthetic-company', '2026-12-01', '2026-12-02', 'synthetic-actor', '{}']);
  const payload = {path:'financas/mf',call:'ListarMovimentos',param:[{cTpLancamento:'CP',cNatureza:'P',cExibirDepartamentos:'S',nRegPorPagina:50,nPagina:1}]};
  await query('INSERT INTO app.omie_jobs(id,owner_id,kind,cost_run_id,payload,fingerprint) VALUES($1,$2,$3,$4,$5,$6)', [id,owner,'cost',run,JSON.stringify(payload),'synthetic']);
  const {job} = await rpc('mobiliza_omie_claim',[owner]); const response = {nPagina:1,nTotPaginas:1,nTotRegistros:0,movimentos:[]};
  assert.deepEqual(await rpc('mobiliza_omie_complete',[owner,job.id,job.lease,200,0,response]), {status:'error',review_required:true});
  const row = await scalar('SELECT status,progress FROM app.omie_cost_runs WHERE id=$1',[run]); assert.equal(row.status,'error'); assert.deepEqual(row.progress.CP.provider_response,response);
  assert.equal((await scalar('SELECT count(*)::int AS value FROM app.omie_cost_rows WHERE run_id=$1',[run])).value,0);
});
test('lavanderia exige consentimento, mesmo owner e contato vigente antes de reservar', async () => {
  const owner = unique('owner'), a = await laundry(owner,{consent:false}); assert.deepEqual(await rpc('mobiliza_laundry_claim',[owner]),{item:null});
  await query('UPDATE app.laundry_profiles SET consent=true,whatsapp=$1 WHERE id=$2',['5588999999999',a.profile]); assert.deepEqual(await rpc('mobiliza_laundry_claim',[owner]),{item:null});
  await query('UPDATE app.laundry_profiles SET whatsapp=$1,owner_id=$2 WHERE id=$3',['5591999999999','different-owner',a.profile]); assert.deepEqual(await rpc('mobiliza_laundry_claim',[owner]),{item:null});
  assert.equal((await scalar('SELECT status FROM app.laundry_outbox WHERE id=$1',[a.event])).status,'queued');
});
test('lavanderia claim/receipt real é idempotente; conflito não troca provedor', async () => {
  const owner = unique('owner'), a = await laundry(owner);
  assert.equal((await rpc('mobiliza_laundry_claim',[owner])).item.id,a.event); assert.deepEqual(await rpc('mobiliza_laundry_claim',[owner]),{item:null});
  await rpc('mobiliza_laundry_receipt',[owner,a.event,'provider-QA']); assert.equal((await rpc('mobiliza_laundry_receipt',[owner,a.event,'provider-QA'])).duplicate,true);
  await assert.rejects(rpc('mobiliza_laundry_receipt',[owner,a.event,'different-provider']),/Conflicting provider/);
  assert.equal((await scalar('SELECT provider_id FROM app.laundry_outbox WHERE id=$1',[a.event])).provider_id,'provider-QA');
});
test('lavanderia uncertain/failed não são recolocadas na fila; receipt vazio não prova envio', async () => {
  const owner = unique('owner'), a = await laundry(owner); await rpc('mobiliza_laundry_claim',[owner]);
  assert.equal((await rpc('mobiliza_laundry_receipt',[owner,a.event,''])).status,'uncertain'); assert.deepEqual(await rpc('mobiliza_laundry_claim',[owner]),{item:null});
  await rpc('mobiliza_laundry_receipt',[owner,a.event,'late-provider']); assert.equal((await scalar('SELECT status FROM app.laundry_outbox WHERE id=$1',[a.event])).status,'sent');
});
test('receipt legado de convite preserva auditoria, isola owner e não repete eventos', async () => {
  const owner=unique('owner'), event=await requestMessage(owner,'sending');
  assert.deepEqual(await rpc('mobiliza_request_receipt',['other-owner',event,'provider-QA']),{found:false});
  assert.deepEqual(await rpc('mobiliza_request_receipt',[owner,event,'provider-QA']),{found:true,status:'sent'});
  assert.equal((await rpc('mobiliza_request_receipt',[owner,event,'provider-QA'])).duplicate,true);
  assert.deepEqual(await rpc('mobiliza_request_receipt',[owner,event,'different-provider']),{found:true,status:'conflict'});
  assert.equal((await scalar('SELECT count(*)::int AS value FROM app.request_message_events WHERE message_id=$1',[event])).value,2);
});
test('receipt convite queued/failed não marca sent e recusa payload inválido', async () => {
  const owner=unique('owner'); for(const status of ['queued','failed']) {const event=await requestMessage(owner,status);assert.deepEqual(await rpc('mobiliza_request_receipt',[owner,event,'provider-QA']),{found:true,status:'conflict'});assert.equal((await scalar('SELECT status FROM app.request_message_outbox WHERE id=$1',[event])).status,status);}
  await assert.rejects(rpc('mobiliza_request_receipt',[owner,'not-uuid','provider-QA']),/Invalid receipt/);
});

(async () => {
  const {PGlite} = await import(pathToFileURL(modulePath).href); db = new PGlite(); let failed = 0;
  try {
    await db.exec(fs.readFileSync(path.join(root,'db/n8n-legacy-schema-fixture.sql'),'utf8'));
    await db.exec(fs.readFileSync(path.join(root,'db/n8n-legacy-rpc.sql'),'utf8'));
    for(const [name,run] of cases) {await db.exec('BEGIN');try {await run();console.log('PASS',name);}catch(error){failed++;console.error('FAIL',name,error.message);}finally{await db.exec('ROLLBACK');}}
    console.log(`${cases.length-failed}/${cases.length} PostgreSQL checks passed`); if(failed) process.exitCode=1;
  } finally {await db.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
