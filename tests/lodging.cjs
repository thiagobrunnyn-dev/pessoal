// Synthetic, ephemeral SQLite only. Never connects to a deployed Site or real records.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('typescript'),{DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..'), modules={};
function load(file){file=path.resolve(root,file);if(modules[file])return modules[file].exports;const m={exports:{}};modules[file]=m;const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;const req=id=>{if(id==='cloudflare:workers')return {env:{}};if(id.startsWith('.')){const resolved=path.resolve(path.dirname(file),id);return load(resolved+(path.extname(resolved)?'':'.ts'));}return require(id);};new Function('require','module','exports',code)(req,m,m.exports);return m.exports;}
const {createOccupancyApi}=load('lib/occupancy-api.ts'),{occupancyMetrics,occupancyCapacityStatus}=load('lib/occupancy.ts'),{occupancySlots,makeOccupancyDraft,occupancyDraftIssue,occupancyPayload}=load('app/occupancy-model.ts'),reg=load('lib/regional-access.ts');
const owner='synthetic-owner',stamp=new Date().toISOString(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem'}).format(new Date()),future='2099-12-31';
const {lodgingStayNights,makeLodgingReport}=load('lib/lodging-report.ts');
const migrations=fs.readdirSync(root+'/drizzle').filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort();
function insert(db,table,data){const keys=Object.keys(data);db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(data));}
const row=(f,sql,...args)=>f.db.prepare(sql).get(...args);
function fixture(limit=migrations.length){const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');for(const file of migrations.slice(0,limit))db.exec(fs.readFileSync(root+'/drizzle/'+file,'utf8'));if(limit<migrations.length)db.exec(fs.readFileSync(root+'/drizzle/'+migrations.find(name=>name.startsWith('0051_')),'utf8'));const property=randomUUID(),person=randomUUID(),person2=randomUUID();insert(db,'properties',{id:property,owner_id:owner,name:'Synthetic property',address:'Synthetic address',state_code:'PA',created_at:stamp});for(const id of [person,person2])insert(db,'person_profiles',{id,owner_id:owner,directory:'employee',display_name:'Synthetic '+id,job_title:'Synthetic role',state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});const f={db,property,person,person2};const d1={prepare(sql){let args=[];return {bind(...a){args=a;return this;},sql,get args(){return args;},async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};}};},async batch(statements){db.exec('BEGIN');try{const r=statements.map(s=>({meta:db.prepare(s.sql).run(...s.args)}));db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};f.d1=d1;f.api=createOccupancyApi({getOperator:async()=>({ownerId:owner,actor:{userId:owner,fullName:'Synthetic'}}),recheckOperator:async()=>{},operatorGuard:()=>({sql:'1',args:[]}),first:async(s,...a)=>db.prepare(s).get(...a)||null,all:async(s,...a)=>db.prepare(s).all(...a),db:()=>d1,noCache:{'Cache-Control':'no-store'},now:()=>new Date(f.now||stamp)});return f;}
async function post(f,body,expected=200){const res=await f.api.POST(new Request('https://synthetic.local/api/occupancy',{method:'POST',headers:{Origin:'https://synthetic.local','Content-Type':'application/json'},body:JSON.stringify({property_id:f.property,property_revision:0,confirmed:true,request_id:randomUUID(),...body})}));const data=await res.json();assert.equal(res.status,expected,JSON.stringify(data));return data;}
async function detail(f){const res=await f.api.GET(new Request('https://synthetic.local/api/occupancy?property_id='+f.property));assert.equal(res.status,200);return res.json();}
async function room(f,capacity=2){return post(f,{action:'room_create',name:'Synthetic room '+randomUUID(),capacity,capacity_confirmed:capacity!==null});}
function input(f,r,extra={}){return {action:'check_in',room_id:r.id,expected_revision:r.revision,person_profile_id:f.person,person_revision:0,slot_number:1,shift:'',entry_on:today,exit_on:null,...extra};}
let count=0;async function test(name,run){await run();count++;console.log('PASS '+name);}
(async()=>{
await test('batch creates and audits rooms together, safely replays, and never changes stays',async()=>{
 const f=fixture(),old=await room(f);await post(f,input(f,old));
 const request_id=randomUUID(),rooms=[{name:'Quarto 01',capacity:3},{name:'Quarto 02',capacity:0},{name:'Quarto 03',capacity:null}];
 const req={action:'room_create_batch',request_id,rooms};
 const saved=await post(f,req);assert.equal((await post(f,req)).id,saved.id);assert.equal((await post(f,req)).alreadySaved,true);
 await post(f,{...req,rooms:rooms.slice(1)},409);
 await post(f,{...req,request_id:randomUUID(),rooms:[{name:'Novo',capacity:2},rooms[0]]},409);
 await post(f,{...req,request_id:randomUUID(),rooms:[rooms[0],{name:'QUARTO 01',capacity:2}]},400);
 await post(f,{...req,request_id:randomUUID(),rooms:[rooms[0],{name:'Inválida',capacity:-1}]},400);
 await post(f,{...req,request_id:randomUUID(),property_revision:1},409);
 const d=await detail(f);assert.equal(d.rooms.length,4);assert.equal(d.stays.length,1);
 assert.deepEqual(d.rooms.filter(r=>r.name.startsWith('Quarto')).map(r=>[r.capacity,r.capacity_confirmed]),[[3,true],[0,true],[null,false]]);
 assert.equal(row(f,"SELECT count(*) n FROM occupancy_events WHERE action='room_create'").n,4);
 f.db.close();
});
await test('room batch after a property edit requires a fresh review and saves three one-bed rooms only once',async()=>{
 const f=fixture();
 try{
  const before=await detail(f);
  const rooms=['Quarto 01','Quarto 02','Quarto 03'].map(name=>({name,capacity:1}));
  const draft={action:'room_create_batch',request_id:randomUUID(),property_revision:before.property.revision,rooms};
  f.db.prepare('UPDATE properties SET address=?,revision=revision+1 WHERE id=? AND owner_id=?').run('Updated address',f.property,owner);
  const rejected=await post(f,draft,409);
  assert.equal(row(f,'SELECT count(*) n FROM occupancy_rooms').n,0);
  assert.equal(row(f,'SELECT count(*) n FROM occupancy_events').n,0);
  assert.equal(row(f,'SELECT count(*) n FROM occupancy_stays').n,0);
  assert.equal(rejected.code,'property_changed');
  const fresh=await detail(f);
  assert.equal(fresh.property.id,before.property.id);
  assert.equal(fresh.property.revision,before.property.revision+1);
  assert.equal(fresh.property.address,'Updated address');
  const reviewed={...draft,property_revision:fresh.property.revision,request_id:randomUUID()};
  const saved=await post(f,reviewed),replayed=await post(f,reviewed);
  assert.equal(saved.alreadySaved,false);
  assert.equal(replayed.alreadySaved,true);
  assert.equal(replayed.id,saved.id);
  assert.equal(replayed.event_id,saved.event_id);
  const after=await detail(f),p=after.property;
  assert.equal(p.address,'Updated address');
  assert.deepEqual([p.room_count,p.confirmed_capacity,p.capacity_total,p.available_count,p.occupied_count],[3,3,3,3,0]);
  assert.deepEqual(after.rooms.map(({name,capacity})=>({name,capacity})),rooms);
  assert.equal(after.stays.length,0);
  assert.equal(row(f,'SELECT count(*) n FROM occupancy_stays').n,0);
  assert.equal(row(f,'SELECT count(*) n FROM occupancy_events').n,3);
  assert.equal(row(f,"SELECT count(DISTINCT room_id) n FROM occupancy_events WHERE action='room_create' AND property_id=? AND actor_user_id=?",f.property,owner).n,3);
 }finally{f.db.close();}
});
// A metadata edit on the same property must not silently replay a stale form.
async function reviewAfterPropertyEdit(f,fields){
 const before=await detail(f);
 const body=d=>({...fields(d),property_revision:d.property.revision,request_id:randomUUID()});
 const draft=body(before);
 const events=()=>row(f,'SELECT count(*) n FROM occupancy_events').n,initial=events();
 f.db.prepare('UPDATE properties SET address=?,revision=revision+1 WHERE id=? AND owner_id=?').run('Updated address',f.property,owner);
 const conflict=await post(f,draft,409);
 const fresh=await detail(f);
 assert.equal(fresh.property.id,before.property.id);
 assert.equal(fresh.property.revision,before.property.revision+1);
 assert.equal(fresh.property.address,'Updated address');
 assert.deepEqual(fresh.rooms,before.rooms);
 assert.deepEqual(fresh.stays,before.stays);
 assert.equal(events(),initial);
 assert.equal(conflict.code,'property_changed');
 const reviewed=body(fresh);
 await post(f,{...reviewed,confirmed:false},400);
 assert.equal(events(),initial);
 const saved=await post(f,{...reviewed,confirmed:true});
 const replay=await post(f,{...reviewed,confirmed:true});
 assert.equal(saved.alreadySaved,false);
 assert.equal(replay.alreadySaved,true);
 assert.equal(replay.id,saved.id);
 assert.equal(replay.event_id,saved.event_id);
 assert.equal(events(),initial+1);
 const event=row(f,'SELECT action,request_id FROM occupancy_events WHERE id=?',saved.event_id);
 assert.equal(event.action,draft.action);
 assert.equal(event.request_id,reviewed.request_id);
 const after=await detail(f);
 assert.equal(after.property.address,'Updated address');
 return {saved,after};
}
await test('individual room creation after a property edit requires a fresh confirmation and creates just one room',async()=>{
 const f=fixture();
 try{
  const {saved,after}=await reviewAfterPropertyEdit(f,()=>({action:'room_create',name:'Quarto 01',capacity:1,capacity_confirmed:true}));
  assert.deepEqual(after.rooms.map(r=>[r.id,r.name,r.capacity,r.capacity_confirmed]),[[saved.id,'Quarto 01',1,true]]);
  assert.equal(after.property.available_count,1);
  assert.equal(after.stays.length,0);
 }finally{f.db.close();}
});
await test('room capacity changes after a property edit require review and cannot remove an occupied slot',async()=>{
 const f=fixture();
 try{
  const r=await room(f,2),stay=await post(f,input(f,r,{slot_number:2}));
  const edit=({rooms:[room]})=>({action:'room_update',room_id:room.id,expected_revision:room.revision,name:room.name,capacity:3,capacity_confirmed:true});
  const {saved,after}=await reviewAfterPropertyEdit(f,edit);
  assert.equal(saved.id,r.id);
  assert.deepEqual(after.rooms.map(room=>[room.id,room.capacity,room.revision]),[[r.id,3,r.revision+1]]);
  assert.deepEqual(after.stays.map(s=>[s.id,s.room_id,s.slot_number,s.exit_on]),[[stay.id,r.id,2,null]]);
  assert.equal(after.property.available_count,2);
  await post(f,{...edit(after),capacity:1,property_revision:after.property.revision},409);
  const preserved=await detail(f);
  assert.deepEqual(preserved.rooms,after.rooms);
  assert.deepEqual(preserved.stays,after.stays);
  assert.equal(row(f,"SELECT count(*) n FROM occupancy_events WHERE action='room_update'").n,1);
 }finally{f.db.close();}
});
await test('check-in after a property edit requires fresh confirmation and occupies the selected slot just once',async()=>{
 const f=fixture();
 try{
  const r=await room(f,2);
  f.person=randomUUID();
  insert(f.db,'person_profiles',{id:f.person,owner_id:owner,directory:'guest',display_name:'Synthetic guest',job_title:'Guest',
   state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});
  const {saved,after}=await reviewAfterPropertyEdit(f,d=>{
   const guest=d.people.find(person=>person.id===f.person);
   return input(f,d.rooms[0],{slot_number:2,person_profile_id:guest.id,person_revision:guest.revision});
  });
  assert.deepEqual(after.stays.map(s=>[s.id,s.person_profile_id,s.room_id,s.slot_number,s.exit_on]),[[saved.id,f.person,r.id,2,null]]);
  assert.equal(after.property.occupied_count,1);
  assert.deepEqual(occupancySlots(after.rooms[0],after.stays),[1]);
 }finally{f.db.close();}
});
await test('a property edit after commit is verified through the same request, without a second write',async()=>{
 const f=fixture();
 try{
  const batch=f.d1.batch.bind(f.d1);
  f.d1.batch=async statements=>{
   const saved=await batch(statements);
   f.db.prepare('UPDATE properties SET revision=revision+1 WHERE id=?').run(f.property);
   return saved;
  };
  const body={action:'room_create',name:'Quarto 01',capacity:2,capacity_confirmed:true,request_id:randomUUID()};
  assert.equal((await post(f,body,409)).code,'verify_write');
  const replay=await post(f,body);
  assert.equal(replay.alreadySaved,true);
  const d=await detail(f);
  assert.deepEqual(d.rooms.map(r=>r.id),[replay.id]);
  assert.equal(row(f,'SELECT count(*) n FROM occupancy_events').n,1);
 }finally{f.db.close();}
});
await test('batch catalog returns only current room names and the current property, never guests or stays',async()=>{
 const f=fixture();
 try{
  const url='https://synthetic.local/api/occupancy?catalog=room_batch&property_id=';
  const read=(suffix=f.property)=>f.api.GET(new Request(url+suffix));
  const old=await room(f);
  f.db.prepare("UPDATE properties SET state_code='MG',revision=revision+1 WHERE id=?").run(f.property);
  await post(f,{action:'room_create',property_revision:1,name:'Quarto 01',capacity:1,capacity_confirmed:true});
  const result=await read();
  assert.equal(result.status,200);
  assert.match(result.headers.get('Cache-Control'),/no-store/);
  const snapshot=await result.json();
  assert.deepEqual(Object.keys(snapshot).sort(),['property','rooms']);
  assert.equal(snapshot.property.id,f.property);
  assert.equal(snapshot.property.revision,1);
  assert.equal(snapshot.property.scope_version,1);
  assert.deepEqual(snapshot.rooms,[{property_id:f.property,name:'Quarto 01'}]);
  assert.equal((await read(f.property+'&room_id='+old.id)).status,400);
  assert.equal((await read(randomUUID())).status,404);
  f.db.prepare('UPDATE properties SET archived_at=? WHERE id=?').run(stamp,f.property);
  assert.equal((await read()).status,409);
 }finally{f.db.close();}
});
await test('batch enforces the 200 room cap as a whole',async()=>{
 const f=fixture();const make=(start,n)=>Array.from({length:n},(_,i)=>({name:'Quarto '+(start+i+1),capacity:1}));
 for(let k=0;k<6;k++)await post(f,{action:'room_create_batch',rooms:make(k*30,30)});
 await post(f,{action:'room_create_batch',rooms:make(180,19)});
 await post(f,{action:'room_create_batch',rooms:make(199,2)},409);
 assert.equal(row(f,'SELECT count(*) n FROM occupancy_rooms').n,199);
 await room(f);assert.equal(row(f,'SELECT count(*) n FROM occupancy_rooms').n,200);
 f.db.close();
});
await test('resident avatars use current active guest scope, independently of the capped picker',async()=>{
 const f=fixture(),r=await room(f),photo=randomUUID();
 f.person=randomUUID();insert(f.db,'person_profiles',{id:f.person,owner_id:owner,directory:'guest',display_name:'ZZZ Resident',job_title:'Guest',current_photo_asset_id:photo,state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});
 const stay=await post(f,input(f,r));
 for(let i=0;i<1002;i++)insert(f.db,'person_profiles',{id:randomUUID(),owner_id:owner,directory:'guest',display_name:'A Guest '+i,job_title:'Guest',state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp});
 let d=await detail(f);assert(!d.people.some(p=>p.id===f.person));assert.equal(d.stays[0].person_photo_asset_id,photo);
 for(const [field,value] of [['status','archived'],['status','inactive'],['state_code','MA'],['owner_id','other-owner']]){
  f.db.prepare('UPDATE person_profiles SET '+field+'=? WHERE id=?').run(value,f.person);
  assert.equal((await detail(f)).stays[0].person_photo_asset_id,null,field+value);
  f.db.prepare("UPDATE person_profiles SET status='active',state_code='PA',owner_id=?,directory='guest' WHERE id=?").run(owner,f.person);
 }
 await post(f,{action:'check_out',stay_id:stay.id,expected_revision:1,exit_on:today});assert.equal((await detail(f)).stays[0].person_photo_asset_id,null);
 f.db.close();
});
await test('all migrations are schema-only, maintain FK integrity and leave occupancy empty',()=>{const f=fixture();assert.equal(row(f,'SELECT count(*) n FROM occupancy_stays').n,0);assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);f.db.close();});
await test('occupancy picker contains only active registered guests in the same owner and UF; staff stays remain intact',async()=>{
 const f=fixture(),r=await room(f);const historical=await post(f,input(f,r));
 await post(f,{action:'check_out',stay_id:historical.id,expected_revision:1,exit_on:today});
 const active=await post(f,input(f,r,{person_profile_id:f.person2}));
 f.db.prepare('UPDATE person_profiles SET name_pending=1 WHERE id IN (?,?)').run(f.person,f.person2);
 const before=JSON.stringify(f.db.prepare('SELECT * FROM occupancy_stays ORDER BY id').all());
 const add=(name,extra={})=>{const id=randomUUID();insert(f.db,'person_profiles',{id,owner_id:owner,directory:'guest',display_name:name,job_title:'ZELADORA',state_code:'PA',created_by_user_id:owner,updated_by_user_id:owner,created_at:stamp,updated_at:stamp,...extra});return id;};
 const guest=add('Registered guest with staff-like job');add('Inactive guest',{status:'inactive'});add('Other UF',{state_code:'MA'});add('Other owner',{owner_id:'different-owner'});
 const d=await detail(f);assert.deepEqual(d.people.map(p=>p.id),[guest]);assert.equal(d.people[0].job_title,'ZELADORA');
 assert.equal(d.stays.length,2);assert(d.stays.every(s=>s.person_photo_asset_id===null));assert(d.stays.every(s=>s.person_name_pending===true));assert(d.stays.some(s=>s.id===historical.id&&s.exit_on===today));assert(d.stays.some(s=>s.id===active.id&&s.exit_on===null));assert.equal(d.property.occupied_count,1);
 assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM occupancy_stays ORDER BY id').all()),before);
 f.db.prepare("UPDATE person_profiles SET status='inactive' WHERE id=?").run(guest);assert.equal((await detail(f)).people.length,0);f.db.close();
});
await test('unknown/zero capacity, 100% and over-capacity stay distinct',()=>{assert.equal(occupancyMetrics([]).capacity_total,null);assert.equal(occupancyCapacityStatus({capacity_total:null,occupied_count:0}),'unknown');assert.equal(occupancyCapacityStatus({capacity_total:0,occupied_count:0}),'empty');assert.equal(occupancyCapacityStatus({capacity_total:2,occupied_count:2}),'full');assert.equal(occupancyCapacityStatus({capacity_total:2,occupied_count:3}),'over');});
await test('forecast creation/update/removal is audited, idempotent, revision-guarded and never releases a vacancy',async()=>{const f=fixture(),r=await room(f),s=await post(f,input(f,r,{planned_exit_on:future}));let d=await detail(f);assert.equal(d.property.occupied_count,1);assert.equal(d.stays[0].planned_exit_on,future);assert.equal(d.stays[0].exit_on,null);assert.deepEqual(occupancySlots(d.rooms[0],d.stays),[2]);await post(f,input(f,r,{person_profile_id:f.person2}),409);const req={action:'plan_checkout',stay_id:s.id,expected_revision:1,planned_exit_on:'2099-12-30',request_id:randomUUID()};await post(f,req);assert.equal((await post(f,req)).alreadySaved,true);await post(f,{...req,planned_exit_on:'2099-12-29'},409);await post(f,{...req,request_id:randomUUID()},409);await post(f,{action:'plan_checkout',stay_id:s.id,expected_revision:2,planned_exit_on:null});d=await detail(f);assert.equal(d.property.occupied_count,1);assert.equal(d.stays[0].exit_on,null);assert.equal(d.stays[0].planned_exit_on,null);assert.equal(row(f,"SELECT count(*) n FROM occupancy_events WHERE action='plan_checkout'").n,2);f.db.close();});
await test('active check-in correction preserves the slot, checks revisions, and audits old and new dates',async()=>{
 const f=fixture(migrations.findIndex(name=>name.startsWith('0050_'))),r=await room(f),st=await post(f,input(f,r,{entry_on:null,entry_unknown:true,planned_exit_on:future}));
 const previous=row(f,"SELECT * FROM occupancy_events WHERE stay_id=?",st.id);
 f.db.exec(fs.readFileSync(root+'/drizzle/'+migrations.find(name=>name.startsWith('0050_')),'utf8'));
 const body={action:'edit_check_in',stay_id:st.id,expected_revision:1,entry_on:'2026-01-02',request_id:randomUUID()};
 await post(f,{...body,entry_on:future},400);
 await post(f,{...body,expected_revision:2},409);
 await post(f,{...body,exit_on:today},400);
 const saved=await post(f,body);assert.equal(saved.revision,2);
 const replay=await post(f,body);assert.equal(replay.alreadySaved,true);assert.equal(replay.event_id,saved.event_id);
 const active=(await detail(f)).stays[0];assert.equal(active.entry_on,'2026-01-02');assert.equal(active.slot_number,1);assert.equal(active.person_profile_id,f.person);assert.equal(active.exit_on,null);assert.equal(active.planned_exit_on,future);
 const event=row(f,"SELECT * FROM occupancy_events WHERE id=?",saved.event_id);
 assert.equal(event.action,'edit_check_in');assert.equal(JSON.parse(event.before_snapshot).entry_on,null);assert.equal(JSON.parse(event.after_snapshot).entry_on,'2026-01-02');assert.deepEqual(row(f,"SELECT * FROM occupancy_events WHERE id=?",previous.id),previous);
 await post(f,{action:'check_out',stay_id:st.id,expected_revision:2,exit_on:today});
 await post(f,{...body,request_id:randomUUID(),expected_revision:3,entry_on:'2026-01-03'},409);
 f.db.close();
});
await test('backdating a check-in across a prior stay is rejected without changing either record',async()=>{
 const f=fixture(),r=await room(f);
 const first=await post(f,input(f,r,{entry_on:'2026-01-02'}));
 await post(f,{action:'check_out',stay_id:first.id,expected_revision:1,exit_on:'2026-01-07'});
 const d=await detail(f);
 const active=await post(f,input(f,d.rooms[0],{entry_on:'2026-02-01'}));
 await post(f,{action:'edit_check_in',stay_id:active.id,expected_revision:1,entry_on:'2026-01-05'},409);
 assert.equal(row(f,'SELECT entry_on FROM occupancy_stays WHERE id=?',active.id).entry_on,'2026-02-01');f.db.close();
});
await test('room photo attach and replacement check scope, owner, revisions and current asset without changing the room',async()=>{
 const f=fixture(),r=await room(f),before=row(f,'SELECT * FROM occupancy_rooms WHERE id=?',r.id);
 const {roomPhotoScope,roomPhotoUpdate}=load('lib/occupancy-room-photo.ts');
 const save=(asset,previous,over={})=>f.db.prepare(roomPhotoUpdate(over.guard||'1')).run(asset,'test/'+asset,'image/jpeg',stamp,'test-actor',over.room||r.id,over.property||f.property,over.owner||owner,over.roomRevision??1,over.propertyRevision??0,previous).changes;
 const firstAsset=randomUUID(),replacement=randomUUID();
 assert.equal(save(firstAsset,null,{owner:'different-owner'}),0);
 assert.equal(save(firstAsset,null,{property:randomUUID()}),0);
 assert.equal(save(firstAsset,null,{roomRevision:2}),0);
 assert.equal(save(firstAsset,null,{propertyRevision:44}),0);
 assert.equal(save(firstAsset,null,{guard:'0'}),0);
 assert.equal(save(firstAsset,null),1);
 assert.equal((await detail(f)).rooms[0].photo_asset_id,firstAsset);
 assert.equal(save(replacement,null),0);
 assert.equal(save(replacement,firstAsset),1);
 assert.equal((await detail(f)).rooms[0].photo_asset_id,replacement);
 assert.deepEqual(row(f,'SELECT * FROM occupancy_rooms WHERE id=?',r.id),before);
 assert.equal(row(f,'SELECT count(*) n FROM occupancy_stays').n,0);
 const get=(asset,ownerId)=>row(f,'SELECT a.asset_id '+roomPhotoScope+' WHERE r.id=? AND r.owner_id=? AND a.asset_id=?',r.id,ownerId,asset);
 assert.equal(get(firstAsset,owner),undefined);
 assert.equal(get(replacement,'different-owner'),undefined);
 assert.equal(get(replacement,owner).asset_id,replacement);
 f.db.prepare("UPDATE properties SET archived_at=? WHERE id=?").run(stamp,f.property);
 assert.equal(get(replacement,owner),undefined);
 assert.equal(save(randomUUID(),replacement),0);
 f.db.close();
});
await test('v63 check-in fingerprint remains stable when forecast is omitted',async()=>{const f=fixture(),r=await room(f),body=input(f,r),s=await post(f,body);const oldInput={room_id:r.id,person_profile_id:f.person,person_revision:0,slot_number:1,shift:'',entry_on:today,exit_on:null};const expected=require('node:crypto').createHash('sha256').update(JSON.stringify({action:'check_in',actor:owner,property_id:f.property,property_revision:0,expected_revision:r.revision,input:oldInput})).digest('hex');assert.equal(row(f,'SELECT request_fingerprint FROM occupancy_stays WHERE id=?',s.id).request_fingerprint,expected);f.db.close();});
await test('lost forecast response may be retried after midnight without duplication',async()=>{const f=fixture(),r=await room(f),s=await post(f,input(f,r));const request={action:'plan_checkout',stay_id:s.id,expected_revision:1,planned_exit_on:today,request_id:randomUUID()};await post(f,request);f.now=new Date(Date.parse(stamp)+86400000).toISOString();assert.equal((await post(f,request)).alreadySaved,true);await post(f,{...request,request_id:randomUUID(),expected_revision:2},400);assert.equal(row(f,"SELECT count(*) n FROM occupancy_events WHERE action='plan_checkout'").n,1);f.db.close();});
await test('real same-day checkout releases exactly once and preserves forecast',async()=>{const f=fixture(),r=await room(f),s=await post(f,input(f,r,{planned_exit_on:future}));const out={action:'check_out',stay_id:s.id,expected_revision:1,exit_on:today,request_id:randomUUID()};await post(f,out);assert.equal((await post(f,out)).alreadySaved,true);const d=await detail(f);assert.equal(d.property.occupied_count,0);assert.equal(d.stays[0].planned_exit_on,future);await post(f,{action:'plan_checkout',stay_id:s.id,expected_revision:2,planned_exit_on:null},409);f.db.close();});
await test('unknown arrival remains unknown through forecast and real checkout',async()=>{const f=fixture(),r=await room(f),s=await post(f,input(f,r,{entry_on:null,entry_unknown:true,planned_exit_on:future}));assert.equal((await detail(f)).stays[0].entry_on,null);await post(f,{action:'check_out',stay_id:s.id,expected_revision:1,exit_on:today});assert.equal((await detail(f)).stays[0].entry_on,null);f.db.close();});
await test('invalid/future actual dates and invalid/past forecasts fail before writes',async()=>{const f=fixture(),r=await room(f);for(const planned_exit_on of ['2026-02-30','2025-01-01'])await post(f,input(f,r,{planned_exit_on}),400);await post(f,input(f,r,{entry_on:future}),400);const s=await post(f,input(f,r));await post(f,{action:'check_out',stay_id:s.id,expected_revision:1,exit_on:future},400);assert.equal((await detail(f)).property.occupied_count,1);f.db.close();});
await test('company and cost-center snapshots are atomic, immutable and not rewritten by profile/catalog changes',async()=>{const f=fixture(),r=await room(f),client=randomUUID(),cc=randomUUID();insert(f.db,'clients',{id:client,owner_id:owner,name:'Company at check-in',request_id:randomUUID(),created_by:owner,created_at:stamp});insert(f.db,'cost_centers',{id:cc,owner_id:owner,client_id:client,name:'Center at check-in',request_id:randomUUID(),created_by:owner,created_at:stamp});f.db.prepare('UPDATE person_profiles SET client_id=?,cost_center_id=? WHERE id=?').run(client,cc,f.person);const s=await post(f,input(f,r));let d=(await detail(f)).stays[0];assert.equal(d.client_name,'Company at check-in');assert.equal(d.cost_center_name,'Center at check-in');assert.ok(d.assignment_captured_at);f.db.prepare("UPDATE clients SET name='Renamed company' WHERE id=?").run(client);f.db.prepare("UPDATE cost_centers SET name='Renamed center' WHERE id=?").run(cc);f.db.prepare('UPDATE person_profiles SET client_id=NULL,cost_center_id=NULL,revision=revision+1 WHERE id=?').run(f.person);d=(await detail(f)).stays[0];assert.equal(d.client_name,'Company at check-in');assert.equal(d.cost_center_name,'Center at check-in');assert.throws(()=>f.db.prepare("UPDATE occupancy_stays SET client_name='tampered' WHERE id=?").run(s.id),/occupancy_identity_immutable/);const snapshot=JSON.parse(row(f,'SELECT after_snapshot FROM occupancy_events WHERE stay_id=?',s.id).after_snapshot);assert.equal(snapshot.client_name,'Company at check-in');f.db.close();});
await test('regional guest reads/events hide out-of-scope company snapshots without widening catalogs',async()=>{const f=fixture(),qaSite=require('./fixtures/worksite.cjs').site(f.db,owner);f.db.prepare('UPDATE properties SET worksite_id=? WHERE id=?').run(qaSite.id,f.property);const r=await room(f),client=randomUUID(),cc=randomUUID(),regionalMemberId='synthetic-regional';insert(f.db,'clients',{id:client,owner_id:owner,name:'HIDDEN COMPANY',request_id:randomUUID(),created_by:owner,created_at:stamp});insert(f.db,'cost_centers',{id:cc,owner_id:owner,client_id:client,name:'HIDDEN CENTER',request_id:randomUUID(),created_by:owner,created_at:stamp});f.db.prepare('UPDATE person_profiles SET client_id=?,cost_center_id=? WHERE id=?').run(client,cc,f.person);const s=await post(f,input(f,r));insert(f.db,'app_members',{user_id:regionalMemberId,email:'manutencao@example.invalid',display_name:'Synthetic regional',role:'maintenance_lead',status:'active',revision:1,requested_at:stamp,approved_at:stamp});await require('./fixtures/worksite.cjs').scoped(f.db,qaSite.id,reg.runWithRegionalAccess,new Request('https://synthetic.local/api/occupancy',{headers:{'oai-authenticated-user-id':regionalMemberId,'oai-authenticated-user-email':'manutencao@example.invalid'}}),f.d1,async()=>{const read=(sql,...args)=>f.db.prepare(reg.scopedSelect(sql)).all(...reg.scopedReadArgs(args));const rows=read('SELECT * FROM occupancy_stays WHERE id=?',s.id);assert.equal(rows.length,1);assert.equal(rows[0].client_id,null);assert.equal(rows[0].cost_center_name,null);assert.equal(rows[0].assignment_unavailable,1);const events=JSON.stringify(read('SELECT * FROM occupancy_events WHERE stay_id=?',s.id));for(const secret of [client,cc,'HIDDEN COMPANY','HIDDEN CENTER'])assert.ok(!events.includes(secret));assert.equal(read('SELECT id FROM clients WHERE id=?',client).length,0);});assert.equal((await detail(f)).stays[0].client_name,'HIDDEN COMPANY');f.db.close();});
await test('new migration leaves legacy stays and old immutable events unchanged',async()=>{const legacyIndex=migrations.findIndex(name=>name.startsWith('0038_'));const f=fixture(legacyIndex);const r=await room(f);const raw={id:randomUUID(),owner_id:owner,property_id:f.property,room_id:r.id,state_code:'PA',worksite_id:null,scope_version:0,room_name:row(f,'SELECT name FROM occupancy_rooms WHERE id=?',r.id).name,slot_number:1,person_profile_id:f.person,person_name:row(f,'SELECT display_name FROM person_profiles WHERE id=?',f.person).display_name,person_title:'Synthetic role',shift:'',entry_on:today,exit_on:null,revision:1,last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic',actor_user_id:owner,actor_name:'Synthetic',created_at:stamp,updated_at:stamp};insert(f.db,'occupancy_stays',raw);const events=JSON.stringify(f.db.prepare('SELECT * FROM occupancy_events').all());for(const migration of migrations.slice(legacyIndex).filter(name=>!name.startsWith('0051_')))f.db.exec(fs.readFileSync(root+'/drizzle/'+migration,'utf8'));const stay=(await detail(f)).stays[0];assert.equal(stay.assignment_captured_at,null);assert.equal(stay.client_id,null);assert.equal(stay.planned_exit_on,null);assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM occupancy_events').all()),events);assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);f.db.close();});

