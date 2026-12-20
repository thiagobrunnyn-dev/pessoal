/** Synthetic SQLite only. No configuration is read or persisted. */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite'), { randomUUID } = require('node:crypto'), ts = require('typescript');
const root = path.resolve(__dirname, '..'), modules = {};
const sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');
for (const file of fs.readdirSync(root+'/drizzle').filter(f => /^\d{4}_.+\.sql$/.test(f)).sort())
  sql.exec(fs.readFileSync(root+'/drizzle/'+file,'utf8'));
const d1 = {
  prepare(source) {
    return {source, args:[], bind(...args){this.args=args; return this;},
      async first(){return sql.prepare(source).get(...this.args) || null;},
      async all(){return {results:sql.prepare(source).all(...this.args)};}};
  },
  async batch(rows) {
    sql.exec('BEGIN');
    try {const out=rows.map(r=>({meta:sql.prepare(r.source).run(...r.args)})); sql.exec('COMMIT'); return out;}
    catch(e){sql.exec('ROLLBACK');throw e;}
  }
};
function load(file) {
  file=path.resolve(root,file);
  if(modules[file])return modules[file].exports;
  const m=modules[file]={exports:{}};
  const script=ts.transpileModule(fs.readFileSync(file,'utf8').replaceAll('import.meta.env.DEV','false'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const mocks={
    './home-images':{serveHomeImage:()=>null},
    '../lib/sites-password-identity':{sitesPasswordIdentity:r=>r},
    '../lib/supabase-auth':{resolvePasswordSession:async()=>null},
    '../lib/connector-context':{runWithConnectorBinding:(_,run)=>run()},
    'vinext/server/fetch-handler':{fetch:r=>api[r.method](r)}
  };
  const req=id=>Object.hasOwn(mocks,id)?mocks[id]:id==='cloudflare:workers'?{env:{DB:d1}}:id==='./owner-access'?{SITE_OWNER_ID:owner}:id.startsWith('.')?load(path.resolve(path.dirname(file),id+'.ts')):require(id);
  new Function('require','module','exports',script)(req,m,m.exports);
  return m.exports;
}
const now=new Date().toISOString(), owner='qa', lead='supabase:'+randomUUID(), admin='supabase:'+randomUUID();
const client=randomUUID(), a=randomUUID(), b=randomUUID(), houseA=randomUUID(), houseB=randomUUID();
for(const [member,role] of [[lead,'maintenance_lead'],[admin,'admin']])
  sql.prepare("INSERT INTO app_members(user_id,email,display_name,role,status,revision,requested_at) VALUES(?,?,?,?,'active',1,?)").run(member,role+'@example.test','QA',role,now);
sql.prepare("INSERT INTO clients(id,owner_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?)").run(client,owner,'QA',randomUUID(),owner,now);
for(const id of [a,b])
  sql.prepare("INSERT INTO cost_centers(id,owner_id,client_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)").run(id,owner,client,id,randomUUID(),owner,now);
for(const [id,site,state] of [[houseA,a,'PA'],[houseB,b,'PA'],[randomUUID(),a,'MG'],[randomUUID(),null,'PA']])
  sql.prepare("INSERT INTO properties(id,owner_id,name,address,state_code,created_at,worksite_id) VALUES(?,?,?,?,?,?,?)").run(id,owner,id,'QA',state,now,site);
const scope=load('lib/regional-access.ts'), {first,all}=load('lib/maintenance.ts'), {propertyRegion}=load('lib/property-region.ts');
const api=load('lib/occupancy-api.ts').createOccupancyApi({
  getOperator:async()=>({ownerId:owner,actor:{userId:lead,fullName:'QA'}}),recheckOperator:async()=>{},
  operatorGuard:scope.regionalWriteGuard, first, all, db:()=>d1, noCache:{'Cache-Control':'no-store'}
});
const policy=(ids,revision=1)=>({MOBILIZA_MAINTENANCE_WORKSITES:JSON.stringify({[lead]:{revision,worksite_ids:ids}})});
const assigned=policy([a]), worker=load('build/sites-worker.ts').default;
function call({id,write,member=lead,binding=assigned,run}={}) {
  const origin='https://qa.local';
  const request=new Request(origin+'/api/occupancy'+(id&&!write?'?property_id='+id:''),{
    headers:{Origin:origin,'Content-Type':'application/json','oai-authenticated-user-id':member},
    method:write?'POST':'GET',body:write?JSON.stringify({property_id:id,property_revision:0,confirmed:true,request_id:randomUUID(),action:'room_create',name:'QA',capacity:1,capacity_confirmed:true}):undefined
  });
  return run ? scope.runWithRegionalAccess(request,d1,run,binding) : worker.fetch(request,{DB:d1,...binding},{props:{}});
}
(async()=>{

  const request=new Request('https://qa.local/api/occupancy',{headers:{'oai-authenticated-user-id':lead}});
  assert.equal((await scope.runWithRegionalAccess(request,d1,()=>assert.fail('omitted policy cannot authorize'))).status,403);
  sql.prepare("INSERT INTO app_members(user_id,email,display_name,role,status,revision,requested_at) VALUES('legacy-qa','unknown@example.test','Legacy QA','maintenance_lead','active',1,?)").run(now);
  assert.equal((await call({member:'legacy-qa'})).status,403);
  for(const binding of [{},{MOBILIZA_MAINTENANCE_WORKSITES:'{'},policy([]),policy([a],2),policy([a,'x'])])
    assert.equal((await call({binding})).status,403);
  console.log('PASS Missing, malformed or stale assignment denied');
  assert.deepEqual((await (await call()).json()).properties.map(p=>p.id),[houseA]);
  assert.equal((await call({id:houseA})).status,200);
  assert.equal((await call({id:houseB})).status,404);
  assert.equal((await call({id:houseB,write:true})).status,404);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM occupancy_rooms').get().n,0);
  const write=await call({id:houseA,write:true});
  assert.equal(write.status,200,await write.text());
  assert.deepEqual(sql.prepare('SELECT property_id FROM occupancy_rooms').all().map(r=>r.property_id),[houseA]);
  console.log('PASS Same-state properties isolated on listing, direct GET and persisted room POST');
  assert.equal(await call({run:async()=>{
    assert.deepEqual((await all('SELECT id FROM cost_centers')).map(row=>row.id),[a]);
    for(const site of [b,null])await assert.rejects(()=>propertyRegion(owner,'PA',site),{status:403});
    assert.equal((await propertyRegion(owner,'PA',a)).worksite_id,a);
    for (const t of ['regional_snapshots','property_creation_requests','property_inspections','property_inspection_events','mobilizations','property_front_photo_assets','request_intakes','person_profiles','occupancy_imports','work_orders','housing_handovers'])
      await all('SELECT * FROM '+t).catch(e=>{throw Error(t+' '+e.message)});
    return true;
  }}),true);
  assert.equal((await (await call({member:admin,binding:{}})).json()).properties.length,4);
  // Moving the last PA property to MG must also remove the associated catalogue.
  sql.prepare("UPDATE properties SET state_code='MG' WHERE id=?").run(houseA);
  assert.equal(await call({run:async()=>{
    for (const table of ['properties','occupancy_rooms','cost_centers','clients'])
      assert.deepEqual(await all('SELECT id FROM '+table),[]);
    await assert.rejects(()=>propertyRegion(owner,'PA',a));
    return true;
  }}),true);
  console.log('PASS Property assignment validation, related scoped SQL and ADM visibility');
  sql.prepare('UPDATE app_members SET revision=2 WHERE user_id=?').run(lead);
  assert.equal((await call()).status,403);
  console.log('PASS Revision change invalidates previous scope');
})().catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>sql.close());
