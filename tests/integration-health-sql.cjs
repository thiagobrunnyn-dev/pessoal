// Isolated PostgreSQL only. This test never calls a production service.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
let modulePath=process.env.PGLITE_MODULE;
if(!modulePath){try{modulePath=require.resolve('@electric-sql/pglite');}catch{console.log('SKIP integration-health-sql: configure PGLITE_MODULE');process.exit(0);}}
const root=path.resolve(__dirname,'..');
(async()=>{
 const {PGlite}=await import(pathToFileURL(modulePath).href),db=new PGlite();let passed=0;
 const query=(sql,args=[])=>db.query(sql,args),scalar=async(sql,args)=>(await query(sql,args)).rows[0];
 const report=async owner=>(await scalar('SELECT public.mobiliza_integration_health($1) AS report',[owner])).report;
 const queue=(r,key)=>r.queues.find(q=>q.key===key);
 const test=async(name,run)=>{await run();passed++;console.log('PASS',name);};
 try{
  await db.exec(fs.readFileSync(path.join(root,'db/n8n-legacy-schema-fixture.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(root,'db/integration-health-rpc.sql'),'utf8'));
  await db.exec('GRANT USAGE ON SCHEMA app TO service_role; GRANT SELECT ON app.omie_connections,app.omie_jobs,app.omie_cost_runs,app.laundry_rols,app.laundry_outbox,app.request_message_outbox TO service_role; GRANT SELECT(id,owner_id) ON app.request_invitations TO service_role;');
  await test('function is stable, invoker and restricted to the service role',async()=>{
   const row=await scalar("SELECT p.prosecdef,p.provolatile,p.proconfig,has_function_privilege('anon',p.oid,'EXECUTE') AS anon,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,has_function_privilege('service_role',p.oid,'EXECUTE') AS service FROM pg_proc p WHERE p.oid='public.mobiliza_integration_health(text)'::regprocedure");
   assert.equal(row.prosecdef,false);assert.equal(row.provolatile,'s');assert.ok(row.proconfig.includes('search_path=pg_catalog'));assert.equal(row.anon,false);assert.equal(row.authenticated,false);assert.equal(row.service,true);
  });
  await test('unknown owners return empty aggregates with owner_found false',async()=>{
   const r=await report('qa-unknown');assert.equal(r.owner_found,false);assert.equal(r.queues.length,3);for(const q of r.queues){assert.equal(q.counts.total,0);assert.equal(q.oldest_pending_at,null);assert.equal(q.last_success_at,null);}
  });
  await query('INSERT INTO app.omie_connections(owner_id) VALUES($1),($2)',['qa-owner-a','qa-owner-b']);
  for(const [id,owner,status,created,completed] of [
   ['qa-a-queued','qa-owner-a','queued','2020-01-01',null],['qa-a-sending','qa-owner-a','sending','2021-01-01',null],
   ['qa-a-uncertain','qa-owner-a','uncertain','2022-01-01','now'],['qa-a-error','qa-owner-a','error','2023-01-01','now'],
   ['qa-a-done','qa-owner-a','done','2024-01-01','now'],['qa-b-queued','qa-owner-b','queued','2010-01-01',null]]){
   await query("INSERT INTO app.omie_jobs(id,owner_id,kind,payload,fingerprint,status,created_at,completed_at) VALUES($1,$2,'create','{\"secret\":\"QA-PRIVATE-PAYLOAD\"}','qa',$3,$4,CASE WHEN $5='now' THEN now() ELSE NULL END)",[id,owner,status,created,completed]);
  }
  await query("INSERT INTO app.omie_cost_runs(id,owner_id,department_id,department_name,company_code,date_from,date_to,status,actor_id,actor_guard) VALUES('qa-cost-a','qa-owner-a','qa','QA','qa','2026-01-01','2026-01-31','error','qa','{}'),('qa-cost-b','qa-owner-b','qa','QA','qa','2026-01-01','2026-01-31','error','qa','{}')");
  await test('Omie counts and pending ages are isolated and cost review is explicit',async()=>{
   const r=await report('qa-owner-a'),q=queue(r,'omie');assert.equal(r.owner_found,true);assert.deepEqual(q.counts,{queued:1,sending:1,uncertain:1,failed:1,done:1,cancelled:0,review_required:1,total:5});assert.equal(Date.parse(q.oldest_pending_at),Date.parse('2020-01-01Z'));assert.ok(q.last_success_at);assert.equal(q.errors_24h,2);assert.equal(queue(await report('qa-owner-b'),'omie').counts.total,1);assert.ok(!JSON.stringify(r).includes('QA-PRIVATE-PAYLOAD'));
  });
  await test('cancelled Omie jobs stay visible without being counted as pending or failed',async()=>{
   await query("INSERT INTO app.omie_jobs(id,owner_id,kind,payload,fingerprint,status) VALUES('qa-cancelled','qa-owner-b','catalog','{}','qa','cancelled')");const q=queue(await report('qa-owner-b'),'omie');assert.equal(q.counts.cancelled,1);assert.equal(q.counts.total,2);assert.equal(q.counts.failed,0);assert.equal(Date.parse(q.oldest_pending_at),Date.parse('2010-01-01Z'));
  });
  await test('a confirmed empty owner differs from an unknown owner',async()=>{
   await query('INSERT INTO app.omie_connections(owner_id) VALUES($1)',['qa-empty']);const r=await report('qa-empty');assert.equal(r.owner_found,true);assert.equal(queue(r,'omie').counts.total,0);
  });
  await test('an undated failure does not produce a false zero for recent errors',async()=>{
   await query("UPDATE app.omie_jobs SET completed_at=NULL WHERE id='qa-a-error'");assert.equal(queue(await report('qa-owner-a'),'omie').errors_24h,null);
  });
  for(const [id,owner] of [['qa-rol-a','qa-owner-a'],['qa-rol-b','qa-owner-b']]){
   const point=id+'-point',profile=id+'-profile';
   await query("INSERT INTO app.laundry_points(id,owner_id,property_id,client_id,cost_center_id,name,address,city,destination,token) VALUES($1,$2,'qa-property','qa-client','qa-center','Ponto QA','Endereço QA','Cidade QA','Destino QA',$3)",[point,owner,id+'-token']);
   await query("INSERT INTO app.laundry_profiles(id,owner_id,user_id,client_id,point_id,registration,name,job,room,whatsapp,republic,consent) VALUES($1,$2,$3,'qa-client',$4,'QA','Pessoa QA','QA','QA','','República QA',false)",[profile,owner,id+'-user',point]);
   await query("INSERT INTO app.laundry_rols(id,owner_id,profile_id,point_id,protocol,week_start,snapshot,items) VALUES($1,$2,$3,$4,$5,'2026-01-01','{}','[]')",[id,owner,profile,point,id+'-protocol']);
  }
  for(const [id,rol,status] of [['qa-laundry-a-queued','qa-rol-a','queued'],['qa-laundry-a-sent','qa-rol-a','sent'],['qa-laundry-a-failed','qa-rol-a','failed'],['qa-laundry-b-queued','qa-rol-b','queued']])await query("INSERT INTO app.laundry_outbox(id,rol_id,kind,payload,status) VALUES($1,$2,$1,'{\"private\":\"QA-HIDDEN-CONTACT\"}',$3)",[id,rol,status]);
  await db.exec("INSERT INTO app.request_invitations(id,owner_id) VALUES('qa-invite-a','qa-owner-a'),('qa-invite-b','qa-owner-b');INSERT INTO app.request_message_outbox(id,invitation_id,kind,status) VALUES('qa-message-a','qa-invite-a','receipt','uncertain'),('qa-message-b','qa-invite-b','receipt','sent')");
  await test('laundry and historical request counts follow their parent owner',async()=>{
   const r=await report('qa-owner-a');assert.deepEqual(queue(r,'laundry').counts,{queued:1,sending:0,uncertain:0,failed:1,sent:1,total:3});assert.equal(queue(r,'laundry').errors_24h,1);assert.deepEqual(queue(r,'legacy_requests').counts,{queued:0,sending:0,uncertain:1,failed:0,sent:0,total:1});assert.equal(queue(r,'legacy_requests').last_success_at,null);assert.ok(!JSON.stringify(r).includes('QA-HIDDEN-CONTACT'));
  });
  const snapshot=async()=>JSON.stringify((await query("SELECT jsonb_build_object('omie',(SELECT jsonb_agg(to_jsonb(j)) FROM app.omie_jobs j),'laundry',(SELECT jsonb_agg(to_jsonb(o)) FROM app.laundry_outbox o),'requests',(SELECT jsonb_agg(to_jsonb(o)) FROM app.request_message_outbox o),'events',(SELECT jsonb_agg(to_jsonb(e)) FROM app.request_message_events e),'costs',(SELECT jsonb_agg(to_jsonb(c)) FROM app.omie_cost_runs c)) AS state")).rows);
  await test('repeated reports do not mutate queues, financial data or audit history',async()=>{
   const before=await snapshot();await report('qa-owner-a');await report('qa-owner-b');await report('qa-owner-a');assert.equal(await snapshot(),before);
  });
  await test('service role can read in a read-only transaction and anon/authenticated cannot execute',async()=>{
   await db.exec('BEGIN READ ONLY;SET LOCAL ROLE service_role');assert.equal((await report('qa-owner-a')).owner_found,true);await db.exec('ROLLBACK');
   for(const role of ['anon','authenticated']){await db.exec('BEGIN;SET LOCAL ROLE '+role);await assert.rejects(report('qa-owner-a'),/permission denied/);await db.exec('ROLLBACK');}
  });
  await test('invalid scopes are rejected and SQL-looking input remains a value',async()=>{
   for(const owner of [null,'',' ', 'a'.repeat(161)])await assert.rejects(report(owner),/Invalid health scope/);assert.equal((await report("qa' OR 1=1 --")).owner_found,false);
  });
  console.log(JSON.stringify({passed,total:passed}));
 }finally{await db.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
