// Real management code, migrations and regional facade; all identities/data are synthetic.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..'),sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys=ON');
for(const name of fs.readdirSync(path.join(root,'drizzle')).filter(x=>/^\d{4}.*\.sql$/.test(x)).sort())sqlite.exec(fs.readFileSync(path.join(root,'drizzle',name),'utf8'));
let actor=null,afterList=null;const selects=[];
class Statement{
 constructor(sql,args=[]){this.sql=sql;this.args=args;}
 bind(...args){return new Statement(this.sql,args);}
 async first(){return sqlite.prepare(this.sql).get(...this.args)||null;}
 async all(){selects.push(this);const results=sqlite.prepare(this.sql).all(...this.args);if(/SELECT id,kind,protocol,received_at/.test(this.sql)&&afterList){const hook=afterList;afterList=null;hook();}return {results};}
 async run(){return {meta:sqlite.prepare(this.sql).run(...this.args)};}
}
const d1={prepare:sql=>new Statement(sql),batch:async items=>{sqlite.exec('BEGIN');try{const result=items.map(s=>({meta:sqlite.prepare(s.sql).run(...s.args)}));sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
const cache={};function load(file){file=path.resolve(root,file);if(cache[file])return cache[file].exports;const module={exports:{}};cache[file]=module;const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;const req=id=>{if(id==='cloudflare:workers')return {env:{DB:d1,BUCKET:{}}};if(id==='next/navigation')return {redirect:()=>{throw Error('Redirect')},notFound:()=>{throw Error('Not found')}};if(id.endsWith('app/chatgpt-auth'))return {getChatGPTUser:async()=>actor,requireChatGPTUser:async()=>actor};if(id.startsWith('.')){const p=path.resolve(path.dirname(file),id);return load(p+(path.extname(p)?'':'.ts'));}return require(id);};new Function('require','module','exports',js)(req,module,module.exports);return module.exports;}
const OWNER=load('lib/owner-access.ts').SITE_OWNER_ID,OTHER='search-other-owner-qa';
const ownerActor={userId:OWNER,email:'search-owner@example.test',displayName:'Owner QA',fullName:'Owner QA'};
const regionalActor={userId:'supabase:'+randomUUID(),email:'search-regional@example.test',displayName:'Regional QA',fullName:'Regional QA',passwordSession:true,passwordSessionRevision:0};
actor=ownerActor;
const access=load('lib/app-access.ts'),region=load('lib/regional-access.ts'),manage=load('lib/request-intake-management.ts'),route=load('app/api/request-intakes/route.ts'),hub=load('lib/hub-requests.ts');
const run=(sql,...args)=>sqlite.prepare(sql).run(...args),owner={actor:ownerActor,ownerId:OWNER,role:'owner',title:'Owner QA',revision:0};
run('INSERT INTO app_members(user_id,email,display_name,role,status,revision,requested_at) VALUES(?,?,?,?,?,?,?)',regionalActor.userId,regionalActor.email,'Regional QA','maintenance_lead','active',0,'2026-12-01T00:00:00.000Z');
const qaSite=require('./fixtures/worksite.cjs').site(sqlite,OWNER);
let sequence=0;
function seed(input={}){
 const id=input.id||randomUUID(),values={name:'Solicitante QA',location:'Local QA',address:'Endereço QA',needed_on:'',...input.values};
 const row={id,owner_id:OWNER,kind:'maintenance',protocol:'QA-SEARCH-'+(++sequence),values_json:JSON.stringify(values),received_at:'2026-12-01T12:00:00.000Z',status:'received',revision:1,property_id:null,state_code:null,worksite_id:input.property_id&&input.state_code==='PA'&&(!input.owner_id||input.owner_id===OWNER)?qaSite.id:null,scope_version:null,assigned_at:null,responsible_user_id:null,responsible_name:'',last_event_id:randomUUID(),request_id:randomUUID(),request_fingerprint:'synthetic-search-fixture',...input};
 delete row.values;const fields=Object.keys(row);run(`INSERT INTO request_intakes(${fields.join(',')}) VALUES(${fields.map(()=>'?').join(',')})`,...fields.map(key=>row[key]));return row;
}
function property(state='PA',ownerId=OWNER){const id=randomUUID();run('INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,created_at) VALUES(?,?,?,?,?,?,?)',id,ownerId,'Search property QA','Search address QA',state,state==='PA'&&ownerId===OWNER?qaSite.id:null,'2026-12-01T00:00:00.000Z');return id;}
const ids=result=>result.requests.map(row=>row.id),list=(params={},op=owner)=>manage.intakeList(op,new URLSearchParams(params));
async function regional(fn){const previous=actor;actor=regionalActor;try{return await require('./fixtures/worksite.cjs').scoped(sqlite,qaSite.id,region.runWithRegionalAccess,new Request('https://fixture.invalid/api/request-intakes',{headers:{'oai-authenticated-user-id':actor.userId,'oai-authenticated-user-email':actor.email}}),d1,async()=>fn(await access.getOperator()));}finally{actor=previous;}}
const results=[];async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS',name);}catch(error){results.push({name,pass:false,error:error.stack});console.log('FAIL',name,error.message);}}
(async()=>{
 await test('search finds authorized records beyond the first unfiltered page',async()=>{
  const target=seed({received_at:'2020-01-01T00:00:00.000Z',values:{name:'Alvo remoto QA'}});for(let i=0;i<105;i++)seed();
  const first=await list();assert.equal(first.requests.length,100);assert.ok(first.next_cursor);assert.ok(!ids(first).includes(target.id));
  const result=await list({search:'  ALVO REMOTO  '});assert.deepEqual(ids(result),[target.id]);assert.equal(result.next_cursor,null);
 });
 await test('name, protocol, location, address and responsible are searchable independently',async()=>{
  const examples=[['name','Nome buscateste'],['protocol','PROTO-buscateste'],['location','Local buscateste'],['address','Rua buscateste'],['responsible_name','Gestor buscateste']];
  for(const [field,value]of examples){const row=seed(['protocol','responsible_name'].includes(field)?{[field]:value}:{values:{[field]:value}});assert.deepEqual(ids(await list({search:value})),[row.id]);}
 });
 await test('Portuguese case, accents and decomposed accents match without changing stored data',async()=>{
  const a=seed({values:{name:'João ÀLVARES, Conceição Ütil'}}),b=seed({values:{name:'JOA\u0303O A\u0300LVARES, Conceic\u0327a\u0303o U\u0308til'}});
  for(const search of ['joao alvares','JOÃO ÀLVARES','conceicao util','Conceic\u0327a\u0303o U\u0308til'])assert.deepEqual(new Set(ids(await list({search}))),new Set([a.id,b.id]));
  assert.equal(sqlite.prepare('SELECT values_json FROM request_intakes WHERE id=?').get(a.id).values_json,a.values_json);
  const unicode=seed({values:{name:'東京 QA'}});assert.deepEqual(ids(await list({search:'東京'})),[unicode.id]);
 });
 await test('SQL and GLOB wildcard symbols and backslash remain literal',async()=>{
  for(const symbol of ['%','_','\\','*','?','[',']','[a-z]']){const row=seed({values:{name:'Literal '+symbol+' marcador'}});seed({values:{name:'Literal Z marcador'}});assert.deepEqual(ids(await list({search:'Literal '+symbol+' marcador'})),[row.id]);}
 });
 await test('bound search resists SQL injection and cannot cross field boundaries',async()=>{
  const payload="needle' OR 1=1 --",row=seed({values:{name:payload}});assert.deepEqual(ids(await list({search:payload})),[row.id]);assert.deepEqual(ids(await list({search:"' UNION SELECT * FROM app_members --"})),[]);
  const statement=selects.at(-1);assert.ok(statement.sql.includes(' GLOB ?'));assert.ok(!statement.sql.includes('UNION SELECT'));assert.equal(statement.args.length,2);
  seed({values:{name:'phrasebegin',location:'phraseend'}});assert.deepEqual(ids(await list({search:'phrasebegin phraseend'})),[]);
 });
 await test('empty search preserves list and length/duplicate/control validation fails explicitly',async()=>{
  assert.deepEqual(await list({search:'  '}),await list());assert.deepEqual(await list({search:'\u0301\u0303'}),await list());assert.deepEqual(ids(await list({search:'x'.repeat(160)})),[]);
  for(const search of ['x'.repeat(161),'bad\u0000query','bad\nquery'])await assert.rejects(list({search}),error=>error.status===400);
  await assert.rejects(manage.intakeList(owner,new URLSearchParams('search=a&search=b')),error=>error.status===400);
 });
 await test('stable keyset pagination composes search, kind, status and mine without gaps',async()=>{
  const expected=[];for(let i=0;i<225;i++)expected.push(seed({kind:'purchase',status:'reviewing',responsible_user_id:OWNER,values:{name:'Paginação QA'}}).id);
  for(const change of [{kind:'maintenance'},{status:'closed'},{responsible_user_id:'someone-else-qa'}])seed({kind:'purchase',status:'reviewing',responsible_user_id:OWNER,values:{name:'Paginação QA'},...change});
  const found=[],sizes=[];let cursor='';do{const result=await list({search:'paginacao',kind:'purchase',status:'reviewing',mine:'1',...(cursor?{cursor}:{})});found.push(...ids(result));sizes.push(result.requests.length);cursor=result.next_cursor;}while(cursor);
  assert.deepEqual(sizes,[100,100,25]);assert.equal(new Set(found).size,225);assert.deepEqual(found,expected.sort().reverse());
 });
 await test('search cannot expose another owner even when IDs are supplied as query parameters',async()=>{
  const visible=seed({values:{name:'Owner isolated QA'}});seed({owner_id:OTHER,values:{name:'Owner isolated QA'}});
  assert.deepEqual(ids(await list({search:'Owner isolated QA',owner_id:OTHER})),[visible.id]);
 });
 await test('unassigned filter composes with search, status, live scope and pagination',async()=>{
  const pa=property(),mg=property('MG'),criteria={kind:'purchase',status:'reviewing',assigned_at:'2026-12-01T00:00:00.000Z',scope_version:0,values:{name:'Sem responsável específico QA'}};
  const expected=[];
  for(let i=0;i<105;i++)expected.push(seed({...criteria,property_id:pa,state_code:'PA'}).id);
  seed({...criteria,property_id:mg,state_code:'MG'});
  seed({...criteria,property_id:pa,state_code:'PA',responsible_user_id:regionalActor.userId});
  seed({...criteria,property_id:pa,state_code:'PA',status:'closed'});
  const filters={search:'sem responsavel especifico',kind:'purchase',status:'reviewing',unassigned:'1'};
  await regional(async op=>{
   const first=await list(filters,op);assert.ok(first.next_cursor);assert.equal(first.requests.length,100);
   const second=await list({...filters,cursor:first.next_cursor},op);assert.equal(second.next_cursor,null);
   assert.deepEqual([...ids(first),...ids(second)],expected.sort().reverse());
  });
  await assert.rejects(list({...filters,mine:'1'}),error=>error.status===400);
  await assert.rejects(list({unassigned:'invalid'}),error=>error.status===400);
 });
 await test('regional search preserves live property, assignment and owner isolation',async()=>{
  const pa=property(),mg=property('MG'),foreign=property('PA',OTHER),common={values:{name:'Regional isolated QA'},assigned_at:'2026-12-01T00:00:00.000Z',state_code:'PA',scope_version:0};
  const visible=seed({...common,property_id:pa,responsible_user_id:regionalActor.userId});
  for(const change of [{assigned_at:null},{state_code:'MG',property_id:mg},{property_id:pa,scope_version:9},{owner_id:OTHER,property_id:foreign}])seed({...common,...change});
  await regional(async op=>{assert.ok(op);const result=await list({search:'Regional isolated QA'},op);assert.deepEqual(ids(result),[visible.id]);assert.equal(result.can_assign,false);assert.deepEqual(ids(await list({search:'Regional isolated QA',mine:'1'},op)),[visible.id]);});
 });
 await test('regional pagination searches the full authorized set before limiting each page',async()=>{
  const pa=property(),mg=property('MG'),expected=[],common={assigned_at:'2026-12-01T00:00:00.000Z',scope_version:0,values:{name:'Regional page QA'}};
  for(let i=0;i<205;i++)expected.push(seed({...common,property_id:pa,state_code:'PA'}).id);
  for(let i=0;i<25;i++)seed({...common,property_id:mg,state_code:'MG',received_at:'2026-12-02T00:00:00.000Z'});
  await regional(async op=>{const found=[],sizes=[];let cursor='';do{const result=await list({search:'regional page',...(cursor?{cursor}:{})},op);found.push(...ids(result));sizes.push(result.requests.length);cursor=result.next_cursor;}while(cursor);assert.deepEqual(sizes,[100,100,5]);assert.deepEqual(found,expected.sort().reverse());assert.equal(new Set(found).size,205);});
 });
 await test('overview property/state and deadline filters remain intersected with search',async()=>{
  const pa=property(),mg=property('MG'),common={kind:'purchase',assigned_at:'2026-12-01T00:00:00.000Z',state_code:'PA',scope_version:0,values:{name:'Prazo buscável QA',needed_on:hub.operationToday()}};
  const visible=seed({...common,property_id:pa});seed({...common,property_id:mg,state_code:'MG'});seed({...common,property_id:pa,status:'closed'});seed({...common,property_id:pa,values:{name:'Outro pedido QA',needed_on:hub.operationToday()}});
  assert.deepEqual(ids(await list({overview:'1',kind:'purchase',state_code:'PA',property_id:pa,search:'prazo buscavel',alert:'due_today'})),[visible.id]);
  assert.deepEqual(ids(await list({overview:'1',kind:'purchase',property_id:pa,search:'prazo buscavel',alert:'past_due'})),[]);
  await regional(async op=>{await assert.rejects(list({overview:'1',search:'prazo buscavel',state_code:'MG'},op),error=>error.status===400);});
 });
 await test('management HTTP contract returns no-store, rejects oversized search and fixes owner',async()=>{
  const response=await route.GET(new Request('https://fixture.invalid/api/request-intakes?search=alvo%20remoto&owner_id='+OTHER));assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);assert.equal((await response.json()).requests.length,1);
  const invalid=await route.GET(new Request('https://fixture.invalid/api/request-intakes?search='+'x'.repeat(161)));assert.equal(invalid.status,400);
  const previous=actor;actor=null;try{assert.equal((await route.GET(new Request('https://fixture.invalid/api/request-intakes?search=QA'))).status,401);}finally{actor=previous;}
 });
 await test('a regional permission change during search is rechecked before returning data',async()=>{
  await regional(async op=>{afterList=()=>run("UPDATE app_members SET status='revoked',revision=revision+1 WHERE user_id=?",regionalActor.userId);await assert.rejects(list({search:'Regional isolated QA'},op),error=>[401,409].includes(error.status));});
 });
 console.log(JSON.stringify({passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length}));if(results.some(x=>!x.pass)){console.error(results.filter(x=>!x.pass));process.exitCode=1;}sqlite.close();
})().catch(error=>{console.error(error);process.exitCode=1;});
