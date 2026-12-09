// Tests projected client data and photo authorization against local SQLite and synthetic R2 bytes.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {randomUUID}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const root=path.resolve(__dirname,'..'),sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for(const file of fs.readdirSync(path.join(root,'drizzle')).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()){
  sqlite.exec(fs.readFileSync(path.join(root,'drizzle',file),'utf8'));
}
const owner='synthetic-client-report-owner',company=randomUUID(),worksite=randomUUID(),deniedWorksite=randomUUID(),property=randomUUID(),deniedProperty=randomUUID(),room=randomUUID(),unknownRoom=randomUUID(),stamp=new Date().toISOString();
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
const day=(shift)=>new Date(Date.parse(today+'T12:00:00Z')+shift*86400000).toISOString().slice(0,10);
const client={userId:'supabase:'+randomUUID(),displayName:'Synthetic client reviewer',fullName:null,email:'client@example.test',passwordSession:true,passwordSessionRevision:1};
const administrator={actor:{userId:owner},ownerId:owner,role:'owner',revision:0};
let actor=client,admin=false,fetchCalls=0,revokeDuringDownload=false;
const run=(sql,...args)=>sqlite.prepare(sql).run(...args);
const row=(sql,...args)=>sqlite.prepare(sql).get(...args);
const rows=(sql,...args)=>sqlite.prepare(sql).all(...args);
function insert(table,data){
  const cols=Object.keys(data);
  run(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`,...Object.values(data));
}
insert('clients',{id:company,owner_id:owner,name:'Synthetic organization',request_id:randomUUID(),created_by:owner,created_at:stamp});
for(const [id,name] of [[worksite,'Obra do cliente'],[deniedWorksite,'Outra obra privada']]){
  insert('cost_centers',{id,owner_id:owner,client_id:company,name,request_id:randomUUID(),created_by:owner,created_at:stamp});
}
insert('app_members',{user_id:client.userId,email:client.email,display_name:client.displayName,role:'lodging_client',status:'active',revision:1,requested_at:stamp});
insert('lodging_client_grants',{owner_id:owner,worksite_id:worksite,user_id:client.userId,revision:1,updated_at:stamp,updated_by:owner});
for(const [id,site,name] of [[property,worksite,'Imóvel da obra'],[deniedProperty,deniedWorksite,'Outro imóvel privado']]){
  insert('properties',{id,owner_id:owner,state_code:'PA',worksite_id:site,name,address:'UNSHARED_PRECISE_ADDRESS',created_at:stamp});
}
for(const [id,name,capacity] of [[room,'Quarto 1',4],[unknownRoom,'A confirmar',null]]){
  insert('occupancy_rooms',{id,owner_id:owner,property_id:property,state_code:'PA',worksite_id:worksite,scope_version:0,name,name_key:name,capacity,
    capacity_confirmed:Number(capacity!==null),last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-room',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});
}
const guests=Array.from({length:4},()=>randomUUID());
for(const id of guests)insert('person_profiles',{id,owner_id:owner,directory:'guest',display_name:'UNSHARED_GUEST',job_title:'UNSHARED_ROLE',private_contact:'UNSHARED_CONTACT',state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});
for(const [person,slot] of [[guests[0],1],[guests[1],4]]){
  insert('occupancy_stays',{id:randomUUID(),owner_id:owner,property_id:property,room_id:room,state_code:'PA',worksite_id:worksite,scope_version:0,room_name:'Quarto 1',slot_number:slot,
    person_profile_id:person,person_name:'UNSHARED_GUEST',person_title:'UNSHARED_ROLE',entry_on:today,last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-stay',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});
}
for(const [person,slot,starts,ends] of [[guests[2],2,today,day(1)],[guests[3],3,day(2),day(3)]]){
  insert('lodging_reservations',{id:randomUUID(),owner_id:owner,person_profile_id:person,property_id:property,room_id:room,slot_number:slot,state_code:'PA',worksite_id:worksite,scope_version:0,
    starts_on:starts,ends_on:ends,property_json:'{}',person_json:'{"name":"UNSHARED_GUEST"}',last_action:'reserve',last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-reservation',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});
}
function orderRecord(){
  const id=randomUUID(),event=randomUUID();
  insert('work_orders',{id,owner_id:owner,property_id:property,cost_center_id:worksite,property_name:'Imóvel da obra',address:'UNSHARED_PRECISE_ADDRESS',description:'UNSHARED_OS_DESCRIPTION',
    responsible:'UNSHARED_RESPONSIBLE',priority:'high',status:'completed',opened_on:today,closed_on:today,last_event_id:event,created_by:owner,created_at:stamp,updated_by:owner,updated_at:stamp});
  insert('work_order_events',{id:event,owner_id:owner,work_order_id:id,action:'create',snapshot:'{}',actor_user_id:owner,actor_name:'Synthetic',request_fingerprint:'synthetic',request_id:randomUUID(),created_at:stamp});
  return {id,event};
}
const testImage=Buffer.from([255,216,255,218,0,2,6,255,217]);
const objects=new Map();
function photo(order,position){
  const id=randomUUID(),key='UNSHARED_R2_KEY/'+id;
  insert('work_order_photos',{id,owner_id:owner,work_order_id:order.id,event_id:order.event,object_key:key,content_type:'image/jpeg',size:testImage.length,position,uploaded_at:stamp});
  objects.set(key,testImage);
  return id;
}
const blockedOrder=orderRecord(),completedOrder=orderRecord(),openIncident=randomUUID(),reviewedIncident=randomUUID();
const before=photo(completedOrder,1),after=photo(completedOrder,2),excluded=photo(completedOrder,3);
const incident={owner_id:owner,property_id:property,room_id:room,state_code:'PA',worksite_id:worksite,scope_version:0,
  reason:'UNSHARED_INCIDENT_REASON',responsible:'UNSHARED_RESPONSIBLE',due_on:today,rule_id:'synthetic-rule',ruleset_id:randomUUID(),rule_version:1,impedes:1,needs_client_acceptance:1,last_event_id:randomUUID(),created_at:stamp};
insert('lodging_incidents',{...incident,id:openIncident,slot_numbers:'[1]',work_order_id:blockedOrder.id,revision:1});
insert('lodging_incidents',{...incident,id:reviewedIncident,slot_numbers:'[3]',work_order_id:completedOrder.id,revision:2,before_photo_id:before,after_photo_id:after,test_result:'UNSHARED_REVIEW_TEST',
  reviewed_at:stamp,reviewed_by:owner,reviewed_by_name:'Synthetic admin',client_evidence_allowed:0});

const database={
  prepare(sql){return {
    bind(...args){return {sql,args,first:async()=>row(sql,...args)??null,all:async()=>({results:rows(sql,...args)})};},
  };},
  async batch(statements){return statements.map(({sql,args})=>({results:rows(sql,...args)}));},
};
const mock={
  'app/chatgpt-auth.ts':{getChatGPTUser:async()=>actor},
  'lib/owner-access.ts':{SITE_OWNER_ID:owner},
  'lib/app-access.ts':{getAdministrator:async()=>admin?administrator:null,operatorGuard:()=>({sql:'1',args:[]})},
  'lib/maintenance.ts':{db:()=>database,noCache:{'Cache-Control':'private, no-store'},bucket:()=>({async get(key){
    fetchCalls++;
    const bytes=objects.get(key);
    if(revokeDuringDownload)run('UPDATE lodging_client_grants SET revoked_at=?',stamp);
    return bytes?{arrayBuffer:async()=>Uint8Array.from(bytes).buffer}:null;
  }})},
};
const modules={};
function load(name){
  const key=path.relative(root,path.resolve(root,name)).replaceAll('\\','/');
  if(mock[key])return mock[key];
  if(modules[key])return modules[key].exports;
  const m={exports:{}};modules[key]=m;
  const code=ts.transpileModule(fs.readFileSync(path.join(root,key),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=id=>id.startsWith('.')?load(path.resolve(root,path.dirname(key),id)+(path.extname(id)?'':'.ts')):require(id);
  new Function('require','module','exports',code)(req,m,m.exports);
  return m.exports;
}
const route=load('app/api/lodging/client/route.ts');
const get=query=>route.GET(new Request('https://fixture.example/api/lodging/client'+(query??'')));
const selected='?worksite_id='+worksite;
const evidence=id=>get(selected+'&photo_id='+id);
async function json(query,status=200){
  const response=await get(query);
  const body=await response.json();
  assert.equal(response.status,status,JSON.stringify(body));
  return body;
}

(async()=>{
  const lookup=await json();
  assert.deepEqual(lookup,{worksites:[{id:worksite,name:'Obra do cliente'}],can_manage:false});
  await json('?worksite_id='+deniedWorksite,404);
  await json('?worksite_id='+worksite+'&worksite_id='+worksite,400);
  actor=null;await json('',401);await json(selected,404);actor=client;
  assert.equal(typeof route.POST,'undefined');
  console.log('PASS client list and report require an active grant for the exact worksite');

  const report=await json(selected);
  assert.equal(report.can_accept,true);
  assert.deepEqual(report.properties.map(p=>p.id),[property]);
  assert.deepEqual(report.properties[0].vacancies.totals,{available:1,reserved:1,occupied:1,blocked:1});
  assert.equal(report.properties[0].vacancies.unconfirmed_rooms,1);
  assert.deepEqual(report.properties[0].vacancies.rooms.find(r=>r.id===room).beds.map(b=>b.status),['blocked','reserved','available','occupied']);
  assert.equal(report.incidents.find(i=>i.id===openIncident).work_order_status,'completed');
  assert(!JSON.stringify(report).includes('UNSHARED'));
  assert.equal(report.incidents.find(i=>i.id===reviewedIncident).before_photo_id,undefined);
  console.log('PASS projected vacancy totals and statuses preserve the block and exclude unknown capacity and confidential data');

  assert.equal((await evidence(before)).status,404);
  assert.equal(fetchCalls,0);
  run('UPDATE lodging_incidents SET client_evidence_allowed=1 WHERE id=?',reviewedIncident);
  const visible=(await json(selected)).incidents.find(i=>i.id===reviewedIncident);
  assert.equal(visible.before_photo_id,before);assert.equal(visible.after_photo_id,after);
  assert.equal((await evidence(excluded)).status,404);
  assert.equal((await get('?worksite_id='+deniedWorksite+'&photo_id='+before)).status,404);
  assert.equal(fetchCalls,0);
  const photoResponse=await evidence(before);
  assert.equal(photoResponse.status,200);
  assert.equal(photoResponse.headers.get('content-type'),'image/jpeg');
  assert.match(photoResponse.headers.get('cache-control'),/no-store/);
  assert.deepEqual(Buffer.from(await photoResponse.arrayBuffer()),testImage);
  revokeDuringDownload=true;
  assert.equal((await evidence(after)).status,404);
  assert.equal(fetchCalls,2);
  await json(selected,404);
  console.log('PASS only reviewed and approved evidence is served and revocation during download discards the bytes');

  admin=true;
  const management=await json();
  assert.equal(management.can_manage,true);
  assert.deepEqual(new Set(management.worksites.map(site=>site.id)),new Set([worksite,deniedWorksite]));
  const preview=await json(selected);
  assert.equal(preview.can_accept,false);
  assert(!JSON.stringify(preview).includes('UNSHARED'));
  console.log('PASS administrators receive the same sanitized preview without the client acceptance action');
  sqlite.close();
})().catch(error=>{console.error(error);sqlite.close();process.exitCode=1;});