await test('night counts: checkout excluded, same-day zero, actual/future split, unknown arrival and inclusive period bounds',()=>{
 const base={entry_on:'2026-10-08',exit_on:'2026-10-10',planned_exit_on:null};
 assert.deepEqual(lodgingStayNights(base,'2026-10-01','2026-10-31','2026-10-12'),{realized:2,forecast:0,unknown_entry:0});
 assert.equal(lodgingStayNights({...base,exit_on:'2026-10-08'},'2026-10-01','2026-10-31','2026-10-12').realized,0);
 assert.deepEqual(lodgingStayNights({...base,exit_on:null,planned_exit_on:'2026-10-12'},'2026-10-01','2026-10-31','2026-10-10'),{realized:2,forecast:2,unknown_entry:0});
 assert.deepEqual(lodgingStayNights({...base,entry_on:null,exit_on:null,planned_exit_on:'2026-10-12'},'2026-10-01','2026-10-31','2026-10-10'),{realized:0,forecast:0,unknown_entry:1});
 assert.equal(lodgingStayNights(base,'2026-10-09','2026-10-09','2026-10-12').realized,1);
 assert.equal(lodgingStayNights(base,'2026-10-10','2026-10-10','2026-10-12').realized,0);
 assert.equal(lodgingStayNights({...base,entry_on:'2026-10-15',exit_on:null},'2026-10-01','2026-10-31','2026-10-12').realized,0);
 assert.deepEqual(lodgingStayNights({...base,exit_on:null,planned_exit_on:'2026-10-09'},'2026-10-01','2026-10-31','2026-10-12'),{realized:4,forecast:0,unknown_entry:0});
});
await test('transfer boundary and repeated source rows never double count; all group totals and company/CC filters agree',()=>{
 const base={person_profile_id:'p',person_name:'Person',person_title:'Role',planned_exit_on:null,assignment_captured_at:stamp,assignment_unavailable:false,control_number:1,cost_center_id:'cc1',cost_center_name:'CC1'};
 const a={...base,id:'a',property_id:'house1',property_name:'House 1',client_id:'company1',client_name:'Company 1',entry_on:'2026-10-08',exit_on:'2026-10-10'};
 const b={...base,id:'b',property_id:'house2',property_name:'House 2',client_id:'company2',client_name:'Company 2',cost_center_id:'cc2',entry_on:'2026-10-10',exit_on:'2026-10-12'};
 const report=makeLodgingReport([a,b,a],'2026-10-01','2026-10-31','2026-10-12');assert.equal(report.totals.realized,4);assert.equal(report.totals.stays,2);assert.equal(report.people.length,1);assert.equal(report.people[0].realized,4);
 for(const key of ['people','properties','companies'])assert.equal(report[key].reduce((n,r)=>n+r.realized,0),4);
 assert.equal(makeLodgingReport([a,b],'2026-10-01','2026-10-31','2026-10-12','company1').totals.realized,2);
 assert.equal(makeLodgingReport([a,b],'2026-10-01','2026-10-31','2026-10-12','','cc2').totals.realized,2);
 const hidden=makeLodgingReport([{...a,client_id:null,client_name:null,cost_center_id:null,cost_center_name:null,assignment_unavailable:true}],'2026-10-01','2026-10-31','2026-10-12');assert.equal(hidden.clients.length,0);assert.equal(hidden.cost_centers.length,0);assert.equal(hidden.companies[0].name,'Empresa fora deste acesso');
});
await test('report API reads complete scoped source, uses requested period, and rejects invalid query',async()=>{
 const f=fixture(),r=await room(f);await post(f,input(f,r,{entry_on:'2026-01-08',exit_on:'2026-01-10'}));
 const res=await f.api.GET(new Request('https://synthetic.local/api/occupancy?report=nights&from=2026-01-01&to=2026-01-31&property_id='+f.property));assert.equal(res.status,200);const report=await res.json();assert.equal(report.totals.realized,2);assert.equal(report.properties.length,1);assert.ok(!JSON.stringify(report).includes('actor_user_id'));
 assert.equal((await f.api.GET(new Request('https://synthetic.local/api/occupancy?report=nights&from=2026-02-30&to=2026-03-01'))).status,400);
 assert.equal((await f.api.GET(new Request('https://synthetic.local/api/occupancy?report=nights&from=2026-03-02&to=2026-03-01'))).status,400);f.db.close();
});
console.log(`${count} tests passed; synthetic in-memory data only.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
