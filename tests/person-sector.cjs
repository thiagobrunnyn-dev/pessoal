// Real profile handlers and migrations; synthetic records in an isolated SQLite database.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{randomUUID,createHash}=require('node:crypto');
const root=path.resolve(__dirname,'..'),OWNER='synthetic-sector-owner',OTHER='synthetic-other-owner';
const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
const migrations=fs.readdirSync(path.join(root,'drizzle')).filter(name=>/^\d{4}.*\.sql$/.test(name)).sort();
for(const name of migrations.filter(name=>!name.startsWith('0056_')))sqlite.exec(fs.readFileSync(path.join(root,'drizzle',name),'utf8'));
const now='2026-12-07T10:00:00.000Z',legacyId=randomUUID(),guestId=randomUUID();
const run=(sql,...args)=>sqlite.prepare(sql).run(...args),get=(sql,...args)=>sqlite.prepare(sql).get(...args);
function seed(id,owner,directory='collaborator',state='PA'){
 run('INSERT INTO person_profiles(id,owner_id,directory,display_name,job_title,state_code,status,revision,created_by_user_id,created_at,updated_by_user_id,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?,?,?)',id,owner,directory,'PESSOA SINTÉTICA '+id,'TÉCNICO',state,'active',owner,now,owner,now);
}
seed(legacyId,OWNER);seed(guestId,OWNER,'guest');
const legacyBefore=get('SELECT * FROM person_profiles WHERE id=?',legacyId);
const priorStructures=sqlite.prepare("SELECT type,name,sql FROM sqlite_master WHERE tbl_name='person_profiles' AND type IN('index','trigger') ORDER BY type,name").all();
const migration=fs.readFileSync(path.join(root,'drizzle','0056_people_sector.sql'),'utf8');
assert.match(migration,/^ALTER TABLE `person_profiles` ADD `sector` text[^;]*;\s*$/);
assert.doesNotMatch(migration,/DROP|UPDATE|DELETE|INSERT|CREATE TABLE/i);
sqlite.exec(migration);
assert.deepEqual({...get('SELECT * FROM person_profiles WHERE id=?',legacyId)},{...legacyBefore,sector:null});
assert.deepEqual(sqlite.prepare("SELECT type,name,sql FROM sqlite_master WHERE tbl_name='person_profiles' AND type IN('index','trigger') ORDER BY type,name").all(),priorStructures);
assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);

