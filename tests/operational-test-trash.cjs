// The route and its SQL run against migrated, isolated SQLite. No live service or credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const {DatabaseSync} = require('node:sqlite'), {randomUUID: uuid} = require('node:crypto');
const root = path.resolve(__dirname, '..'), sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');
for (const file of fs.readdirSync(path.join(root,'drizzle')).filter(f => /^\d{4}.*\.sql$/.test(f)).sort()) {
  sql.exec(fs.readFileSync(path.join(root,'drizzle',file),'utf8'));
}
const run = (q,...args) => sql.prepare(q).run(...args);
const get = (q,...args) => sql.prepare(q).get(...args);
const insert = (table,values) => run('INSERT INTO '+table+' ('+Object.keys(values).join(',')+') VALUES ('+
  Object.keys(values).map(() => '?').join(',')+')', ...Object.values(values));
const owner = 'trash-suite-owner', other = 'trash-suite-other', time = '2026-05-03T09:00:00.000Z';
const origin = 'https://unit.example', base = origin+'/api/operational-test-trash';
let actor = null, regional = false, beforeWrite;
class Statement {
  constructor(q,args=[]) { this.q=q; this.args=args; }
  bind(...args) { return new Statement(this.q,args); }
  async all() { return {results:sql.prepare(this.q).all(...this.args)}; }
  async first() { return get(this.q,...this.args) || null; }
  async run() {
    const hook=beforeWrite;
    beforeWrite=undefined;
    if (hook) hook();
    return {meta:run(this.q,...this.args)};
  }
}
const env={DB:{prepare:q=>new Statement(q)}};
const cache=new Map();
function load(file) {
  const name=path.resolve(root,file);
  if(cache.has(name)) return cache.get(name).exports;
  const mod={exports:{}};
  cache.set(name,mod);
  const js=ts.transpileModule(fs.readFileSync(name,'utf8'), {
    fileName:name, compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}
  }).outputText;
  const req=id=>{
    if(id==='cloudflare:workers') return {env};
    if(id==='next/navigation') return {};
    if(id.endsWith('/owner-access')) return {SITE_OWNER_ID:owner};
    if(id.endsWith('/app/chatgpt-auth')) return {getChatGPTUser:async()=>actor};
    if(!id.startsWith('.')) return require(id);
    const resolved=path.resolve(path.dirname(name),id);
    if(resolved.endsWith('.json')) return JSON.parse(fs.readFileSync(resolved,'utf8'));
    return load(resolved+'.ts');
  };
  new Function('require','module','exports',js)(req,mod,mod.exports);
  return mod.exports;
}
const region=load('lib/regional-access.ts');
region.isRegionalRequest=()=>regional;
const api=load('app/api/operational-test-trash/route.ts'), access=load('lib/app-access.ts');
const {withIntegration}=load('lib/integration-context.ts');
const {intakeList,intakeDetail}=load('lib/request-intake-management.ts');
const {hubRequests}=load('lib/hub-requests.ts');
const {activeMaintenance,activeNotice,regionalVisibility}=load('lib/operational-visibility.ts');

function member(role) {
  const userId='supabase:'+uuid(), email=role+'@unit.example';
  insert('app_members',{user_id:userId,email,display_name:role,role,status:'active',requested_at:time,revision:3});
  return {userId,email,passwordSession:true,passwordSessionRevision:3,displayName:role,fullName:role};
}
const admin=member('admin'), operator=member('general_manager');
const property=uuid(), equipment=uuid(), order=uuid();
insert('properties',{id:property,owner_id:owner,name:'Unit',address:'Unit',created_at:time});
insert('equipment',{id:equipment,owner_id:owner,property_id:property,name:'Unit',location:'Unit',created_at:time});
insert('work_orders',{id:order,owner_id:owner,property_id:property,property_name:'Unit',address:'Unit',description:'Unit',
  responsible:'Unit',priority:'normal',status:'open',opened_on:'2026-05-03',last_event_id:uuid(),created_by:owner,
  created_at:time,updated_at:time,updated_by:owner});
