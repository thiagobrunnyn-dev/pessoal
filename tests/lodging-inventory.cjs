/* eslint-disable @typescript-eslint/no-require-imports -- Real pure helpers and handlers with isolated SQLite. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..'),cache=new Map(),sql=new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');for(const name of fs.readdirSync(root+'/drizzle').filter(n=>/^\d{4}.*\.sql$/.test(n)).sort())sql.exec(fs.readFileSync(root+'/drizzle/'+name,'utf8'));
function load(file){file=path.resolve(root,file);if(cache.has(file))return cache.get(file).exports;const mod={exports:{}};cache.set(file,mod);
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',js)(id=>id.startsWith('.')?load(path.resolve(path.dirname(file),id)+'.ts'):require(id),mod,mod.exports);return mod.exports;}
class Statement{constructor(query,args=[]){this.query=query;this.args=args;}bind(...args){return new Statement(this.query,args);}async first(){return sql.prepare(this.query).get(...this.args)||null;}async all(){return {results:sql.prepare(this.query).all(...this.args)};}}
let beforeBatch=null,failPin=false;
const db={prepare:query=>new Statement(query),async batch(statements){if(beforeBatch){const run=beforeBatch;beforeBatch=null;run();}sql.exec('BEGIN IMMEDIATE');try{const result=statements.map(s=>{if(failPin&&s.query.startsWith('INSERT INTO lodging_inventory_rule_pins')){failPin=false;throw Error('Synthetic pin failure');}return {meta:sql.prepare(s.query).run(...s.args)};});sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
const {readInventoryRules,compareInventoryRules,inventoryItemKey}=load('lib/lodging-inventory-model.ts');
const {findPinnedInventoryRule,pinnedInventoryRuleGuard}=load('lib/lodging-inventory.ts');
const {createLodgingInventoryApi}=load('lib/lodging-inventory-api.ts');
const owner='inventory-owner-qa',property=randomUUID(),client=randomUUID(),worksite=randomUUID(),stamp=new Date().toISOString();
sql.prepare('INSERT INTO clients(id,owner_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?)').run(client,owner,'Cliente QA',randomUUID(),owner,stamp);
sql.prepare('INSERT INTO cost_centers(id,owner_id,client_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)').run(worksite,owner,client,'Obra QA',randomUUID(),owner,stamp);
sql.prepare('INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,property_level,created_at) VALUES(?,?,?,?,?,?,?,?)').run(property,owner,'Imóvel QA','Endereço QA','PA',worksite,'staff',stamp);
let authorized=true,admin=true,regional=false;
const op={ownerId:owner,role:'owner',revision:0,title:'Gestão QA',actor:{userId:owner,displayName:'Gestão QA',email:'qa@example.test'}};
const api=createLodgingInventoryApi({db:()=>db,getOperator:async()=>authorized?op:null,recheckOperator:async()=>{},operatorGuard:()=>({sql:'1',args:[]}),canAdminister:()=>admin,isRegionalRequest:()=>regional,noCache:{},first:async(query,...args)=>sql.prepare(query).get(...args)||null});
const rule=(extra={})=>({id:'lock-qa',item_key:'label:fechadura',label:'Fechadura funcional',minimum:1,blocking:true,...extra});
const body=(extra={})=>({property_id:property,property_revision:0,expected_pin_revision:0,request_id:randomUUID(),confirmed:true,rules:[rule()],requires_client_acceptance:false,...extra});
async function call(value,origin='https://qa.example'){const request=new Request('https://qa.example/api/lodging/inventory'+(value?'/rules':'?property_id='+property),{method:value?'POST':'GET',headers:value?{origin,'Content-Type':'application/json'}:{},...(value?{body:JSON.stringify(value)}:{})});const response=await (value?api.POST(request):api.GET(request));return {status:response.status,data:await response.json()};}
const count=()=>sql.prepare('SELECT count(*) total FROM lodging_inventory_rulesets').get().total;
const results=[];async function test(name,run){try{await run();results.push(true);console.log('PASS',name);}catch(e){results.push(false);console.error('FAIL',name,e.stack);}}
(async()=>{
 await test('explicit rule classification and normalized inventory identity never infer blocking',()=>{
  assert.equal(inventoryItemKey({label:' Fechadúra! '}),'label:fechadura');assert.equal(inventoryItemKey({label:'Cama',standard_key:'bed_base'}),'standard:bed_base');
  for(const invalid of [rule({blocking:undefined}),rule({blocking:'true'}),rule({minimum:null}),rule({minimum:-1}),rule({minimum:1.5})])assert.throws(()=>readInventoryRules([invalid]));
  assert.equal(readInventoryRules([rule({blocking:false})])[0].blocking,false);assert.throws(()=>readInventoryRules([rule(),rule()]));
 });
 await test('comparison distinguishes unknown, explicit zero, sufficient, not-applicable and comfort',()=>{
  const item=(checked,extra={})=>({id:randomUUID(),label:'Fechadura',planned:1,checked,...extra});
  const compare=items=>compareInventoryRules([rule()],items)[0];
  assert.equal(compare([]).status,'unknown');assert.equal(compare([item(null)]).checked,null);assert.equal(compare([item(0),item(null)]).missing,null);
  assert.equal(compare([item(0)]).missing,1);assert.equal(compare([item(2)]).status,'met');assert.equal(compare([item(2)]).missing,0);
  assert.equal(compare([item(Number.MAX_SAFE_INTEGER),item(Number.MAX_SAFE_INTEGER)]).checked,null);
  assert.equal(compare([item(0,{applicability:'not_applicable'})]).status,'not_applicable');
  assert.equal(compareInventoryRules([rule({blocking:false})],[item(0)])[0].rule.blocking,false);
 });
 await test('authorization, global admin and confirmation gate every pin write',async()=>{
  authorized=false;assert.equal((await call()).status,401);authorized=true;admin=false;assert.equal((await call(body())).status,403);admin=true;regional=true;assert.equal((await call(body())).status,403);regional=false;
  assert.equal((await call(body(),'https://other.example')).status,403);assert.equal((await call(body({confirmed:false}))).status,400);
  assert.equal((await call(body({rules:[rule({blocking:'true'})]}))).status,400);assert.equal(count(),0);
 });
 let firstPin;
 await test('pin creation is idempotent, category-bound and returns acceptance with validated rules',async()=>{
  const request=body(),created=await call(request);assert.equal(created.status,201,JSON.stringify(created));assert.equal((await call(request)).status,200);assert.equal(count(),1);
  assert.equal((await call({...request,requires_client_acceptance:true})).status,409);
  const context=await call();assert.equal(context.status,200);firstPin=context.data.pin;assert.equal(firstPin.version,1);assert.equal(firstPin.rules[0].blocking,true);assert.equal(firstPin.requiresClientAcceptance,false);
  assert.equal(await findPinnedInventoryRule(db,'foreign-owner',worksite,'staff','lock-qa'),null);assert.equal(await findPinnedInventoryRule(db,owner,worksite,'technical','lock-qa'),null);
  assert.equal(await findPinnedInventoryRule(db,owner,worksite,'staff','unknown-rule'),null);
  const pin=await findPinnedInventoryRule(db,owner,worksite,'staff','lock-qa'),guard=pinnedInventoryRuleGuard(pin,true);assert.equal(sql.prepare('SELECT 1 allowed WHERE '+guard.sql).get(...guard.args).allowed,1);
  const other=randomUUID();sql.prepare('INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,property_level,created_at) VALUES(?,?,?,?,?,?,?,?)').run(other,owner,'Outro imóvel QA','Endereço QA','PA',worksite,'staff',stamp);
  const shared=await api.GET(new Request('https://qa.example/api/lodging/inventory?property_id='+other));assert.equal(shared.status,200);assert.equal((await shared.json()).pin.rulesetId,pin.rulesetId);
  admin=false;const readonly=await call();assert.equal(readonly.status,200);assert.equal(readonly.data.can_administer,false);admin=true;
 });
 await test('new versions preserve history, invalidate stale guards and pin acceptance atomically',async()=>{
  const pin=await findPinnedInventoryRule(db,owner,worksite,'staff','lock-qa'),guard=pinnedInventoryRuleGuard(pin,true);
  const next=await call(body({expected_pin_revision:1,requires_client_acceptance:true,rules:[rule({blocking:false})]}));assert.equal(next.status,201,JSON.stringify(next));assert.equal(next.data.version,2);
  assert.equal(sql.prepare('SELECT 1 allowed WHERE '+guard.sql).get(...guard.args),undefined);
  const current=await findPinnedInventoryRule(db,owner,worksite,'staff','lock-qa');assert.equal(current.requiresClientAcceptance,true);assert.equal(current.version,2);assert.equal(pinnedInventoryRuleGuard(current,true).sql,'0');
  assert.equal((await call(body())).status,409);assert.equal(count(),2);assert.equal(sql.prepare('SELECT json_extract(rules_json,\'$[0].blocking\') value FROM lodging_inventory_rulesets WHERE id=?').get(firstPin.rulesetId).value,1);
 });
 await test('concurrent competing pins and scope changes cannot leave an orphan version',async()=>{
  const outcomes=await Promise.all([call(body({expected_pin_revision:2})),call(body({expected_pin_revision:2}))]);assert.deepEqual(outcomes.map(x=>x.status).sort(),[201,409]);assert.equal(count(),3);
  beforeBatch=()=>sql.prepare('UPDATE properties SET revision=revision+1 WHERE id=?').run(property);
  assert.equal((await call(body({expected_pin_revision:3}))).status,409);assert.equal(count(),3);
 });
 await test('transaction failure rolls back version and pin; exact retry is safe',async()=>{
  const request=body({property_revision:1,expected_pin_revision:3});failPin=true;assert.equal((await call(request)).status,503);assert.equal(count(),3);
  assert.equal((await call(request)).status,201);assert.equal(count(),4);assert.equal((await call(request)).status,200);assert.equal(count(),4);assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
 });
 sql.close();console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));if(results.some(x=>!x))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
