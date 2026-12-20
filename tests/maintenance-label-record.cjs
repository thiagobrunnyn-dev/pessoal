// Real control handlers and D1 migrations. Only in-memory synthetic data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {randomUUID}=require('node:crypto'),{crc32,deflateSync}=require('node:zlib');
const {sqlite,d1}=require('./n8n-service-harness.cjs').database();
const root=path.resolve(__dirname,'..'),cache={},objects=new Map();
let beforePut,actor;
const storage={
 async put(key,bytes){if(beforePut){const run=beforePut;beforePut=null;await run();}objects.set(key,bytes);},
 async delete(key){objects.delete(key);},
 async get(key){return objects.has(key)?{arrayBuffer:async()=>objects.get(key).slice().buffer}:null;}
};
function load(file){
 file=path.resolve(root,file);
 if(cache[file])return cache[file].exports;
 const mod={exports:{}};cache[file]=mod;
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true
 }}).outputText;
 const req=id=>{
  if(id==='cloudflare:workers')return {env:{DB:d1,BUCKET:storage}};
  if(id==='next/navigation')return {};
  if(id.endsWith('app/chatgpt-auth'))return {getChatGPTUser:async()=>actor};
  if(id.startsWith('.'))return load(path.resolve(path.dirname(file),id)+(path.extname(id)?'':'.ts'));
  return require(id);
 };
 new Function('require','module','exports',js)(req,mod,mod.exports);
 return mod.exports;
}
const owner=load('lib/owner-access.ts').SITE_OWNER_ID;
actor={userId:owner,fullName:'Equipe local',displayName:'Equipe local'};
const control=load('app/api/control/route.ts'),photos=load('app/api/equipment-photo/[id]/route.ts');
const {recomputeSchedule}=load('lib/maintenance-schedule.ts'),{equipmentPublicData}=load('lib/equipment-public.ts');
const {runWithRegionalAccess,REGIONAL_EMAIL}=load('lib/regional-access.ts');
const origin='https://local.invalid',equipment=randomUUID(),property=randomUUID(),now=new Date().toISOString();
function png(color){
 function chunk(kind,data){
  const part=Buffer.concat([Buffer.from(kind),data]),buf=Buffer.alloc(data.length+12);
  buf.writeUInt32BE(data.length);part.copy(buf,4);buf.writeUInt32BE(crc32(part),buf.length-4);return buf;
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000001000000010800000000','hex')),
  chunk('tEXt',Buffer.from('Comment\0private metadata')),chunk('IDAT',deflateSync(Buffer.from([0,color]))),chunk('IEND',Buffer.alloc(0))]);
}
const run=(sql,...args)=>sqlite.prepare(sql).run(...args);
run('INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES(?,?,?,?,?,?)',property,owner,'Local','Local','PA',now);
run('INSERT INTO equipment(id,owner_id,property_id,name,location,created_at,public_history_enabled) VALUES(?,?,?,?,?,?,1)',equipment,owner,property,'Local','Local',now);
run("INSERT INTO maintenance_schedule(equipment_id,owner_id,equipment_name,property_name,address,location,updated_at) VALUES(?,?,'Local','Local','Local','Local',?)",equipment,owner,now);
const form=(overrides={},color=1)=>{
 const value=new FormData();
 const current=schedule();
 for(const [key,v] of Object.entries({action:'maintenance_label',equipment_id:equipment,equipment_revision:0,
  request_id:randomUUID(),service_date:'2025-02-28',due_date:'2025-06-30',services:'Lavagem de filtro',technician:'Técnico',
  expected_service_date:current?.last_service_date||'',expected_due_date:current?.due_date||'',update_schedule:'yes',extend_interval:'yes',
  confirmed:'yes',...overrides}))value.set(key,v);
 value.set('label_photo',new Blob([png(color)],{type:'image/png'}),'label.png');return value;
};
const post=async(body,status=200)=>{
 const res=await control.POST(new Request(origin+'/api/control',{method:'POST',headers:{origin},body}));
 const data=await res.json();assert.equal(res.status,status,JSON.stringify(data));return data;
};
const photo=(label,id=equipment)=>photos.GET(new Request(origin+'/api/equipment-photo/'+id+'?label='+label),{params:Promise.resolve({id})});
const detail=async()=>await (await control.GET(new Request(origin+'/api/control?id='+equipment))).json();
const schedule=()=>sqlite.prepare('SELECT * FROM maintenance_schedule WHERE equipment_id=?').get(equipment);
const recompute=()=>recomputeSchedule(owner,equipment,now).run();