function maintenance(test=1) {
  const id=uuid();
  insert('maintenance',{id,owner_id:owner,equipment_id:equipment,service_date:'2026-05-03',service_time:'08:12',
    responsible:'Unit',notes:'teste de pressão',checklist:'[]',created_at:time,photo_count:0,request_id:uuid(),revision:2,is_test:test});
  return id;
}
// Exercise literal limits in the hosted SQL dialect as well as local SQLite.
assert.doesNotMatch(fs.readFileSync('lib/operational-test-trash.ts','utf8'),/\bLIKE\s+'[^']{42,}'/i);
function intake(fields={},overrides={}) {
  const id=uuid();
  insert('request_intakes',{id,owner_id:owner,kind:'maintenance',protocol:'UNIT-'+id,received_at:time,status:'received',
    revision:2,values_json:JSON.stringify({name:'Teste Mobiliza',location:'Teste • local fictício',...fields}),
    last_event_id:uuid(),request_id:uuid(),request_fingerprint:uuid(),...overrides});
  return id;
}
function notice(id,status) {
  insert('request_notices',{id:uuid(),owner_id:owner,source:'intake',source_id:id,protocol:'UNIT-'+id,event:'received',
    event_key:uuid(),target:'requester',requester_jid:'unit',body:'Unit',status,created_at:time});
}
const del=(id,type='request_intake')=>({action:'delete',type,id,revision:2,confirmed:true,expectedDeletedAt:null});
async function post(body,status,source=origin) {
  const res=await api.POST(new Request(base,{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json',origin:source}}));
  assert.match(res.headers.get('cache-control'),/no-store/);
  const result=await res.json();
  assert.equal(res.status,status,JSON.stringify({body,status:res.status,result}));
  if(status===200) assert.deepEqual(result,{ok:true});
}
async function list() {
  const res=await api.GET();
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  return (await res.json()).items;
}
const count=t=>get('SELECT COUNT(*) n FROM '+t).n;
const record=id=>get('SELECT * FROM archived_operational_tests WHERE item_id=?',id);
const restore=body=>({...body,action:'restore',expectedDeletedAt:record(body.id).deleted_at});

(async()=>{
  const purchase=intake({name:'  Simulação Mobíliza ',location:'Simulação em local ficticio',needed_on:'2026-05-03'},{kind:'purchase'});
  const test=maintenance(), real=maintenance(0), request=del(purchase), service=del(test,'maintenance');
  const foreign=intake({},{owner_id:other});
  const genuine=intake({name:'Equipe',description:'teste de pressão na tubulação'});
  const ambiguous=intake({location:'Unidade em teste'});
  const approved=intake({},{kind:'purchase',status:'approved'});
  const linked=intake({},{linked_order_id:order,status:'closed'});
  const queued=intake(), sending=intake(), cycle=maintenance(), reviewed=maintenance();
  notice(queued,'queued');notice(sending,'sending');notice(purchase,'sent');
  insert('maintenance_schedule',{equipment_id:equipment,owner_id:owner,equipment_name:'Unit',property_name:'Unit',
    address:'Unit',location:'Unit',cycle_id:cycle,updated_at:time});
  insert('service_reviews',{id:uuid(),owner_id:owner,item_type:'maintenance',item_id:reviewed,source_revision:2,
    decision:'approved',actor_name:'Unit',actor_user_id:owner,last_event_id:uuid(),updated_at:time});
  const accepted=maintenance(), attribution=uuid();
  insert('service_attributions',{id:attribution,owner_id:owner,entity_type:'maintenance',entity_id:accepted,
    act_kind:'execution',source_revision:2,executor_name:'Unit',principal_kind:'operator',actor_name:'Unit',created_at:time});
  insert('execution_acceptances',{id:uuid(),owner_id:owner,attribution_id:attribution,entity_type:'maintenance',entity_id:accepted,
    act_kind:'execution',source_revision:2,source_digest:'unit',actor_kind:'operator',actor_name:'Unit',accepted_at:time,
    statement_version:'1',statement_text:'Unit',signature_object_key:'unit',signature_content_type:'image/png',signature_size:3,
    signature_sha256:'unit',request_id:uuid(),request_fingerprint:uuid()});
  insert('photos',{id:uuid(),owner_id:owner,maintenance_id:test,object_key:'unit',content_type:'image/jpeg',size:3,position:1});
  insert('request_intake_events',{id:uuid(),owner_id:owner,intake_id:purchase,revision:2,action:'received',after_status:'received',
    actor_name:'Unit',request_id:uuid(),request_fingerprint:uuid(),created_at:time});

  for (actor of [null,operator,{...admin,passwordSessionRevision:2}]) {
    assert.equal((await api.GET()).status,403);
    await post(request,403);
  }
  actor=admin;
  regional=true;
  assert.equal((await api.GET()).status,403);
  await post(service,403);
  regional=false;
  await withIntegration({id:uuid(),ownerId:owner,permission:'write',name:'Unit'},async()=>{
    assert.equal((await api.GET()).status,403);
    await post(request,403);
  });
  await post(request,403,'https://other.example');
  for (const change of [{confirmed:false},{confirmed:'true'},{id:'invalid'},{revision:-1},{revision:1.2},
    {action:'purge'},{type:'equipment'},{expectedDeletedAt:time},{action:'restore'}]) await post({...request,...change},400);
  await post({...request,revision:1},409);
  beforeWrite=()=>run("UPDATE app_members SET status='revoked' WHERE user_id=?",admin.userId);
  await post(request,409);
  run("UPDATE app_members SET status='active' WHERE user_id=?",admin.userId);
  assert.equal(count('archived_operational_tests'),0);
  console.log('PASS trash: admin only, same origin, confirmation, input validation and atomic access check');

  const items=await list(), item=id=>items.find(x=>x.id===id);
  for(const id of [real,foreign,genuine,ambiguous]) {
    assert.equal(item(id),undefined);
    await post(del(id,id===real?'maintenance':'request_intake'),409);
  }
  for(const id of [approved,linked,queued,sending,cycle,reviewed,accepted]) {
    assert.equal(item(id).canDelete,false);
    await post(del(id,item(id).type),409);
  }
  for(const id of [test,purchase]) assert.equal(item(id).canDelete,true);
  const racing=intake();
  beforeWrite=()=>notice(racing,'queued');
  await post(del(racing),409);
  assert.equal(count('archived_operational_tests'),0);
  console.log('PASS trash: genuine records, other owner, approvals, links, acceptances, reviews, schedules and in-flight notices protected');

  const op=await access.getAdministrator();
  const totals=async()=> (await hubRequests(owner,{},'2026-05-03')).find(r=>r.kind==='purchase');
  const listed=async()=> (await intakeList(op,new URLSearchParams())).requests.some(r=>r.id===purchase);
  const snapshot=()=>['request_intakes','request_intake_events','request_notices','whatsapp_outbox','equipment','maintenance','photos']
    .map(t=>sql.prepare('SELECT * FROM '+t+' ORDER BY id').all());
  const before=snapshot();
  assert.equal(await listed(),true);
  assert.equal((await totals()).total,2);
  assert.equal((await totals()).due_today,1);
  await post(request,200);
  await post(request,409);
  assert.equal(record(purchase).deleted_by,admin.userId);
  assert.equal((await list()).find(x=>x.id===purchase).deletedAt,record(purchase).deleted_at);
  assert.equal(await listed(),false);
  await assert.rejects(intakeDetail(op,purchase),e=>e.status===404);
  const after=await totals();
  assert.equal(after.total,1);
  assert.equal(after.due_today,0);
  assert.equal(after.statuses.approved,1);
  assert.equal(get('SELECT count(*) n FROM request_notices n WHERE '+activeNotice('n')).n,3);
  assert.equal(get('SELECT count(*) n FROM request_intakes t WHERE t.id=? AND '+regionalVisibility('request_intake'),purchase).n,0);
  await post(service,200);
  await post(service,409);
  assert.equal(count('archived_operational_tests'),2);
  assert.equal(get('SELECT count(*) n FROM maintenance m WHERE '+activeMaintenance('m')).n,count('maintenance')-1);
  assert.equal(get('SELECT count(*) n FROM photos WHERE '+activeMaintenance('photos','maintenance_id')).n,0);
  assert.deepEqual(snapshot(),before);
  console.log('PASS trash: dashboard, deadline, inbox, detail, photos, regional query and notice visibility, no side effects');

  const undo=restore(request), undoService=restore(service);
  await post({...undo,expectedDeletedAt:time},409);
  await post({...undo,revision:1},409);
  actor=operator;
  await post(undo,403);
  actor=admin;
  await post(undo,200);
  await post(undo,409);
  await post(undoService,200);
  assert.equal(count('archived_operational_tests'),0);
  assert.equal(await listed(),true);
  assert.equal((await totals()).total,2);
  assert.equal((await totals()).due_today,1);
  assert.equal(get('SELECT count(*) n FROM photos WHERE '+activeMaintenance('photos','maintenance_id')).n,1);
  assert.deepEqual(snapshot(),before);
  await post(service,200);
  const stale=restore(service);
  run("UPDATE maintenance SET revision=revision+1 WHERE id=?",test);
  await post(stale,409);
  assert.equal(record(test).revision,2);
  console.log('PASS trash: restoration requires exact deletion stamp and revision, retries never duplicate or enqueue');
  for(const [note,valid] of [
    ['Teste end-to-end do ramo de localização da Ninna v2 (Haversine): teste',true],
    ['Pedido de teste da atendente NiNa v2 — verificado. Teste autorizado.',true],
    ['Pedido de teste da atendente Ninna v2 — verificado. Teste autorizado.',true],
    ['Teste automatizado do atendimento WhatsApp (Ninna v2) com protocolo',true],
    ['Teste de pressão e inspeção de rotina',false],
    ['Pedido de teste da atendente Ninna v2 sem autorização',false],
  ]){
    const event=uuid(),pilot=intake({name:'Atendimento',location:'Local',description:'teste'},{status:'closed',last_event_id:event});
    insert('request_intake_events',{id:event,owner_id:owner,intake_id:pilot,revision:2,action:'close',after_status:'closed',
      note,actor_user_id:owner,actor_name:'Unit',request_id:uuid(),request_fingerprint:uuid(),created_at:time});
    await post(del(pilot),valid?200:409);
    assert.equal(!!record(pilot),valid);
    if(valid)await post(restore(del(pilot)),200);
  }
  console.log('PASS trash: operator-verified Ninna closures only, ordinary service tests preserved');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>sql.close());
