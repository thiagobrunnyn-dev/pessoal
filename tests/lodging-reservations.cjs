// Real SQLite, handlers and migrations; synthetic in-memory fixtures, no network.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..'),cache={},OWNER='synthetic-reservation-owner';
function load(file){file=path.resolve(root,file);if(cache[file])return cache[file].exports;const m={exports:{}};cache[file]=m;const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;const req=id=>{if(id==='cloudflare:workers')return {env:{}};if(id.startsWith('.')){const p=path.resolve(path.dirname(file),id);return load(p+(path.extname(p)?'':'.ts'));}return require(id);};new Function('require','module','exports',code)(req,m,m.exports);return m.exports;}
const {createLodgingReservationsApi}=load('lib/lodging-reservations-api.ts'),{createOccupancyApi}=load('lib/occupancy-api.ts'),regional=load('lib/regional-access.ts'),{RequestError}=load('lib/http-security.ts');
const stamp=new Date().toISOString(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem'}).format(new Date());
const day=n=>new Date(Date.parse(today+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const reception={name:'Recepção sintética',role:'Recepcionista',contact:'contato@recepcao.example',contact_is_corporate:true,duty:'Plantão comercial'};
function insert(db,table,data){const keys=Object.keys(data);db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(data));}
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');for(const file of fs.readdirSync(root+'/drizzle').filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort())db.exec(fs.readFileSync(root+'/drizzle/'+file,'utf8'));
 const f={db,property:randomUUID(),beforeBatch:null,failStay:false,revoked:false,anonymous:false};
 f.seedProperty=(id,state='PA',owner=OWNER)=>insert(db,'properties',{id,owner_id:owner,name:'Synthetic property',address:'Synthetic address',state_code:state,created_at:stamp});f.seedProperty(f.property);
 f.person=(directory='guest',state='PA')=>{const id=randomUUID();insert(db,'person_profiles',{id,owner_id:OWNER,directory,display_name:'SYNTHETIC '+id,job_title:'SYNTHETIC ROLE',private_contact:'NEVER_COPY_PRIVATE_CONTACT',state_code:state,created_by_user_id:OWNER,updated_by_user_id:OWNER,created_at:stamp,updated_at:stamp});return id;};
 const d1={prepare(sql){let args=[];return {sql,get args(){return args;},bind(...a){args=a;return this;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};}};},async batch(statements){if(f.beforeBatch)await f.beforeBatch(statements);db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>{if(f.failStay&&s.sql.startsWith('INSERT INTO occupancy_stays'))throw Error('occupancy_synthetic_insert_failure');return {meta:db.prepare(s.sql).run(...s.args)};});db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 f.d1=d1;const d={getOperator:async()=>f.anonymous?null:{ownerId:OWNER,role:'owner',actor:{userId:OWNER,fullName:'Synthetic operator'}},recheckOperator:async()=>{if(f.revoked)throw new RequestError('Revoked',401);},operatorGuard:()=>regional.regionalWriteGuard(),first:async(sql,...a)=>db.prepare(regional.scopedSelect(sql)).get(...regional.scopedReadArgs(a))||null,all:async(sql,...a)=>db.prepare(regional.scopedSelect(sql)).all(...regional.scopedReadArgs(a)),db:()=>d1,noCache:{'Cache-Control':'private, no-store'},now:()=>new Date(stamp),regional:()=>regional.isRegionalRequest()};
 f.api=createLodgingReservationsApi(d);f.old=createOccupancyApi(d);return f;
}
async function send(f,value,api=f.api){const response=await api.POST(new Request('https://qa.example/api/lodging/reservations',{method:'POST',headers:{Origin:'https://qa.example','Content-Type':'application/json'},body:JSON.stringify({request_id:randomUUID(),confirmed:true,...value})}));return {status:response.status,data:await response.json()};}
async function room(f,property=f.property){const r=await send(f,{action:'room_create',property_id:property,property_revision:0,name:'Synthetic room '+randomUUID(),capacity:2,capacity_confirmed:true},f.old);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;}
function reserveInput(f,r,extra={}){return {action:'reserve',person_profile_id:f.person(),person_revision:0,property_id:f.property,property_revision:0,room_id:r.id,room_revision:r.revision,slot_number:1,starts_on:today,ends_on:day(3),reception,...extra};}
async function reserve(f,r,extra={}){const out=await send(f,reserveInput(f,r,extra));assert.equal(out.status,200,JSON.stringify(out.data));return out.data.reservation;}
async function mutation(f,r,action,extra={}){return send(f,{action,id:r.id,expected_revision:r.revision,property_revision:r.property_revision,...extra});}
async function readOccupiedBeds(f){
 const response=await f.old.GET(new Request('https://qa.example/api/occupancy?property_id='+f.property+'&vacancies=1'));
 assert.equal(response.status,200);
 const data=await response.json();
 return {occupants:data.stays.filter(stay=>stay.current_bed_occupant),closed:data.stays.filter(stay=>stay.exit_on!==null),vacancies:data.vacancies};
}
const getRow=(f,id)=>f.db.prepare('SELECT * FROM lodging_reservations WHERE id=?').get(id);
const eventCount=f=>f.db.prepare('SELECT count(*) n FROM lodging_reservation_events').get().n;
function barrier(f){let count=0,release,timer;const both=new Promise((resolve,reject)=>{release=()=>{clearTimeout(timer);resolve();};timer=setTimeout(()=>reject(Error('Concurrent requests did not reach the write barrier')),5000);});f.beforeBatch=async()=>{if(++count===2)release();await both;};return ()=>{clearTimeout(timer);f.beforeBatch=null;assert.equal(count,2);};}
function block(f,r,slot=1){const order=randomUUID();insert(f.db,'work_orders',{id:order,owner_id:OWNER,property_id:f.property,property_name:'Synthetic property',address:'Synthetic address',description:'Synthetic defect',responsible:'Synthetic maintenance',priority:'normal',status:'open',opened_on:today,last_event_id:randomUUID(),created_by:OWNER,created_at:stamp,updated_by:OWNER,updated_at:stamp});insert(f.db,'lodging_incidents',{id:randomUUID(),owner_id:OWNER,property_id:f.property,room_id:r.id,state_code:'PA',scope_version:0,slot_numbers:slot===null?null:JSON.stringify([slot]),reason:'Synthetic impediment',responsible:'Synthetic maintenance',due_on:day(1),work_order_id:order,rule_id:'fixture-lock',ruleset_id:randomUUID(),rule_version:1,impedes:1,needs_client_acceptance:0,revision:1,last_event_id:randomUUID(),created_at:stamp});}
const results=[];async function test(name,fn){try{await fn();results.push(true);console.log('PASS '+name);}catch(error){results.push(false);console.error('FAIL '+name+'\n'+error.stack);}}
(async()=>{
 await test('reserve stays separate from real check-in; future adjacent periods share a bed',async()=>{
  const f=fixture(),r=await room(f),a=await reserve(f,r,{starts_on:day(2),ends_on:day(4),reception:null});
  await reserve(f,r,{starts_on:day(4),ends_on:day(6)});
  assert.equal(a.orientation_ready,false);assert.equal(a.status,'reserved');assert.equal(f.db.prepare('SELECT count(*) n FROM occupancy_stays').get().n,0);
  assert.equal((await send(f,reserveInput(f,r,{starts_on:day(3),ends_on:day(5)}))).status,409);f.db.close();
 });
 await test('same-person interval conflicts also apply across different rooms',async()=>{
  const f=fixture(),a=await room(f),b=await room(f),person=f.person();await reserve(f,a,{person_profile_id:person});
  assert.equal((await send(f,reserveInput(f,b,{person_profile_id:person}))).status,409);f.db.close();
 });
 await test('real profile reception resolves name/role without copying private contact',async()=>{
  const f=fixture(),r=await room(f),profile=f.person('collaborator'),res=await reserve(f,r,{reception:{profile_id:profile,name:'IGNORED',role:'IGNORED',contact:'corporate@example.test',contact_is_corporate:true,duty:'Plantão A'}});
  assert.equal(res.reception.name,'SYNTHETIC '+profile);assert.equal(res.reception.role,'SYNTHETIC ROLE');assert.ok(!JSON.stringify(res).includes('NEVER_COPY_PRIVATE_CONTACT'));
  assert.equal((await send(f,reserveInput(f,r,{slot_number:2,reception:{...reception,contact_is_corporate:false}}))).status,400);f.db.close();
 });
 await test('missing reception can be completed and orientation acceptance is versioned/audited',async()=>{
  const f=fixture(),r=await room(f);let a=await reserve(f,r,{reception:null});
  assert.equal((await mutation(f,a,'confirm_orientation',{allocation_version:a.allocation_version})).status,409);
  const updated=await mutation(f,a,'update_reception',{reception});assert.equal(updated.status,200,JSON.stringify(updated.data));a=updated.data.reservation;assert.equal(a.allocation_version,2);assert.equal(a.orientation_ready,true);
  const accepted=await mutation(f,a,'confirm_orientation',{allocation_version:a.allocation_version});assert.equal(accepted.status,200,JSON.stringify(accepted.data));a=accepted.data.reservation;assert.equal(a.orientation_confirmed_version,2);
  const refreshed=await mutation(f,a,'update_reception',{reception:{...reception,duty:'Novo plantão'}});assert.equal(refreshed.status,200);assert.equal(refreshed.data.reservation.allocation_version,3);assert.equal(refreshed.data.reservation.orientation_confirmed_version,null);
  assert.equal(f.db.prepare("SELECT count(*) n FROM lodging_reservation_events WHERE action='confirm_orientation'").get().n,1);f.db.close();
 });
 await test('reservation transfer preserves history, clears acceptance and repeats idempotently',async()=>{
  const f=fixture(),a=await room(f),b=await room(f);let r=await reserve(f,a);r=(await mutation(f,r,'confirm_orientation',{allocation_version:1})).data.reservation;
  const request={action:'transfer',id:r.id,expected_revision:r.revision,property_revision:0,request_id:randomUUID(),reason:'Synthetic change',destination:{property_id:f.property,property_revision:0,room_id:b.id,room_revision:b.revision,slot_number:2,starts_on:today,ends_on:day(3)}};
  const changed=await send(f,request);assert.equal(changed.status,200,JSON.stringify(changed.data));assert.equal(changed.data.reservation.room_id,b.id);assert.equal(changed.data.reservation.orientation_confirmed_version,null);assert.equal(changed.data.reservation.allocation_version,2);
  const before=eventCount(f),retry=await send(f,request);assert.equal(retry.status,200);assert.equal(retry.data.alreadySaved,true);assert.equal(eventCount(f),before);
  assert.equal(f.db.prepare("SELECT count(*) n FROM lodging_reservation_events WHERE action='confirm_orientation'").get().n,1);f.db.close();
 });
 await test('arrival consumes only the current exact reservation; future reservation remains intact',async()=>{
  const f=fixture(),bed=await room(f),a=await reserve(f,bed,{ends_on:day(2)}),b=await reserve(f,bed,{starts_on:day(2),ends_on:day(4)});
  assert.equal((await mutation(f,b,'check_in',{person_revision:0,entry_on:today})).status,409);
  const incoming=await mutation(f,a,'check_in',{person_revision:0,entry_on:today});assert.equal(incoming.status,200,JSON.stringify(incoming.data));assert.equal(incoming.data.reservation.status,'checked_in');assert.ok(incoming.data.reservation.stay_id);
  assert.equal(getRow(f,b.id).status,'reserved');assert.equal(f.db.prepare('SELECT planned_exit_on FROM occupancy_stays').get().planned_exit_on,day(2));f.db.close();
 });
 await test('legacy check-in cannot steal a current reservation and exact matching arrival consumes it',async()=>{
  const f=fixture(),bed=await room(f),a=await reserve(f,bed);
  const old={action:'check_in',property_id:f.property,property_revision:0,room_id:bed.id,expected_revision:bed.revision,person_profile_id:f.person(),person_revision:0,slot_number:1,entry_on:today,exit_on:null,planned_exit_on:day(2),shift:''};
  assert.equal((await send(f,old,f.old)).status,409);assert.equal(getRow(f,a.id).status,'reserved');
  old.person_profile_id=a.person_profile_id;old.planned_exit_on=a.ends_on;const actual=await send(f,old,f.old);assert.equal(actual.status,200,JSON.stringify(actual.data));assert.equal(getRow(f,a.id).status,'checked_in');
  const out=await send(f,{action:'check_out',property_id:f.property,property_revision:0,stay_id:actual.data.id,expected_revision:1,exit_on:today},f.old);assert.equal(out.status,200);assert.equal(getRow(f,a.id).status,'checked_out');f.db.close();
 });
 await test('moving a checked-in guest is atomic and keeps the prior stay immutable',async()=>{
  const f=fixture(),a=await room(f),b=await room(f);let r=await reserve(f,a);
  assert.deepEqual((await readOccupiedBeds(f)).occupants,[]);
  r=(await mutation(f,r,'check_in',{person_revision:0,entry_on:today})).data.reservation;const source=r.stay_id;
  const checkIn=await readOccupiedBeds(f);
  assert.deepEqual(checkIn.occupants.map(stay=>[stay.room_id,stay.slot_number,stay.person_profile_id]),[[a.id,1,r.person_profile_id]]);
  const moved=await mutation(f,r,'transfer',{reason:'Actual synthetic move',transfer_on:today,destination:{property_id:f.property,property_revision:0,room_id:b.id,room_revision:b.revision,slot_number:2,starts_on:today,ends_on:day(3)}});
  assert.equal(moved.status,200,JSON.stringify(moved.data));assert.equal(moved.data.reservation.status,'checked_in');assert.notEqual(moved.data.reservation.stay_id,source);assert.equal(moved.data.reservation.room_id,b.id);
  assert.equal(f.db.prepare('SELECT exit_on FROM occupancy_stays WHERE id=?').get(source).exit_on,today);assert.equal(f.db.prepare('SELECT count(*) n FROM occupancy_stays WHERE exit_on IS NULL').get().n,1);
  const afterMove=await readOccupiedBeds(f);
  assert.deepEqual(afterMove.occupants.map(stay=>[stay.room_id,stay.slot_number,stay.person_profile_id]),[[b.id,2,r.person_profile_id]]);
  assert.equal(afterMove.vacancies.rooms.find(room=>room.id===a.id).beds[0].status,'available');
  const checkOut=await send(f,{action:'check_out',property_id:f.property,property_revision:0,stay_id:moved.data.reservation.stay_id,expected_revision:1,exit_on:today},f.old);
  assert.equal(checkOut.status,200,JSON.stringify(checkOut.data));
  const afterCheckout=await readOccupiedBeds(f);
  assert.deepEqual(afterCheckout.occupants,[]);
  assert.equal(afterCheckout.closed.length,2);
  assert.equal(afterCheckout.vacancies.rooms.find(room=>room.id===b.id).beds[1].status,'available');f.db.close();
 });
 await test('failed destination check-in rolls back checkout, transfer and all intermediate events',async()=>{
  const f=fixture(),a=await room(f),b=await room(f);let r=await reserve(f,a);r=(await mutation(f,r,'check_in',{person_revision:0,entry_on:today})).data.reservation;
  const before=JSON.stringify(getRow(f,r.id)),events=eventCount(f);f.failStay=true;
  const out=await mutation(f,r,'transfer',{reason:'Synthetic rollback',transfer_on:today,destination:{property_id:f.property,property_revision:0,room_id:b.id,room_revision:b.revision,slot_number:2,starts_on:today,ends_on:day(3)}});
  assert.equal(out.status,409);assert.equal(JSON.stringify(getRow(f,r.id)),before);assert.equal(eventCount(f),events);assert.equal(f.db.prepare('SELECT exit_on FROM occupancy_stays WHERE id=?').get(r.stay_id).exit_on,null);f.db.close();
 });
 await test('concurrent overlapping reservations have exactly one winner',async()=>{
  const f=fixture(),r=await room(f),a=reserveInput(f,r),b=reserveInput(f,r),done=barrier(f);const out=await Promise.all([send(f,a),send(f,b)]);done();assert.deepEqual(out.map(v=>v.status).sort(),[200,409]);assert.equal(f.db.prepare('SELECT count(*) n FROM lodging_reservations').get().n,1);f.db.close();
 });
 await test('simultaneous identical arrivals replay without duplicate stays or reservation events',async()=>{
  const f=fixture(),bed=await room(f),r=await reserve(f,bed),request={action:'check_in',id:r.id,expected_revision:r.revision,property_revision:0,person_revision:0,entry_on:today,request_id:randomUUID()},done=barrier(f);
  const out=await Promise.all([send(f,request),send(f,request)]);done();assert.deepEqual(out.map(v=>v.status),[200,200]);assert.equal(out.filter(v=>v.data.alreadySaved).length,1);assert.equal(out[0].data.reservation.stay_id,out[1].data.reservation.stay_id);
  assert.equal(f.db.prepare('SELECT count(*) n FROM occupancy_stays').get().n,1);assert.equal(f.db.prepare("SELECT count(*) n FROM lodging_reservation_events WHERE action='check_in'").get().n,1);f.db.close();
 });
 await test('incident keeps reservations alive, flags relocation and blocks legacy/current check-in',async()=>{
  const f=fixture(),bed=await room(f),r=await reserve(f,bed);block(f,bed);
  const response=await f.api.GET(new Request('https://qa.example/api/lodging/reservations?id='+r.id));assert.equal(response.status,200);const view=(await response.json()).reservations[0];assert.equal(view.status,'reserved');assert.equal(view.needs_relocation,true);assert.equal(view.orientation_ready,false);
  assert.equal((await mutation(f,r,'check_in',{person_revision:0,entry_on:today})).status,409);assert.equal(getRow(f,r.id).status,'reserved');f.db.close();
 });
 await test('stale reservation revision at the write boundary cannot check in',async()=>{
  const f=fixture(),bed=await room(f),r=await reserve(f,bed);f.beforeBatch=async()=>{f.beforeBatch=null;const updated=await mutation(f,r,'update_reception',{reception:{...reception,duty:'Changed concurrently'}});assert.equal(updated.status,200);};
  assert.equal((await mutation(f,r,'check_in',{person_revision:0,entry_on:today})).status,409);assert.equal(f.db.prepare('SELECT count(*) n FROM occupancy_stays').get().n,0);assert.equal(getRow(f,r.id).allocation_version,2);f.db.close();
 });
 await test('cross-owner and regional reads cannot reveal reservations outside scope',async()=>{
  const f=fixture(),bed=await room(f),r=await reserve(f,bed),foreign=randomUUID();
  f.seedProperty(foreign,'PA','other-owner');assert.equal((await f.api.GET(new Request('https://qa.example/api/lodging/reservations?property_id='+foreign))).status,404);
  f.anonymous=true;assert.equal((await f.api.GET(new Request('https://qa.example/api/lodging/reservations?id='+r.id))).status,401);f.anonymous=false;
  const mg=randomUUID();f.seedProperty(mg,'MG');const uid='supabase:44444444-4444-4444-8444-444444444444';insert(f.db,'app_members',{user_id:uid,email:'regional@example.test',display_name:'Regional QA',role:'maintenance_lead',status:'active',revision:0,requested_at:stamp});
  await regional.runWithRegionalAccess(new Request('https://qa.example/api/lodging/reservations',{headers:{'oai-authenticated-user-id':uid,'oai-authenticated-user-email':'regional@example.test'}}),f.d1,async()=>{assert.equal((await f.api.GET(new Request('https://qa.example/api/lodging/reservations?id='+r.id))).status,200);assert.equal((await f.api.GET(new Request('https://qa.example/api/lodging/reservations?property_id='+mg))).status,404);});f.db.close();
 });
 console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));if(results.some(v=>!v))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