(async()=>{
 for(const bad of [{confirmed:'no'},{services:''},{service_date:'2025-02-29'},{due_date:'2025-02-28'},
  {service_date:'3000-01-01',due_date:'3000-02-02'},{due_date:'9999-12-31'},{equipment_revision:''},{extend_interval:'no'}])await post(form(bad),400);
 const unchecked=form();unchecked.delete('expected_service_date');await post(unchecked,400);
 const badPhoto=form();badPhoto.set('label_photo',new Blob(['bad'],{type:'image/png'}));await post(badPhoto,400);
 assert.equal(objects.size,0);
 console.log('PASS required confirmation, actual photo, services and dates');
 const body=form(),first=await post(body);
 assert.equal(first.scheduleUpdated,true);
 assert.equal(schedule().due_date,'2025-06-30');assert.equal(schedule().alert_date,'2025-06-25');assert.equal(schedule().interval_days,122);
 assert.deepEqual(await post(body),{...first,alreadySaved:true});
 assert.deepEqual(await post(form({equipment_revision:1})),{...first,alreadySaved:true});
 await post(form({equipment_revision:1,services:'Outros'}),409);
 await post(form({equipment_revision:0},2),409);
 assert.equal(objects.size,1);
 console.log('PASS custom schedule and idempotency by request or sanitized photo');
 const view=await detail();
 assert.equal(view.labels.length,1);assert.equal(view.labels[0].id,first.id);assert.equal(view.labels[0].services,'Lavagem de filtro');
 assert.equal(view.changes.length,0);assert.equal(view.history.length,0);
 assert.doesNotMatch(JSON.stringify(view),/sha256|maintenance-labels|photo_type.*image\/png/);
 assert.deepEqual((await equipmentPublicData(equipment)).history,[]);
 const image=await photo(first.id);
 assert.equal(image.status,200);assert.match(image.headers.get('cache-control'),/private, no-store/);
 assert.equal(Buffer.from(await image.arrayBuffer()).includes('private metadata'),false);
 assert.equal((await photo(first.id,randomUUID())).status,404);
 assert.equal((await photo('')).status,404);
 const previous=actor;actor=null;assert.equal((await photo(first.id)).status,401);actor=previous;
 await runWithRegionalAccess(new Request(origin,{headers:{'oai-authenticated-user-email':REGIONAL_EMAIL}}),d1,async()=>{
  assert.equal((await photo(first.id)).status,403);
  await post(form({equipment_revision:1},2),403);
 });
 console.log('PASS private sanitized photo, QR isolation, regional and anonymous access');
 const old=await post(form({equipment_revision:1,service_date:'2024-01-15',due_date:'2024-07-15'},2));
 assert.equal(old.scheduleUpdated,false);await recompute();assert.equal(schedule().due_date,'2025-06-30');
 const edit=new FormData();
 for(const [k,v] of Object.entries({action:'edit_equipment',equipment_id:equipment,property_id:property,name:'Local novo',location:'Local',
  expected_revision:2,request_id:randomUUID(),reason:'Nome corrigido',confirmed:'yes'}))edit.set(k,v);
 await post(edit);assert.equal(schedule().due_date,'2025-06-30');assert.equal((await detail()).changes.length,1);
 assert.equal((await detail()).labels.length,2);
 console.log('PASS older label and independent equipment edit preserve the printed due date');
 const visit=randomUUID();
 beforePut=async()=>{
  run(`INSERT INTO maintenance(id,owner_id,equipment_id,service_date,service_time,responsible,checklist,
   created_at,photo_count,request_id,evidence_version,completion_status) VALUES(?,?,?,'2025-04-02','12:00','Local','[]',?,0,?,1,'completed')`,
   visit,owner,equipment,now,randomUUID());
  await recompute();
 };
 const concurrent=form({equipment_revision:3,service_date:'2025-04-02'},3);
 await post(concurrent,409);assert.equal(objects.size,2);assert.equal(schedule().cycle_id,visit);
 await post(concurrent,409);
 const sameDay=await post(form({equipment_revision:3,service_date:'2025-04-02'},3));
 assert.equal(sameDay.scheduleUpdated,false);assert.ok(sameDay.scheduleNotice);
 assert.equal(schedule().due_date,'2025-07-01');assert.equal(schedule().interval_days,90);
 run('UPDATE maintenance SET is_test=1 WHERE id=?',visit);
 run(`INSERT INTO maintenance(id,owner_id,equipment_id,service_date,service_time,responsible,checklist,
   created_at,photo_count,request_id,evidence_version,completion_status) VALUES(?,?,?,'2025-04-02','12:00','Local','[]',?,0,?,2,'completed')`,
   randomUUID(),owner,equipment,now,randomUUID());
 await recompute();assert.equal(schedule().cycle_id,'baseline:'+equipment+':2025-02-28');assert.equal(schedule().interval_days,122);
 console.log('PASS concurrent visit, same-day precedence and complete evidence rules');
 const initial=schedule();
 const history=form({equipment_revision:4,service_date:'2025-03-25',services:'Troca do capacitor'},4);
 for(const field of ['expected_due_date','expected_service_date','update_schedule','extend_interval'])history.delete(field);
 assert.equal((await post(history)).scheduleUpdated,false);assert.deepEqual(schedule(),initial);
 const changedDecision=history;changedDecision.set('update_schedule','yes');changedDecision.set('expected_due_date',initial.due_date);
 changedDecision.set('expected_service_date',initial.last_service_date);await post(changedDecision,409);
 await post(form({equipment_revision:5,expected_due_date:'2025-06-29'},5),409);
 const conflict=await post(form({equipment_revision:5,due_date:'2027-12-31'},5));
 assert.equal(conflict.scheduleUpdated,false);assert.ok(conflict.scheduleNotice);assert.deepEqual(schedule(),initial);
 console.log('PASS history by default, explicit review of extensions, stale date protection and conflicting same-day labels');
 const second=randomUUID();
 run('INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES(?,?,?,?,?,?)',second,owner,'Destino','Rua B','PA',now);
 const move=async(expected,id,baseline)=>{
  edit.set('request_id',randomUUID());edit.set('expected_revision',String(expected));edit.set('property_id',id);
  if(baseline!==undefined)edit.set('baseline_date',baseline);
  await post(edit);
 };
 await move(6,second);assert.equal(schedule().property_name,'Destino');assert.equal(schedule().address,'Rua B');
 assert.equal(schedule().due_date,initial.due_date);assert.equal(schedule().cycle_id,initial.cycle_id);
 assert.equal(JSON.parse(sqlite.prepare('SELECT after_snapshot FROM equipment_changes WHERE id=?').get(first.id).after_snapshot).property_id,property);
 await move(7,second,'2025-03-03');await move(8,second,initial.last_service_date);
 assert.equal(schedule().interval_days,90);assert.notEqual(schedule().due_date,initial.due_date);
 console.log('PASS moving the unit retains its schedule and previous location, explicit change of reference retires old deadlines');
 const renewed=await post(form({equipment_revision:9,service_date:'2025-04-05',due_date:'2025-06-25',extend_interval:'no'},6));
 assert.equal(renewed.scheduleUpdated,true);assert.equal(schedule().interval_days,81);
 run("UPDATE equipment_changes SET after_snapshot='{' WHERE id=?",renewed.id);
 await recompute();assert.equal(schedule().due_date,'2025-06-25');
 assert.equal((await detail()).item.id,equipment);assert.equal((await photo(renewed.id)).status,404);
 assert.equal((await photo(first.id)).status,200);
 run('DELETE FROM maintenance_schedule WHERE equipment_id=?',equipment);
 assert.equal((await photo(first.id)).status,200);
 const missing=await post(form({equipment_revision:10,service_date:'2025-04-07'},7));
 assert.equal(missing.scheduleUpdated,false);assert.ok(missing.scheduleNotice);assert.equal(schedule(),undefined);
 assert.equal((await photo(missing.id)).status,200);
 console.log('PASS corrupted snapshot and missing schedule never hide other valid labels or create an unverified cycle');
 run('UPDATE equipment SET archived_at=? WHERE id=?',now,equipment);
 await post(form({equipment_revision:11},8),404);assert.equal((await photo(first.id)).status,404);
 console.log('PASS archived equipment rejects changes and image access');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>sqlite.close());
