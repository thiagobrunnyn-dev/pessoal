// Real handlers, migrations and SQLite constraints. Synthetic in-memory records only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..'),cache={},OWNER='synthetic-vacancies-owner';
function load(file){
 file=path.resolve(root,file);if(cache[file])return cache[file].exports;
 const module={exports:{}};cache[file]=module;
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const req=id=>{if(id==='cloudflare:workers')return {env:{}};if(id.startsWith('.')){const p=path.resolve(path.dirname(file),id);return load(p+(path.extname(p)?'':'.ts'));}return require(id);};
 new Function('require','module','exports',js)(req,module,module.exports);return module.exports;
}
const {createOccupancyApi}=load('lib/occupancy-api.ts'),regional=load('lib/regional-access.ts'),{RequestError}=load('lib/http-security.ts');
const stamp=new Date().toISOString(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem'}).format(new Date());
const migrations=fs.readdirSync(root+'/drizzle').filter(name=>/^\d{4}_.*\.sql$/.test(name)).sort();
function insert(db,table,data){const keys=Object.keys(data);return db.prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(data));}
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');for(const name of migrations)db.exec(fs.readFileSync(root+'/drizzle/'+name,'utf8'));
 const f={db,property:randomUUID(),anonymous:false,revoked:false,afterAll:null,beforeBatch:null,batches:0,queries:[]};
 const property=(id,state='PA',owner=OWNER)=>insert(db,'properties',{id,owner_id:owner,name:'Synthetic property',address:'Synthetic address',state_code:state,created_at:stamp});
 f.seedProperty=property;property(f.property);
 f.person=()=>{const id=randomUUID();insert(db,'person_profiles',{id,owner_id:OWNER,directory:'guest',display_name:'SYNTHETIC '+id,job_title:'SYNTHETIC ROLE',state_code:'PA',created_by_user_id:OWNER,updated_by_user_id:OWNER,created_at:stamp,updated_at:stamp});return id;};
 const sql=s=>regional.scopedSelect(s),args=a=>regional.scopedReadArgs(a);
 const d1={prepare(query){let params=[];return {sql:query,get args(){return params;},bind(...a){params=a;return this;},async first(){return db.prepare(query).get(...params)||null;},async all(){return {results:db.prepare(query).all(...params)};}};},async batch(statements){
  if(f.beforeBatch)await f.beforeBatch(statements);f.batches++;
  db.exec('BEGIN IMMEDIATE');try{const out=statements.map(s=>({meta:db.prepare(s.sql).run(...s.args)}));db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}
 }};
 f.d1=d1;f.api=createOccupancyApi({getOperator:async()=>f.anonymous?null:{ownerId:OWNER,role:'owner',actor:{userId:OWNER,fullName:'Synthetic operator'}},recheckOperator:async()=>{if(f.revoked)throw new RequestError('Revoked',401);},operatorGuard:()=>regional.regionalWriteGuard(),first:async(query,...a)=>db.prepare(sql(query)).get(...args(a))||null,all:async(query,...a)=>{
  f.queries.push(query);const rows=db.prepare(sql(query)).all(...args(a));if(f.afterAll)await f.afterAll(query,rows);return rows;
 },db:()=>d1,noCache:{'Cache-Control':'private, no-store'},now:()=>new Date(stamp)});
 return f;
}
function body(f,input){return {property_id:f.property,property_revision:0,confirmed:true,request_id:randomUUID(),...input};}
async function post(f,input){const response=await f.api.POST(new Request('https://qa.example/api/occupancy',{method:'POST',headers:{Origin:'https://qa.example','Content-Type':'application/json'},body:JSON.stringify(body(f,input))}));return {status:response.status,data:await response.json()};}
async function room(f,capacity=2){const result=await post(f,{action:'room_create',name:'Synthetic room '+randomUUID(),capacity,capacity_confirmed:capacity!==null});assert.equal(result.status,200,JSON.stringify(result.data));return result.data;}
function checkIn(f,r,person=f.person(),extra={}){return {action:'check_in',room_id:r.id,expected_revision:r.revision,person_profile_id:person,person_revision:0,slot_number:1,shift:'',entry_on:today,exit_on:null,...extra};}
async function read(f,query='property_id='+f.property+'&vacancies=1'){const response=await f.api.GET(new Request('https://qa.example/api/occupancy?'+query));return {status:response.status,data:await response.json(),headers:response.headers};}
function barrier(f){let count=0,release,timer;const both=new Promise((resolve,reject)=>{release=()=>{clearTimeout(timer);resolve();};timer=setTimeout(()=>reject(Error('Both concurrent requests must reach the write barrier')),5000);});f.beforeBatch=async()=>{if(++count===2)release();await both;};return ()=>{clearTimeout(timer);f.beforeBatch=null;assert.equal(count,2);};}
function activeCount(f){return f.db.prepare('SELECT count(*) n FROM occupancy_stays WHERE exit_on IS NULL').get().n;}
function seedStay(f,r,slot,person){const p=f.db.prepare('SELECT display_name,job_title FROM person_profiles WHERE id=?').get(person),name=f.db.prepare('SELECT name FROM occupancy_rooms WHERE id=?').get(r.id).name;insert(f.db,'occupancy_stays',{id:randomUUID(),owner_id:OWNER,property_id:f.property,room_id:r.id,state_code:'PA',scope_version:0,room_name:name,slot_number:slot,person_profile_id:person,person_name:p.display_name,person_title:p.job_title,shift:'',entry_on:today,revision:1,last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic',actor_user_id:OWNER,actor_name:'Synthetic',created_at:stamp,updated_at:stamp});}
const results=[];async function test(name,fn){try{await fn();results.push(true);console.log('PASS '+name);}catch(error){results.push(false);console.error('FAIL '+name+'\n'+error.stack);}}
(async()=>{
 await test('old GET shape stays unchanged and vacancy reads never mutate data',async()=>{
  const f=fixture(),r=await room(f);assert.equal((await post(f,checkIn(f,r))).status,200);
  const before=f.db.prepare('SELECT total_changes() n').get().n,batches=f.batches;
  const old=(await read(f,'property_id='+f.property)).data;
  assert.ok(!Object.hasOwn(old,'vacancies'));
  assert.ok(!Object.hasOwn(old.stays[0],'current_bed_occupant'));
  const response=await read(f);assert.equal(response.status,200);assert.equal(response.data.vacancies.totals.occupied,1);assert.equal(response.data.vacancies.totals.available,1);
  assert.equal(f.db.prepare('SELECT total_changes() n').get().n,before);assert.equal(f.batches,batches);assert.match(response.headers.get('cache-control'),/no-store/);
  assert.equal(response.data.stays[0].current_bed_occupant,true);
  assert.ok(!JSON.stringify(response.data.vacancies).includes('person_profile_id'));f.db.close();
 });
 await test('unknown, confirmed-zero and confirmed-available capacities remain distinct',async()=>{
  const f=fixture(),unknown=await room(f,null),empty=await room(f,0),known=await room(f,3),response=await read(f);
  assert.equal(response.status,200);const v=response.data.vacancies;
  assert.equal(v.rooms.find(r=>r.id===unknown.id).beds,null);assert.deepEqual(v.rooms.find(r=>r.id===empty.id).beds,[]);assert.equal(v.rooms.find(r=>r.id===known.id).beds.length,3);
  assert.equal(v.unconfirmed_rooms,1);assert.equal(v.totals.available,3);assert.equal(v.totals.reserved,0);assert.equal(v.totals.blocked,0);f.db.close();
 });
 await test('query rejects missing property, duplicate flags and incompatible detail/report filters',async()=>{
  const f=fixture();for(const query of ['vacancies=1','property_id='+f.property+'&vacancies=0','property_id='+f.property+'&vacancies=1&vacancies=1','property_id='+f.property+'&vacancies=1&catalog=1','property_id='+f.property+'&vacancies=1&room_id='+randomUUID(),'property_id='+f.property+'&vacancies=1&report=nights'])assert.equal((await read(f,query)).status,400);
  f.anonymous=true;assert.equal((await read(f)).status,401);f.db.close();
 });
 await test('owner and regional property boundaries apply before returning vacancies',async()=>{
  const f=fixture(),foreign=randomUUID(),mg=randomUUID(),uid='supabase:33333333-3333-4333-8333-333333333333';
  f.seedProperty(foreign,'PA','other-owner');f.seedProperty(mg,'MG');await room(f);
  assert.equal((await read(f,'property_id='+foreign+'&vacancies=1')).status,404);
  insert(f.db,'app_members',{user_id:uid,email:'regional@example.test',display_name:'Regional QA',role:'maintenance_lead',status:'active',revision:0,requested_at:stamp});
  await regional.runWithRegionalAccess(new Request('https://qa.example/api/occupancy',{headers:{'oai-authenticated-user-id':uid,'oai-authenticated-user-email':'regional@example.test'}}),f.d1,async()=>{
   assert.equal((await read(f)).status,200);assert.equal((await read(f,'property_id='+mg+'&vacancies=1')).status,404);assert.equal((await read(f,'property_id='+foreign+'&vacancies=1')).status,404);
  });f.db.close();
 });
 await test('property scope change or revocation during reading fails closed',async()=>{
  for(const change of ['scope','revocation']){
   const f=fixture();await room(f);let changed=false;
   f.afterAll=query=>{if(!changed&&query.includes('active_bed_stays')){changed=true;if(change==='scope')f.db.prepare("UPDATE properties SET state_code='MG',revision=revision+1 WHERE id=?").run(f.property);else f.revoked=true;}};
   assert.equal((await read(f)).status,change==='scope'?409:401);f.db.close();
  }
 });
 await test('complete current claims remain exact even when the historical roster is truncated',async()=>{
  const f=fixture(),rooms=[];for(let i=0;i<11;i++)rooms.push(await room(f,200));
  f.db.exec('BEGIN IMMEDIATE');try{for(let i=0;i<2001;i++)seedStay(f,rooms[Math.floor(i/200)],i%200+1,f.person());f.db.exec('COMMIT');}catch(error){f.db.exec('ROLLBACK');throw error;}
  const response=await read(f);assert.equal(response.status,200);assert.equal(response.data.truncated,true);assert.equal(response.data.stays.length,2000);
  assert.equal(response.data.vacancies.totals.occupied,2001);assert.equal(response.data.vacancies.totals.available,199);
  const query=f.queries.find(query=>query.includes('active_bed_stays'));assert.ok(query.includes('json_group_array'));assert.ok(query.includes('occupied_count'));assert.doesNotMatch(query,/LIMIT/i);f.db.close();
 });
 await test('counts and slot identities use the same snapshot if a new check-in follows the read',async()=>{
  const f=fixture(),r=await room(f),person=f.person();let inserted=false;
  f.afterAll=query=>{if(!inserted&&query.includes('active_bed_stays')){inserted=true;seedStay(f,r,1,person);}};
  const first=await read(f);assert.equal(first.status,200);assert.equal(first.data.rooms[0].occupied_count,0);assert.equal(first.data.vacancies.totals.occupied,0);
  assert.equal(first.data.stays[0].current_bed_occupant,false);
  const next=await read(f);assert.equal(next.data.rooms[0].occupied_count,1);assert.equal(next.data.vacancies.totals.occupied,1);
  assert.equal(next.data.stays[0].current_bed_occupant,true);f.db.close();
 });
 await test('an occupied bed only identifies the stay in its snapshot, even under immediate turnover',async()=>{
  const f=fixture(),r=await room(f),previousStay=randomUUID(),replacement=f.person();
  seedStay(f,r,1,replacement);
  f.afterAll=(query,rows)=>{
   if(query.includes('active_bed_stays'))rows[0].active_bed_stays=JSON.stringify([[1,previousStay]]);
  };
  const first=await read(f);
  assert.equal(first.data.vacancies.totals.occupied,1);
  assert.equal(first.data.stays[0].person_profile_id,replacement);
  assert.equal(first.data.stays[0].current_bed_occupant,false);
  f.afterAll=null;
  const next=await read(f);
  assert.equal(next.data.stays[0].current_bed_occupant,true);f.db.close();
 });
 await test('malformed, duplicate or out-of-capacity slot metadata never becomes a free bed',async()=>{
  const id=randomUUID();
  for(const beds of ['not-json','[1]',JSON.stringify([[1,id],[1,randomUUID()]]),JSON.stringify([[999,id]])]){
   const f=fixture();await room(f);f.afterAll=(query,rows)=>{if(query.includes('active_bed_stays')){rows[0].active_bed_stays=beds;try{rows[0].occupied_count=JSON.parse(beds).length;}catch{}}};
   assert.equal((await read(f)).status,503);f.db.close();
  }
 });
 await test('concurrent distinct check-ins for one slot commit exactly one stay and one event',async()=>{
  const f=fixture(),r=await room(f),a=checkIn(f,r),b=checkIn(f,r),before=f.db.prepare("SELECT count(*) n FROM occupancy_events WHERE action='check_in'").get().n,done=barrier(f);
  const results=await Promise.all([post(f,a),post(f,b)]);done();assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(activeCount(f),1);
  assert.equal(f.db.prepare("SELECT count(*) n FROM occupancy_events WHERE action='check_in'").get().n,before+1);f.db.close();
 });
 await test('concurrent check-ins cannot place the same person in two rooms',async()=>{
  const f=fixture(),a=await room(f),b=await room(f),person=f.person(),done=barrier(f);
  const results=await Promise.all([post(f,checkIn(f,a,person)),post(f,checkIn(f,b,person))]);done();assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(activeCount(f),1);f.db.close();
 });
 await test('two simultaneous exact retries return the same stay without duplicate audit',async()=>{
  const f=fixture(),r=await room(f),request={...checkIn(f,r),request_id:randomUUID()},done=barrier(f);
  const results=await Promise.all([post(f,request),post(f,request)]);done();assert.deepEqual(results.map(r=>r.status),[200,200]);assert.equal(results[0].data.id,results[1].data.id);assert.equal(results.filter(r=>r.data.alreadySaved===true).length,1);
  assert.equal(activeCount(f),1);assert.equal(f.db.prepare("SELECT count(*) n FROM occupancy_events WHERE action='check_in'").get().n,1);f.db.close();
 });
 await test('interval triggers reject concurrent overlapping closed stays too',async()=>{
  const f=fixture(),r=await room(f),end=today,start=new Date(Date.parse(today+'T12:00:00Z')-86400000).toISOString().slice(0,10),done=barrier(f);
  const results=await Promise.all([post(f,checkIn(f,r,f.person(),{entry_on:start,exit_on:end})),post(f,checkIn(f,r,f.person(),{entry_on:start,exit_on:end}))]);done();
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(f.db.prepare('SELECT count(*) n FROM occupancy_stays').get().n,1);f.db.close();
 });
 console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));if(results.some(result=>!result))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