const ownerActor={userId:OWNER,email:'owner@example.test',displayName:'Owner QA',fullName:'Owner QA'};
const regionalActor={userId:'supabase:22222222-2222-4222-8222-222222222222',email:'regional@example.test',displayName:'Regional QA',fullName:'Regional QA',passwordSession:true,passwordSessionRevision:0};
let actor=ownerActor,beforeBatch=null,failEvent=false;
run("INSERT INTO app_members(user_id,email,display_name,role,status,revision,requested_at) VALUES(?,?,?,'maintenance_lead','active',0,?)",regionalActor.userId,regionalActor.email,'Regional QA',now);
class Statement{
 constructor(sql,args=[]){this.sql=sql;this.args=args;}
 bind(...args){return new Statement(this.sql,args);}
 async first(){return sqlite.prepare(this.sql).get(...this.args)||null;}
 async all(){return {results:sqlite.prepare(this.sql).all(...this.args)};}
 async run(){return {meta:sqlite.prepare(this.sql).run(...this.args)};}
}
const d1={prepare:sql=>new Statement(sql),batch:async statements=>{
 if(beforeBatch){const hook=beforeBatch;beforeBatch=null;await hook();}
 sqlite.exec('BEGIN IMMEDIATE');
 try{
  const results=statements.map(s=>{if(failEvent&&s.sql.startsWith('INSERT INTO person_profile_events'))throw Error('Synthetic audit failure');return {meta:sqlite.prepare(s.sql).run(...s.args)};});
  sqlite.exec('COMMIT');return results;
 }catch(error){sqlite.exec('ROLLBACK');throw error;}
}};
const cache={};
function load(file){
 file=path.resolve(root,file);if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'));if(cache[file])return cache[file].exports;
 const module={exports:{}};cache[file]=module;
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const req=id=>{
  if(id==='cloudflare:workers')return {env:{DB:d1,BUCKET:{put:async()=>{throw Error('No uploads in this suite');}}}};
  if(id==='next/navigation')return {redirect:()=>{throw Error('Unexpected redirect');},notFound:()=>{throw Error('Unexpected not-found');}};
  if(id.endsWith('app/chatgpt-auth'))return {getChatGPTUser:async()=>actor,requireChatGPTUser:async()=>actor};
  if(id.endsWith('owner-access'))return {SITE_OWNER_ID:OWNER};
  if(id.startsWith('.')){const target=path.resolve(path.dirname(file),id);return load(target+(path.extname(target)?'':'.ts'));}
  return require(id);
 };
 new Function('require','module','exports',js)(req,module,module.exports);return module.exports;
}
const people=load('lib/person-profiles.ts'),route=load('app/api/people/route.ts'),region=load('lib/regional-access.ts');
const owner={actor:ownerActor,ownerId:OWNER,role:'owner',title:'Owner',revision:0};
function form(input={}){
 const data=new FormData();
 for(const [key,value]of Object.entries({action:'create',request_id:randomUUID(),confirmed:'yes',directory:'collaborator',display_name:'Pessoa teste',job_title:'Técnico',state_code:'PA',...input}))if(value!==undefined&&value!==null)data.set(key,value instanceof Blob?value:String(value));
 return data;
}
function edit(id,input={}){
 const row=get('SELECT * FROM person_profiles WHERE id=?',id);
 return form({action:'update',id,expected_revision:row.revision,directory:row.directory,display_name:row.display_name,job_title:row.job_title,state_code:row.state_code||'',supervisor_profile_id:row.supervisor_profile_id||'',...input});
}
const count=()=>get('SELECT count(*) n FROM person_profile_events').n;
const save=data=>people.savePersonProfile(owner,data);
const reject=(pending,status=400)=>assert.rejects(pending,error=>error.status===status);
const qaSite=require('./fixtures/worksite.cjs').site(sqlite,OWNER,true);
async function regional(fn){
 const previous=actor;actor=regionalActor;
 const request=new Request('https://qa.example/api/people',{headers:{'oai-authenticated-user-id':actor.userId,'oai-authenticated-user-email':actor.email}});
 try{return await require('./fixtures/worksite.cjs').scoped(sqlite,qaSite.id,region.runWithRegionalAccess,request,d1,fn);}finally{actor=previous;}
}
async function post(data,guests=false){return route.POST(new Request('https://qa.example/api/people'+(guests?'?registry=guests':''),{method:'POST',headers:{origin:'https://qa.example'},body:data}));}
const results=[];
async function test(name,fn){try{await fn();results.push(true);console.log('PASS '+name);}catch(error){results.push(false);console.error('FAIL '+name+'\n'+error.stack);}}

// Exercise the real profile and occupancy writes on this suite's in-memory DB.
async function guestRoom(){
 const api=load('app/api/occupancy/route.ts'),property=randomUUID(),person=randomUUID();
 seed(person,OWNER,'guest');
 run("INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,created_at) VALUES(?,?,'QA','QA','PA',?,?)",property,OWNER,qaSite.id,now);
 const occupancy=async input=>{
  const response=await api.POST(new Request('https://qa.example/api/occupancy',{method:'POST',
   headers:{origin:'https://qa.example','content-type':'application/json'},
   body:JSON.stringify({request_id:randomUUID(),property_id:property,property_revision:0,confirmed:true,...input})}));
  const data=await response.json();assert.equal(response.status,200,data.error);return data;
 };
 const room=await occupancy({action:'room_create',name:'QA',capacity:1,capacity_confirmed:true});
 const checkIn=()=>occupancy({action:'check_in',room_id:room.id,expected_revision:1,entry_on:'2025-01-01',person_profile_id:person,person_revision:0,slot_number:1});
 return {person,checkIn,occupancy};
}

