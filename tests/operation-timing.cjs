// Local-only, no connections, no credentials. Run with --benchmark to retain aggregate percentiles.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ts=require('typescript'),{randomUUID}=require('node:crypto');
const {load,database}=require('./n8n-service-harness.cjs');
const {sqlite,d1}=database(), owner='test-local', fixture='REDACTED_FIXTURE';
const origin='https://timing.invalid', endpoint=origin+'/api/integrations/v1/occupancy';
const phase=process.argv.includes('--benchmark');
const originalInfo=console.info,originalFetch=global.fetch,logs=[];
global.fetch=async()=>{throw Error('Network disabled in this test')};
console.info=line=>logs.push(JSON.parse(line));
const {RequestError}=load('lib/http-security.ts');
function wired(name,dependencies){
 const js=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib',name+'.ts'),'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};
 new Function('require','module','exports',js)(id=>dependencies[id]||load('lib/'+id+'.ts'),mod,mod.exports);
 return mod.exports;
}
const context=load('lib/integration-context.ts');
const {createOccupancyApi}=load('lib/occupancy-api.ts');
const actor={ownerId:owner,actor:{userId:owner,fullName:fixture}};
const occupancy=createOccupancyApi({
 getOperator:async()=>actor,recheckOperator:async()=>{},operatorGuard:()=>({sql:'1',args:[]}),
 first:async(sql,...args)=>sqlite.prepare(sql).get(...args)||null,
 all:async(sql,...args)=>sqlite.prepare(sql).all(...args),
 db:()=>d1,noCache:{'Cache-Control':'no-store'},
});
const gateway=wired('integration-gateway',{
 './integration-docs':{integrationCatalog:[{path:'occupancy',methods:['GET','POST']}]},
 './integration-handlers':{integrationHandlers:{occupancy}},
 './integration-keys':{
  authenticateIntegration:async request=>{
   if(request.headers.has('deny'))throw new RequestError('Mock rejection',401);
   return {id:'local',ownerId:owner,name:fixture,permission:'read'};
  },integrationError:error=>Response.json({}, {status:error.status||503}),
 },
 './integration-context':context,'./maintenance':{db:()=>d1},'./app-access':{recheckOperator:async()=>{}},
}).integrationGateway;
const {createN8nApi}=wired('n8n-api',{
 './n8n-service':{...load('lib/n8n-service.ts'),authorizeN8n:()=>{}},
});
let delivered=0,pending=null,mode='normal',lastState;
const machine=createN8nApi({db:()=>d1,ownerId:owner,config:()=>({legacyOwnerId:owner}),
 ready:async()=>{},
 rpc:async(name,fields)=>{
  if(name==='mobiliza_laundry_claim'){const item=pending;pending=null;return {item};}
  if(name==='mobiliza_laundry_receipt')return {status:'sent'};
  assert.equal(name,'mobiliza_laundry_settle');
  lastState=mode==='mismatch'?'failed':fields.p_status;
  return {status:lastState};
 },
 deliver:async body=>{
  delivered++;
  assert.equal(Buffer.from(body.file.data,'base64').subarray(0,5).toString(),'%PDF-');
  if(mode==='timeout')throw Error(fixture);
  return {provider_id:fixture};
 },
}).route('laundry');
function laundry(kind='normal'){
 mode=kind;
 pending=kind==='empty'?null:{id:randomUUID(),kind:'rol',whatsapp:'00000000000',
  protocol:fixture,week_start:'2026-01-05',snapshot:{name:fixture},items:{camisas:2}};
 return machine.POST(new Request(origin+'/api/laundry/automation',{method:'POST',
  headers:{'content-type':'application/json'},body:JSON.stringify({action:'dispatch'})}));
}
const property=randomUUID(),stamp='2026-01-28T12:00:00.000Z';
const read=(detail=false,deny=false)=>gateway(new Request(endpoint+(detail?'?property_id='+property:''),
 {headers:{'X-Request-Id':fixture,...(deny?{deny:'yes'}:{})}}),{params:Promise.resolve({path:['occupancy']})});
