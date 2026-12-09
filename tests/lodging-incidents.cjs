// Exercises the real incident API and SQL on in-memory SQLite with synthetic data.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {randomUUID}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const root=path.resolve(__dirname,'..');
const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for(const file of fs.readdirSync(path.join(root,'drizzle')).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()){
  sqlite.exec(fs.readFileSync(path.join(root,'drizzle',file),'utf8'));
}
const owner='synthetic-incident-owner',stamp=new Date().toISOString(),property=randomUUID(),room=randomUUID(),worksite=randomUUID(),client=randomUUID(),ruleset=randomUUID();
const operator={ownerId:owner,actor:{userId:owner,email:'owner@example.test',displayName:'Synthetic owner',fullName:null},role:'owner',revision:1,title:'Synthetic owner'};
const clientActor={userId:'synthetic-incident-client',email:'client@example.test',displayName:'Synthetic client',fullName:null};
let actor=operator,clientAllowed=false,guardEnabled=true,beforeBatch=null,diagnostic=null;
const run=(sql,...args)=>sqlite.prepare(sql).run(...args);
const row=(sql,...args)=>sqlite.prepare(sql).get(...args);
const list=(sql,...args)=>sqlite.prepare(sql).all(...args);
function insert(table,record){
  const cols=Object.keys(record);
  run(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`,...Object.values(record));
}
insert('clients',{id:client,owner_id:owner,name:'Synthetic client company',request_id:randomUUID(),created_by:owner,created_at:stamp});
insert('cost_centers',{id:worksite,owner_id:owner,client_id:client,name:'Synthetic worksite',request_id:randomUUID(),created_by:owner,created_at:stamp});
insert('properties',{id:property,owner_id:owner,name:'Synthetic property',address:'Synthetic address',state_code:'PA',worksite_id:worksite,property_level:'technical',created_at:stamp});
insert('occupancy_rooms',{id:room,owner_id:owner,property_id:property,state_code:'PA',worksite_id:worksite,scope_version:0,name:'Synthetic room',name_key:'synthetic room',capacity:2,capacity_confirmed:1,last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-room',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});
const rules=[
  {id:'lock',item_key:'label:fechadura',label:'Fechadura',minimum:1,blocking:true},
  {id:'ornament',item_key:'label:enfeite',label:'Enfeite',minimum:1,blocking:false},
];
function addRuleset(id,version){
  insert('lodging_inventory_rulesets',{id,owner_id:owner,worksite_id:worksite,category:'technical',version,rules_json:JSON.stringify(rules),request_id:randomUUID(),request_fingerprint:'synthetic-ruleset',created_by:owner,created_at:stamp});
}
addRuleset(ruleset,1);
insert('lodging_inventory_rule_pins',{owner_id:owner,worksite_id:worksite,category:'technical',ruleset_id:ruleset,revision:1,requires_client_acceptance:1,updated_by:owner,updated_at:stamp});
const person=randomUUID();
insert('person_profiles',{id:person,owner_id:owner,directory:'guest',display_name:'Synthetic confidential guest',job_title:'Synthetic role',state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});
const stay=randomUUID();
insert('occupancy_stays',{id:stay,owner_id:owner,property_id:property,room_id:room,state_code:'PA',worksite_id:worksite,scope_version:0,room_name:'Synthetic room',slot_number:1,person_profile_id:person,person_name:'Synthetic confidential guest',person_title:'Synthetic role',entry_on:'2026-01-01',last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-stay',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});

const database={
  prepare(sql){return {
    bind(...args){return {args,sql,first:async()=>row(sql,...args)??null,all:async()=>({results:list(sql,...args)})};},
  };},
  async batch(statements){
    if(beforeBatch){const hook=beforeBatch;beforeBatch=null;hook();}
    sqlite.exec('BEGIN');
    try{
      const result=statements.map(({sql,args})=>({meta:run(sql,...args)}));
      sqlite.exec('COMMIT');return result;
    }catch(error){sqlite.exec('ROLLBACK');diagnostic=error;throw error;}
  },
};
const mocked={
  'lib/maintenance.ts':{db:()=>database,first:async(sql,...args)=>row(sql,...args)??null,all:async(sql,...args)=>list(sql,...args),noCache:{'Cache-Control':'no-store'},
    clean:(value,max=200)=>String(value??'').trim().slice(0,max),
    validDate:value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value},
  'lib/app-access.ts':{getOperator:async()=>actor,recheckOperator:async()=>{},canAdminister:op=>op.role==='owner'||op.role==='admin',
    operatorGuard:()=>({sql:guardEnabled?'1':'0',args:[]})},
  'lib/regional-access.ts':{isRegionalRequest:()=>false,forbidRegionalMove:()=>{}},
  'lib/lodging-client-access.ts':{getLodgingClientAccess:async id=>clientAllowed&&id===worksite?{actor:clientActor,ownerId:owner,worksiteId:worksite,grantRevision:1}:null,
    lodgingClientGuard:()=>({sql:'EXISTS(SELECT 1 FROM test_access WHERE permitted=1)',args:[]})},
};
sqlite.exec('CREATE TABLE test_access(permitted INTEGER); INSERT INTO test_access VALUES(1)');
const modules={};
function load(name){
  const key=path.relative(root,path.resolve(root,name)).replaceAll('\\','/');
  if(mocked[key])return mocked[key];
  if(modules[key])return modules[key].exports;
  const m={exports:{}};modules[key]=m;
  const code=ts.transpileModule(fs.readFileSync(path.join(root,key),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=id=>id.startsWith('.')?load(path.resolve(root,path.dirname(key),id)+(path.extname(id)?'':'.ts')):require(id);
  new Function('require','module','exports',code)(req,m,m.exports);
  return m.exports;
}
const api=load('app/api/lodging/incidents/route.ts');
const endpoint='https://fixture.example/api/lodging/incidents';
async function post(fields,status=200){
  diagnostic=null;
  const response=await api.POST(new Request(endpoint,{method:'POST',headers:{Origin:'https://fixture.example','Content-Type':'application/json'},body:JSON.stringify({confirmed:true,property_id:property,request_id:randomUUID(),...fields})}));
  const body=await response.json();
  assert.equal(response.status,status,diagnostic?.stack??JSON.stringify(body));
  return body;
}
async function read(){
  const response=await api.GET(new Request(endpoint+'?property_id='+property));
  const body=await response.json();
  assert.equal(response.status,200,JSON.stringify(body));
  return body;
}
const draft={action:'create',room_id:room,slot_numbers:[1],reason:'Fechadura não trava',responsible:'Responsável sintético',due_on:'2099-12-31',rule_id:'lock'};
function fixturePhoto(order,event,position){
  const id=randomUUID();
  insert('work_order_photos',{id,owner_id:owner,work_order_id:order,event_id:event,object_key:'synthetic/'+id,content_type:'image/png',size:1,position,uploaded_at:stamp});
  return id;
}

(async()=>{
  const requestId=randomUUID();
  const blocked=await post({...draft,request_id:requestId});
  assert.equal((await post({...draft,request_id:requestId})).alreadySaved,true);
  await post({...draft,request_id:requestId,reason:'Different reason'},409);
  assert.equal(row('SELECT count(*) n FROM lodging_incidents').n,1);
  assert.equal(row('SELECT count(*) n FROM work_orders').n,1);
  assert.equal(row('SELECT count(*) n FROM work_order_events').n,1);
  const block=await read();
  assert.deepEqual(block.incidents[0].slot_numbers,[1]);
  assert.equal(block.incidents[0].impedes,true);
  assert.equal(block.incidents[0].needs_relocation,true);
  assert.equal(block.incidents[0].needs_client_acceptance,true);
  assert.equal(block.incidents[0].ruleset_id,ruleset);
  assert.equal(block.incidents[0].rule_version,1);
  assert.equal(block.history[0].action,'create');
  assert.equal(block.history[0].reason,draft.reason);
  assert.equal(block.history[0].work_order_id,blocked.work_order_id);
  assert(!JSON.stringify(block).includes('Synthetic confidential guest'));
  assert.equal(row('SELECT exit_on FROM occupancy_stays WHERE id=?',stay).exit_on,null);
  console.log('PASS incidence links a real OS record, snapshots the rule and signals relocation without cancelling or duplicating');

  const comfort=await post({...draft,rule_id:'ornament',slot_numbers:null});
  const item=(await read()).incidents.find(i=>i.id===comfort.id);
  assert.equal(item.impedes,false);assert.equal(item.needs_relocation,false);assert.equal(item.slot_numbers,null);
  await post({...draft,rule_id:'another-version'},409);
  await post({...draft,slot_numbers:[3]},409);
  await post({...draft,slot_numbers:[1,1]},400);
  await post({...draft,work_order_id:blocked.work_order_id},409);
  const newRules=randomUUID();addRuleset(newRules,2);
  beforeBatch=()=>run('UPDATE lodging_inventory_rule_pins SET ruleset_id=?,revision=revision+1',newRules);
  await post({...draft,slot_numbers:[2]},409);
  assert.equal(row('SELECT count(*) n FROM work_orders').n,2);
  assert.equal(row('SELECT ruleset_id FROM lodging_incidents WHERE id=?',blocked.id).ruleset_id,ruleset);
  console.log('PASS non-blocking rules, slot limits, immutable rule version and no partial order when the pin changes');

  const futureGuest=randomUUID(),reservation=randomUUID();
  insert('person_profiles',{id:futureGuest,owner_id:owner,directory:'guest',display_name:'Future confidential guest',job_title:'',state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});
  insert('lodging_reservations',{id:reservation,owner_id:owner,person_profile_id:futureGuest,property_id:property,room_id:room,slot_number:2,state_code:'PA',worksite_id:worksite,scope_version:0,
    starts_on:'2099-12-29',ends_on:'2099-12-31',property_json:'{}',person_json:'{}',last_action:'reserve',last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-reservation',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});
  const futureBlock=await post({...draft,slot_numbers:[2]});
  const futureResult=await read();
  assert.equal(futureResult.incidents.find(i=>i.id===futureBlock.id).needs_relocation,true);
  assert.equal(row('SELECT status FROM lodging_reservations WHERE id=?',reservation).status,'reserved');
  assert(!JSON.stringify(futureResult).includes('Future confidential guest'));
  console.log('PASS a later reservation on a blocked slot is flagged privately and stays reserved');

  const orderEvent=row('SELECT id FROM work_order_events WHERE work_order_id=?',blocked.work_order_id).id;
  const otherEvent=row('SELECT id FROM work_order_events WHERE work_order_id=?',comfort.work_order_id).id;
  const before=fixturePhoto(blocked.work_order_id,orderEvent,1),after=fixturePhoto(blocked.work_order_id,orderEvent,2),wrongPhoto=fixturePhoto(comfort.work_order_id,otherEvent,1);
  const review={action:'review',incident_id:blocked.id,expected_revision:1,before_photo_id:before,after_photo_id:after,test_passed:true,test_result:'Fechadura passou no teste com a chave.',client_evidence_allowed:false};
  await post(review,409);
  run("UPDATE work_orders SET status='completed' WHERE id=?",blocked.work_order_id);
  assert.equal((await read()).incidents.find(i=>i.id===blocked.id).needs_relocation,true);
  await post({...review,test_passed:false},400);
  await post({...review,after_photo_id:wrongPhoto},409);
  actor={...operator,role:'operator'};
  await post(review,403);
  actor=operator;
  beforeBatch=()=>run("UPDATE work_orders SET status='in_progress' WHERE id=?",blocked.work_order_id);
  await post(review,409);
  assert.equal(row('SELECT reviewed_at FROM lodging_incidents WHERE id=?',blocked.id).reviewed_at,null);
  run("UPDATE work_orders SET status='completed' WHERE id=?",blocked.work_order_id);
  const reviewRequest={...review,request_id:randomUUID()};
  const confirmed=await post(reviewRequest);
  assert.equal(confirmed.revision,2);
  assert.equal((await post(reviewRequest)).alreadySaved,true);
  assert.equal((await read()).incidents.find(i=>i.id===blocked.id).needs_relocation,false);
  assert.equal((await read()).incidents.find(i=>i.id===blocked.id).client_accepted_at,null);
  const reviewHistory=(await read()).history.find(event=>event.incident_id===blocked.id&&event.action==='review');
  assert.equal(reviewHistory.reason,review.test_result);
  assert.equal(reviewHistory.work_order_id,blocked.work_order_id);
  assert.equal(row('SELECT exit_on FROM occupancy_stays WHERE id=?',stay).exit_on,null);
  console.log('PASS a finished OS never releases a vacancy before a separate authorized review with a passed test and scoped photos');

  const accept={action:'client_accept',incident_id:blocked.id,expected_revision:2,request_id:randomUUID()};
  await post(accept,404);
  actor=null;clientAllowed=true;
  beforeBatch=()=>run('UPDATE test_access SET permitted=0');
  await post(accept,404);
  run('UPDATE test_access SET permitted=1');
  const accepted=await post(accept);
  assert.equal(accepted.revision,3);
  assert.equal((await post(accept)).alreadySaved,true);
  assert.equal(row('SELECT client_accepted_by FROM lodging_incidents WHERE id=?',blocked.id).client_accepted_by,clientActor.userId);
  assert.deepEqual(list('SELECT action FROM lodging_incident_events WHERE incident_id=? ORDER BY revision',blocked.id).map(e=>e.action),['create','review','client_accept']);
  assert.deepEqual(list('PRAGMA foreign_key_check'),[]);
  console.log('PASS Milplan acceptance requires current worksite access, logs the client actor separately, and replays safely');
  sqlite.close();
})().catch(error=>{console.error(error);sqlite.close();process.exitCode=1;});