(async()=>{
 await test('additive migration preserves rows, indexes, triggers and foreign keys',async()=>{
  assert.equal(get('SELECT count(*) n FROM person_profiles').n,2);
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',guestId).sector,null);
 });
 let staff;
 await test('staff sector is normalized, audited and present in the authorized directory',async()=>{
  const result=await save(form({sector:'  logística  ',client_id:qaSite.client,cost_center_id:qaSite.id}));staff=result.id;
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,'LOGÍSTICA');
  const event=get('SELECT after_snapshot FROM person_profile_events WHERE profile_id=?',staff);
  assert.equal(JSON.parse(event.after_snapshot).sector,'LOGÍSTICA');
  const directory=await people.personDirectory(owner),dto=directory.profiles.find(p=>p.id===staff);
  assert.equal(dto.sector,'LOGÍSTICA');assert.ok(!('private_cpf'in dto));
  assert.equal(directory.profiles.find(p=>p.id===legacyId).sector,null);
 });
 await test('omitted sector preserves the exact value and an explicit blank clears it',async()=>{
  run('UPDATE person_profiles SET sector=? WHERE id=?','Legado misto',staff);
  await save(edit(staff,{job_title:'Outra função'}));
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,'Legado misto');
  await save(edit(staff,{sector:'   '}));assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,null);
 });
 await test('legacy fingerprint is unchanged and a retry never erases a later sector',async()=>{
  const data=form(),expected=createHash('sha256').update(JSON.stringify({action:'create',id:null,expected_revision:0,reason:'',actor:OWNER,directory:'collaborator',display_name:'Pessoa teste',job_title:'Técnico',state_code:'PA',supervisor_profile_id:null,app_member_user_id:null,photo:null})).digest('hex');
  const result=await save(data),event=get('SELECT request_fingerprint FROM person_profile_events WHERE request_id=?',data.get('request_id'));
  assert.equal(event.request_fingerprint,expected);
  await save(edit(result.id,{sector:'Operações'}));
  const before=count(),replay=await save(data);
  assert.equal(replay.alreadySaved,true);assert.equal(count(),before);
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',result.id).sector,'OPERAÇÕES');
 });
 await test('sector requests replay exactly and reject a reused request with changed sector',async()=>{
  const data=form({sector:'Administração'}),result=await save(data),before=count();
  assert.equal((await save(data)).alreadySaved,true);assert.equal(count(),before);
  data.set('sector','Manutenção');await reject(save(data),409);
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',result.id).sector,'ADMINISTRAÇÃO');
 });
 await test('80-character boundary is enforced before and after uppercase normalization',async()=>{
  const accepted=await save(form({sector:'á'.repeat(80)}));
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',accepted.id).sector,'Á'.repeat(80));
  const before=count();for(const sector of ['a'.repeat(81),'ß'.repeat(41),'linha\nsegunda','tab\tsetor','nulo\0setor'])await reject(save(form({sector})));
  assert.equal(count(),before);
 });
 await test('duplicate and non-text fields do not create a record or an event',async()=>{
  const before=count(),duplicates=form({sector:'Primeiro'});duplicates.append('sector','Segundo');await reject(save(duplicates));
  await reject(save(form({sector:new Blob(['invalid'])})));assert.equal(count(),before);
 });
 await test('archive and restore preserve the sector and reject attempts to alter it',async()=>{
  await save(edit(staff,{sector:'Manutenção'}));
  await reject(save(form({action:'archive',id:staff,expected_revision:get('SELECT revision FROM person_profiles WHERE id=?',staff).revision,reason:'QA',sector:'Outro'})));
  for(const action of ['archive','restore']){
   await save(form({action,id:staff,expected_revision:get('SELECT revision FROM person_profiles WHERE id=?',staff).revision,reason:'QA'}));
   assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,'MANUTENÇÃO');
  }
 });
 await test('guest forms and DTOs keep their existing contract without exposing sector',async()=>{
  const created=await post(form({directory:'guest',display_name:'HÓSPEDE SINTÉTICO'}),true);assert.equal(created.status,200);
  const id=(await created.json()).id;
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',id).sector,null);
  const data=await (await route.GET(new Request('https://qa.example/api/people?registry=guests'))).json();
  assert.ok(!Object.hasOwn(data.profiles.find(p=>p.id===id),'sector'));
  assert.equal((await post(edit(id,{sector:'Outro'}),true)).status,400);
  assert.equal((await post(edit(id,{job_title:'FUNÇÃO TESTE'}),true)).status,200);
 });
 await test('owner and PA boundaries apply equally to sector reads and edits',async()=>{
  const foreign=randomUUID(),mg=randomUUID();seed(foreign,OTHER);seed(mg,OWNER,'collaborator','MG');
  run('UPDATE person_profiles SET sector=? WHERE id IN(?,?)','SETOR FORA DO ESCOPO',foreign,mg);
  assert.ok(!(await people.personDirectory(owner)).profiles.some(p=>p.id===foreign));
  await reject(save(edit(foreign,{sector:'Intrusão'})),404);
  await regional(async()=>{
   const response=await route.GET(new Request('https://qa.example/api/people'));assert.equal(response.status,200);
   const data=await response.json();assert.ok(!data.profiles.some(p=>p.id===mg||p.id===foreign));
   assert.equal(data.profiles.find(p=>p.id===staff).sector,'MANUTENÇÃO');
   assert.equal((await post(edit(mg,{sector:'Intrusão'}))).status,404);
   assert.equal((await post(edit(staff,{sector:'Equipe local'}))).status,200);
  });
 });
 await test('regional profiles keep their original scope and cannot archive an active guest',async()=>{
  const {person,checkIn}=await guestRoom(),outside=randomUUID();
  seed(outside,OWNER,'guest','MA');await checkIn();
  const archive=id=>post(edit(id,{action:'archive',reason:'QA'}),true);
  await regional(async()=>{
   assert.equal((await archive(outside)).status,404);
   assert.equal((await archive(person)).status,409);
   assert.equal((await post(edit(person,{job_title:'QA'}),true)).status,200);
  });
 });
 await test('revocation between validation and mutation prevents sector and audit changes',async()=>{
  const before=count(),old=get('SELECT sector FROM person_profiles WHERE id=?',staff).sector;
  await regional(async()=>{
   beforeBatch=()=>run("UPDATE app_members SET status='revoked',revision=revision+1 WHERE user_id=?",regionalActor.userId);
   assert.equal((await post(edit(staff,{sector:'Não salvar'}))).status,401);
  });
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,old);assert.equal(count(),before);
 });
 await test('sector and its audit event roll back together if persistence fails',async()=>{
  const before=count(),old=get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,data=edit(staff,{sector:'Teste atômico'});
  failEvent=true;try{await assert.rejects(save(data),/Synthetic audit failure/);}finally{failEvent=false;}
  assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,old);assert.equal(count(),before);
  await save(data);assert.equal(get('SELECT sector FROM person_profiles WHERE id=?',staff).sector,'TESTE ATÔMICO');
 });
 await test('an active stay blocks archiving or changing UF, preserves ordinary edits, and allows checkout first',async()=>{
  const {person,checkIn,occupancy}=await guestRoom();
  const stay=await checkIn(),before=count();
  for(const input of [{action:'archive',reason:'QA'},{state_code:'MA'}]){
   const response=await post(edit(person,input),true);
   assert.equal(response.status,409);assert.match((await response.json()).error,/hospedagem ativa/i);
  }
  assert.equal(count(),before);
  const rename=edit(person,{display_name:'Nome revisado'});
  assert.equal((await save(rename)).revision,1);assert.equal((await save(rename)).alreadySaved,true);
  assert.equal(count(),before+1);
  const active=get('SELECT person_profile_id,exit_on FROM occupancy_stays WHERE id=?',stay.id);
  assert.equal(active.person_profile_id,person);assert.equal(active.exit_on,null);
  await occupancy({action:'check_out',stay_id:stay.id,expected_revision:1,exit_on:'2025-01-02'});
  assert.equal((await save(edit(person,{state_code:'MA'}))).revision,2);
  const archive=edit(person,{action:'archive',reason:'QA'});
  assert.equal((await save(archive)).revision,3);assert.equal((await save(archive)).alreadySaved,true);
  assert.equal(get('SELECT exit_on FROM occupancy_stays WHERE id=?',stay.id).exit_on,'2025-01-02');
 });
 await test('a check-in between validation and update blocks both writes and their audit events',async()=>{
  for(const input of [{action:'archive',reason:'QA'},{state_code:'MA'}]){
   const {person,checkIn}=await guestRoom(),before=count();
   beforeBatch=checkIn;
   try{await reject(save(edit(person,input)),409);}finally{beforeBatch=null;}
   assert.equal(count(),before);
   assert.equal(get("SELECT count(*) n FROM person_profiles WHERE id=? AND status='active' AND state_code='PA' AND revision=0",person).n,1);
   assert.equal(get("SELECT count(*) n FROM occupancy_stays WHERE person_profile_id=? AND exit_on IS NULL",person).n,1);
  }
 });
 await test('anonymous directory reads are denied',async()=>{
  actor=null;try{assert.equal((await route.GET(new Request('https://qa.example/api/people'))).status,401);}finally{actor=ownerActor;}
 });
 console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));
 sqlite.close();if(results.some(result=>!result))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
