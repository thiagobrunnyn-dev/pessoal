// Exercise the real route on the migrated in-memory schema with private objects in RAM.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {randomUUID}=require('node:crypto'),{crc32,deflateSync}=require('node:zlib');
const {PDFDocument}=require('pdf-lib');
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
const route=load('app/api/property-services/route.ts');
const {runWithRegionalAccess,REGIONAL_EMAIL}=load('lib/regional-access.ts');
const origin='https://local.invalid',property=randomUUID(),other=randomUUID(),now=new Date().toISOString();
const qaSite=require('./fixtures/worksite.cjs').site(sqlite,owner);
for(const id of [property,other])sqlite.prepare('INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,created_at) VALUES(?,?,?,?,?,?,?)')
 .run(id,owner,'Local','Local',id===property?'PA':'MA',id===property?qaSite.id:null,now);
const count=table=>sqlite.prepare('SELECT count(*) n FROM '+table).get().n;
function healthy(){
 const files=sqlite.prepare('SELECT object_key FROM property_service_files').all();
 assert.deepEqual([...objects.keys()].sort(),files.map(file=>file.object_key).sort());
}
async function pdf(size){
 const doc=await PDFDocument.create();doc.addPage([size,100]);
 return new File([await doc.save()],'local.pdf',{type:'application/pdf'});
}
function png(color,metadata='private'){
 function chunk(kind,data){
  const part=Buffer.concat([Buffer.from(kind),data]),buf=Buffer.alloc(data.length+12);
  buf.writeUInt32BE(data.length);part.copy(buf,4);buf.writeUInt32BE(crc32(part),buf.length-4);return buf;
 }
 const bytes=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000001000000010800000000','hex')),
  chunk('tEXt',Buffer.from('Comment\0'+metadata)),chunk('IDAT',deflateSync(Buffer.from([0,color]))),chunk('IEND',Buffer.alloc(0))]);
 return new File([bytes],'foto.png',{type:'image/png'});
}
let file;
function form(values={},files=[file],extra={}){
 const f=new FormData();
 const fields={action:'create',request_id:randomUUID(),confirmed:'yes',expected_revision:'0',...extra};
 for(const [key,value]of Object.entries(fields))f.set(key,value);
 if(['create','update'].includes(fields.action))f.set('values',JSON.stringify({property_id:property,service_kind:'pest_control',
  performed_on:'2025-01-12',due_on:'2025-06-12',due_confirmed:true,responsible:'Local',certificate_number:'AAA 001',...values}));
 for(const item of files)f.append('files',item);
 return f;
}
async function post(body,status=200){
 const response=await route.POST(new Request(origin+'/api/property-services',{method:'POST',headers:{origin},body}));
 const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
}
async function duplicate(body){
 const before=count('property_services'),events=count('property_service_events');
 const data=await post(body,409);
 assert.match(data.error,/já está registrado/);
 assert.deepEqual(Object.keys(data),['error']);assert.ok(!data.error.includes(property));
 assert.equal(count('property_services'),before);assert.equal(count('property_service_events'),events);
 healthy();
}
(async()=>{
 file=await pdf(200);
 const initial=form(),a=await post(initial);
 assert.deepEqual(await post(initial),{...a,alreadySaved:true});
 const renamed=new File([file],'renomeado.pdf',{type:'application/pdf'});
 await duplicate(form({certificate_number:' AAa001 '},[renamed]));
 assert.equal(objects.size,1);assert.equal(count('property_services'),1);
 console.log('PASS repeated request is idempotent and independent duplicate PDF returns a private 409');
 await post(form({},[await pdf(201)]));
 await post(form({certificate_number:'AAA01'}));
 await post(form({property_id:other}));
 await post(form({service_kind:'water_tank'}));
 await post(form({performed_on:'2025-01-11'}));
 await post(form({},[]));await post(form({},[]));
 await post(form({certificate_number:''}));await post(form({certificate_number:''}));
 const edited=await post(form({notes:'Correção'},[file],{action:'update',id:a.id,expected_revision:'1',reason:'Revisão'}));
 await post(form({},[],{action:'archive',id:a.id,expected_revision:String(edited.revision),reason:'Revisão'}));
 assert.notEqual((await post(form())).id,a.id);healthy();
 console.log('PASS changed bytes, number, property, kind, date, missing identifiers, edits and archived records');
 const images={certificate_number:'IM-01'};
 await post(form(images,[png(1),png(2)]));
 await duplicate(form(images,[png(2,'changed'),png(1)]));
 await post(form(images,[png(1)]));await post(form(images,[png(1),png(1)]));
 await duplicate(form(images,[png(1),png(1)]));healthy();
 console.log('PASS photos compare sanitized contents within one version, order-independent with multiplicity');
 const before=count('property_services'),race={certificate_number:'CON-01'};
 const current={make_current:'yes',schedule_revision:'0'};
 let winner;
 beforePut=async()=>{winner=await post(form(race,[file],current));};
 const loser=await post(form(race,[file],current),409);
 assert.match(loser.error,/já está registrado/);
 assert.equal(count('property_services'),before+1);
 assert.equal(sqlite.prepare('SELECT record_id FROM property_service_schedule').get().record_id,winner.id);
 assert.equal(count('property_service_schedule'),1);healthy();
 const same=form({certificate_number:'CON-02'});
 beforePut=async()=>{winner=await post(same);};
 assert.deepEqual(await post(same),{...winner,alreadySaved:true});healthy();
 console.log('PASS competing writes between preflight and batch preserve a single record, upload and schedule');
 const previous=actor;actor=null;await post(form(),401);actor=previous;
 const base=count('property_services');
 const epoch=sqlite.prepare("INSERT OR IGNORE INTO regional_epoch(id,version) VALUES(1,1)");epoch.run();
 const member=randomUUID();
 sqlite.prepare("INSERT INTO app_members(user_id,email,display_name,role,status,revision,requested_at) VALUES(?,?,?,'maintenance_lead','active',0,?)")
  .run(member,REGIONAL_EMAIL,'Local',now);
 actor={userId:member,email:REGIONAL_EMAIL,fullName:'Local',displayName:'Local'};
 await require('./fixtures/worksite.cjs').scoped(sqlite,qaSite.id,runWithRegionalAccess,new Request(origin,{headers:{'oai-authenticated-user-id':member,'oai-authenticated-user-email':REGIONAL_EMAIL}}),d1,async()=>{
  await duplicate(form());
  await post(form({property_id:other}),404);
 });
 actor=previous;assert.equal(count('property_services'),base);healthy();
 console.log('PASS anonymous and out-of-scope requests cannot probe duplicate documents');
 const realBatch=d1.batch;
 d1.batch=async statements=>realBatch([...statements,d1.prepare('SELECT no_such_column')]);
 await post(form({certificate_number:'ROLLBACK'}),503);
 assert.equal(count('property_services'),base);healthy();
 d1.batch=async statements=>{await realBatch(statements);throw new Error('response lost');};
 const committed=await post(form({certificate_number:'COMMIT'}));
 assert.ok(committed.alreadySaved);assert.equal(count('property_services'),base+1);healthy();
 console.log('PASS failed transaction releases only unreferenced objects, lost response preserves committed files');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>sqlite.close());