function seed(){
 const insert=sqlite.prepare("INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES (?,?,?,?,'PA',?)");
 const room=sqlite.prepare("INSERT INTO occupancy_rooms(id,owner_id,property_id,state_code,scope_version,name,name_key,capacity,capacity_confirmed,last_event_id,request_id,request_fingerprint,actor_user_id,actor_name,created_at,updated_at) VALUES(?,?,?,'PA',0,?,?,4,1,?,?,?,?,?,?,?)");
 for(let i=0;i<80;i++){
  const id=i?randomUUID():property;
  insert.run(id,owner,fixture,fixture,stamp);
  for(let j=0;j<3;j++)room.run(randomUUID(),owner,id,fixture+j,fixture+j,randomUUID(),randomUUID(),fixture,owner,fixture,stamp,stamp);
 }
}
function summary(rows){
 const describe=values=>{
  values.sort((a,b)=>a-b);
  const pct=q=>values[Math.ceil(values.length*q)-1];
  return {n:values.length,p50_ms:pct(.50),p95_ms:pct(.95)};
 };
 const stages=[...new Set(rows.flatMap(row=>Object.keys(row.stages)))];
 return {total:describe(rows.map(row=>row.duration_ms)),stages:Object.fromEntries(stages.map(s=>[
  s,describe(rows.filter(row=>row.stages[s]).map(row=>row.stages[s].ms))]))};
}
async function sample(name,fn,check){
 const n=phase?250:4,warm=phase?20:1;
 const rows=[];
 for(let i=-warm;i<n;i++){
  const begin=logs.length,res=await fn(),body=await res.json();
  assert.equal(res.status,200);check(body);
  assert.equal(logs.length,begin+1);
  const event=logs[begin];
  assert.equal(event.request_id,res.headers.get('X-Request-Id'));
  assert.equal(event.destination_verified,false);
  if(i>=0)rows.push(event);
 }
 const data=summary(rows);
 console.log(name,JSON.stringify(data.total));
 return data;
}
async function main(){
 seed();
 const [list,detail,denied]=await Promise.all([read(),read(true),read(false,true)]);
 assert.deepEqual([list.status,detail.status,denied.status],[200,200,401]);
 assert.equal(logs.length,3);
 const getTrace=r=>logs.find(l=>l.request_id===r.headers.get('X-Request-Id'));
 assert.equal(getTrace(denied).stages.authenticate.errors,1);
 assert.equal(getTrace(list).route,'integrations/v1/occupancy');
 assert.ok(getTrace(list).stages.properties);
 assert.ok(getTrace(detail).stages.stays);
 assert.ok(!getTrace(denied).stages.stays);
 const direct=await occupancy.GET(new Request(origin+'/api/occupancy'));
 assert.equal(getTrace(direct).route,'occupancy');
 const ready=await machine.GET(new Request(origin+'/api/laundry/automation'));
 assert.equal(ready.status,200);assert.equal(getTrace(ready).outcome,'ready');
 assert.equal(getTrace(ready).stages.claim,undefined);assert.equal(delivered,0);
 const conflict=await laundry('mismatch');
 assert.equal(conflict.status,502);assert.equal(getTrace(conflict).outcome,'uncertain');
 assert.deepEqual(await conflict.json(),{sent:0,uncertain:1,failed:0});assert.equal(delivered,1);
 const timeout=await laundry('timeout');
 assert.equal(timeout.status,502);assert.equal(getTrace(timeout).stages.bridge.errors,1);
 assert.equal(lastState,'uncertain');assert.equal(delivered,2);
 const empty=await laundry('empty');
 assert.equal(empty.status,200);assert.equal(getTrace(empty).outcome,'empty');assert.equal(delivered,2);
 const receipt=await machine.POST(new Request(origin+'/api/laundry/automation',{method:'POST',
  headers:{'content-type':'application/json'},body:JSON.stringify({action:'receipt',event_id:randomUUID(),provider_id:fixture})}));
 assert.equal(getTrace(receipt).outcome,'receipt_recorded');assert.ok(getTrace(receipt).stages.receipt);
 const result={
  environment:'local SQLite in memory, mocked identity, Supabase RPC and delivery bridge, no network',
  node:process.version,fixture:{properties:80,rooms:240},warmup_per_case:phase?20:1,quantile:'nearest rank',
  occupancy_list:await sample('occupancy_list',()=>read(),b=>assert.equal(b.properties.length,80)),
  occupancy_detail:await sample('occupancy_detail',()=>read(true),b=>assert.equal(b.rooms.length,3)),
  laundry_empty:await sample('laundry_empty',()=>laundry('empty'),b=>assert.equal(b.sent,0)),
  laundry_one_pdf:await sample('laundry_one_pdf',()=>laundry(),b=>{assert.equal(b.sent,1);assert.equal(lastState,'sent')}),
 };
 const final=logs.at(-1);assert.equal(final.stages.claim.calls,2);assert.ok(final.stages.render_pdf);
 assert.equal(final.outcome,'provider_recorded');
 // Distinct HTTP attempts must not interfere with the mutation's idempotency key.
 const key=randomUUID();
 const create=()=>occupancy.POST(new Request(origin+'/api/occupancy',{method:'POST',
  headers:{'Content-Type':'application/json',Origin:origin},
  body:JSON.stringify({property_id:property,property_revision:0,confirmed:true,request_id:key,
   action:'room_create',name:'Local provisional',capacity:2,capacity_confirmed:true})}));
 const mutation=await create(),repeat=await create();
 assert.equal(mutation.status,200);assert.equal(repeat.status,200);
 assert.equal(getTrace(mutation).stages.commit.calls,1);
 assert.equal(getTrace(repeat).stages.commit,undefined);
 assert.equal(sqlite.prepare('SELECT count(*) n FROM occupancy_rooms WHERE request_id=?').get(key).n,1);
 assert.ok(!JSON.stringify(logs).includes(key));
 assert.equal(new Set(logs.map(row=>row.request_id)).size,logs.length);
 for(const row of logs){
  assert.match(row.request_id,/^[0-9a-f-]{36}$/);
  assert.ok(!JSON.stringify(row).includes(fixture)&&!JSON.stringify(row).includes(property));
  assert.ok(row.duration_ms>=0&&row.destination_verified===false);
 }
 console.info=()=>{throw Error('Logger unavailable')};
 assert.equal((await read()).status,200);
 if(phase){
  fs.mkdirSync(path.join(__dirname,'../.qa'),{recursive:true});
  fs.writeFileSync(path.join(__dirname,'../.qa/operation-latency.json'),JSON.stringify(result,null,2)+'\n');
 }
 console.log('PASS isolated request IDs, idempotent writes, explicit stages, no sensitive data, no external acceptance, no retry after unconfirmed persistence');
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{
 console.info=originalInfo;global.fetch=originalFetch;sqlite.close();
});
