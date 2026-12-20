// Offline: real SQLite migrations, synthetic metadata, controlled RPC/HTTP. Never sends a message.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {randomUUID}=require('node:crypto');
const {load,database}=require('./n8n-service-harness.cjs');
const {createIntegrationHealth}=load('lib/integration-health.ts');
const {createN8nDelivery}=load('lib/n8n-delivery.ts');
const {createN8nApi}=load('lib/n8n-api.ts');
const {createN8nSupabaseRpc}=load('lib/n8n-supabase-rpc.ts');
const {recordIntegrationCycle,recordIntegrationCycleBestEffort}=load('lib/integration-health-cycles.ts');
const {HEALTH_WORKFLOWS}=load('lib/n8n-health-events.ts');
const {RequestError}=load('lib/http-security.ts');
const {sqlite,d1}=database(),root=path.resolve(__dirname,'..');
const OWNER='owner-health-offline',OTHER='other-health-offline',LEGACY='legacy-health-offline';
const NOW=new Date('2026-12-05T15:00:00.000Z'),ISO=NOW.toISOString(),OLD='2026-12-05T13:00:00.000Z';
const TOKEN='a'.repeat(64),SECRET='PRIVATE_FIXTURE_PAYLOAD_TOKEN_PHONE_NAME';
const DELIVERY_URL='https://n8n.example.invalid/webhook/mobiliza-api-delivery';
const op={ownerId:OWNER,role:'owner',title:'QA',revision:0,actor:{userId:OWNER,displayName:'QA',fullName:'QA',email:''}};
const run=(sql,...args)=>sqlite.prepare(sql).run(...args),row=(sql,...args)=>sqlite.prepare(sql).get(...args);
function legacyReport(){return {owner_found:true,queues:[
  {key:'omie',counts:{queued:2,sending:1,done:8,failed:1,uncertain:1,cancelled:2,review_required:3,total:15},oldest_pending_at:OLD,last_success_at:ISO,errors_24h:null},
  {key:'laundry',counts:{queued:0,sending:0,sent:2,failed:0,uncertain:0,total:2},oldest_pending_at:null,last_success_at:ISO,errors_24h:0},
  {key:'legacy_requests',counts:{queued:0,sending:0,sent:0,failed:0,uncertain:0,total:0},oldest_pending_at:null,last_success_at:null,errors_24h:0},
]};}
const calls={rpc:[],probe:0,rechecks:0};
const dependencies={db:()=>d1,ownerId:OWNER,legacyOwnerId:()=>LEGACY,now:()=>NOW,getAdministrator:async()=>op,
  recheckOperator:async()=>{calls.rechecks++;},isRegionalRequest:()=>false,
  inspectDelivery:async()=>{calls.probe++;return {checked_at:ISO,n8n:'reachable',whatsapp:'connected',session_status:'WORKING',message:SECRET};},
  rpc:async(name,parameters)=>{calls.rpc.push({name,parameters});return legacyReport();},
};
async function get(changes={},suffix='',method='GET'){
  const response=await createIntegrationHealth({...dependencies,...changes}).GET(new Request('https://qa.example/api/integration-health'+suffix,{method}));
  return {response,body:await response.json()};
}
function chat(owner=OWNER,monitored=1,changed=OLD){
  const id=randomUUID();run('INSERT INTO whatsapp_chats(id,owner_id,chat_jid,name,monitored,monitored_changed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)',id,owner,id.replaceAll('-','')+'@g.us',SECRET,monitored,changed,ISO,ISO);return id;
}
function outbox(chatId,status='queued',owner=OWNER,created=OLD,sent=null){
  run('INSERT INTO whatsapp_outbox(id,owner_id,chat_id,body,status,created_by_user_id,created_by_name,request_id,created_at,sent_at,error) VALUES(?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),owner,chatId,SECRET,status,'qa',SECRET,randomUUID(),created,sent,SECRET);
}
function notice(status='queued',owner=OWNER,created=OLD,sent=null){
  run('INSERT INTO request_notices(id,owner_id,source,source_id,protocol,event,event_key,target,requester_jid,body,status,created_at,sent_at,error) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),owner,'intake',randomUUID(),SECRET,'received',randomUUID(),'requester','12025550123@c.us',SECRET,status,created,sent,SECRET);
}
function message(chatId,{owner=OWNER,body=SECRET,direction='in',sent=ISO,analyzed=null}={}){
  run('INSERT INTO whatsapp_messages(id,owner_id,chat_id,wa_message_id,direction,sender_jid,sender_name,kind,body,has_media,sent_at,received_at,analyzed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',randomUUID(),owner,chatId,randomUUID(),direction,'12025550123@c.us',SECRET,'text',body,0,sent,ISO,analyzed);
}
function failure({owner=OWNER,workflow=HEALTH_WORKFLOWS[0],execution='100',occurred=OLD,received=ISO}={}){
  run('INSERT INTO n8n_health_events(id,owner_id,workflow_id,execution_id,event_type,occurred_at,received_at) VALUES(?,?,?,?,?,?,?)',randomUUID(),owner,workflow,execution,'workflow_failed',occurred,received);
}
const q=(report,key)=>report.queues.find(q=>q.key===key);
const results=[];
async function test(name,fn){try{await fn();results.push(true);console.log('PASS',name);}catch(error){results.push(false);console.error('FAIL',name,error.stack);}}
(async()=>{
  await test('administrator, role, owner and regional gates reject before all probes',async()=>{
    const before={rpc:calls.rpc.length,probe:calls.probe};
    assert.equal((await get({getAdministrator:async()=>null})).response.status,401);
    for(const admin of [{...op,role:'operator'},{...op,integrationId:'integration-qa'},{...op,ownerId:OTHER}]) assert.equal((await get({getAdministrator:async()=>admin})).response.status,403);
    assert.equal((await get({isRegionalRequest:()=>true})).response.status,403);
    assert.equal((await get({ownerId:''})).response.status,403);
    assert.equal((await get({recheckOperator:async()=>{throw new RequestError('Acesso encerrado.',401);}})).response.status,401);
    assert.deepEqual({rpc:calls.rpc.length,probe:calls.probe},before);
  });
  await test('URL owner overrides and writes are rejected without reading queues or probing delivery',async()=>{
    const before={rpc:calls.rpc.length,probe:calls.probe};
    assert.equal((await get({},'?owner_id='+OTHER)).response.status,400);
    assert.equal((await get({},'?recheck=true')).response.status,400);
    assert.equal((await get({},'','POST')).response.status,405);
    assert.deepEqual({rpc:calls.rpc.length,probe:calls.probe},before);
  });
  await test('confirmed empty queues are zero, unobserved route histories are null, and GET changes no data',async()=>{
    const before=row('SELECT total_changes() n').n,rechecks=calls.rechecks;
    const {response,body}=await get();assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(body.queues.length,6);
    assert.equal(q(body,'groups').state,'confirmed');assert.equal(q(body,'groups').counts.total,0);
    assert.equal(q(body,'analysis').counts.pending,0);assert.equal(q(body,'groups').errors_24h,null);
    assert.equal(q(body,'omie').counts.review_required,3);assert.equal(q(body,'omie').counts.failed,1);
    assert.equal(q(body,'legacy_requests').counts.total,0);
    assert.equal(body.routes.length,6);assert.ok(body.routes.every(r=>r.last_attempt_at===null&&r.last_http_status===null));
    assert.equal(body.checks.delivery.whatsapp,'connected');assert.equal(body.checks.delivery.message,null);
    assert.equal(calls.rechecks-rechecks,2);assert.deepEqual(calls.rpc.at(-1),{name:'mobiliza_integration_health',parameters:{p_owner_id:LEGACY}});
    assert.equal(row('SELECT total_changes() n').n,before);assert.doesNotMatch(JSON.stringify(body),new RegExp(SECRET+'|'+OTHER+'|'+LEGACY));
  });
  await test('D1 queue aggregates isolate owners and expose dates and counts without bodies or destinations',async()=>{
    const c=chat(),other=chat(OTHER);
    for(const status of ['queued','sending','sent','failed','cancelled']){outbox(c,status,OWNER,OLD,status==='sent'?ISO:null);notice(status,OWNER,OLD,status==='sent'?ISO:null);}
    for(let i=0;i<4;i++){outbox(other,'queued',OTHER);notice('failed',OTHER);}
    const before=row('SELECT total_changes() n').n,{body}=await get();
    for(const key of ['groups','requests']){assert.deepEqual(q(body,key).counts,{queued:1,sending:1,sent:1,failed:1,cancelled:1,total:5});assert.equal(q(body,key).oldest_pending_at,OLD);assert.equal(q(body,key).last_success_at,ISO);assert.equal(q(body,key).errors_24h,null);}
    assert.equal(row('SELECT total_changes() n').n,before);assert.doesNotMatch(JSON.stringify(body),new RegExp(SECRET+'|12025550123|@g.us|@c.us'));
  });
  await test('analysis backlog honors owner, direction, text, monitoring start and retention boundaries',async()=>{
    const c=chat(),off=chat(OWNER,0),other=chat(OTHER);
    message(c);message(c,{analyzed:ISO});
    for(const body of [null,'','   '])message(c,{body});
    message(c,{direction:'out'});message(c,{sent:'2026-12-05T12:00:00.000Z'});
    message(c,{sent:'2026-01-01T00:00:00.000Z'});message(off);message(other,{owner:OTHER});
    const report=(await get()).body;assert.deepEqual(q(report,'analysis').counts,{pending:1,analyzed:1,total:2});
    assert.equal(q(report,'analysis').oldest_pending_at,ISO);assert.equal(q(report,'analysis').last_success_at,ISO);
  });
  await test('legacy unconfigured, failed or malformed results remain unknown, including review counts',async()=>{
    const cases=[{legacyOwnerId:()=>undefined},{rpc:async()=>{throw Error(SECRET);}},{rpc:async()=>({owner_found:false,queues:[]})},{rpc:async()=>{const report=legacyReport();delete report.queues[0].counts.review_required;return report;}}];
    for(const changes of cases){const {response,body}=await get(changes);assert.equal(response.status,200);assert.equal(q(body,'omie').state,'unavailable');assert.equal(q(body,'omie').counts.queued,null);assert.equal(q(body,'omie').counts.review_required,null);assert.doesNotMatch(JSON.stringify(body),new RegExp(SECRET));}
    const {body}=await get({rpc:async()=>{const report=legacyReport();report.queues[0].counts.queued='2';return report;}});assert.equal(q(body,'omie').counts.total,null);
  });
  await test('unavailable D1 is unknown, and a thrown delivery probe is redacted without losing other checks',async()=>{
    const {response,body}=await get({db:()=>{throw Error(SECRET);},inspectDelivery:()=>{throw Error(SECRET);}});
    assert.equal(response.status,200);for(const key of ['groups','requests','analysis']){assert.equal(q(body,key).state,'unavailable');assert.equal(q(body,key).counts.total,null);}
    assert.equal(body.failures.last24h,null);assert.equal(body.checks.delivery.whatsapp,'unknown');assert.equal(q(body,'omie').state,'confirmed');assert.doesNotMatch(JSON.stringify(body),new RegExp(SECRET));
  });
  await test('revocation after asynchronous checks suppresses the report and causes no business mutations',async()=>{
    let checks=0;const before=row('SELECT total_changes() n').n;
    const {response,body}=await get({recheckOperator:async()=>{if(++checks===2)throw new RequestError('Acesso encerrado.',401);}});
    assert.equal(checks,2);assert.equal(response.status,401);assert.deepEqual(body,{error:'Acesso encerrado.'});assert.equal(row('SELECT total_changes() n').n,before);
  });
  await test('recent failures expose only allowlisted metadata and verified labels, with occurred-at 24h count',async()=>{
    failure();failure({workflow:HEALTH_WORKFLOWS[1],execution:null});failure({owner:OTHER});
    failure({execution:'101',occurred:'2026-12-01T15:00:00.000Z'});
    failure({workflow:SECRET,execution:'102'});failure({execution:SECRET});
    const {body}=await get();assert.equal(body.failures.last24h,4);assert.equal(body.failures.recent.length,3);
    assert.ok(body.failures.recent.some(e=>e.workflow_label==='Omie · Compras e catálogos'));
    assert.ok(body.failures.recent.every(e=>Object.keys(e).sort().join(',')==='event_type,execution_id,occurred_at,received_at,workflow_id,workflow_label'));
    assert.doesNotMatch(JSON.stringify(body),new RegExp(SECRET+'|'+OTHER));
  });
  await test('delivery probe uses exactly dry_run and configured session, bounded timeout and no destination',async()=>{
    let request;const original=AbortSignal.timeout,durations=[];AbortSignal.timeout=ms=>{durations.push(ms);return new AbortController().signal;};
    try{
      const probe=createN8nDelivery(()=>({url:DELIVERY_URL,token:TOKEN,session:'qa'}),async(url,init)=>{request={url,init};return Response.json({ready:true,session_status:'WORKING',messages_sent:0,phone:SECRET,body:SECRET});},()=>NOW);
      const result=await probe.inspect();assert.equal(result.n8n,'reachable');assert.equal(result.whatsapp,'connected');assert.equal(result.checked_at,ISO);
      assert.equal(request.url,DELIVERY_URL);assert.equal(request.init.method,'POST');assert.equal(request.init.redirect,'manual');assert.deepEqual(JSON.parse(request.init.body),{dry_run:true,session:'qa'});assert.deepEqual(durations,[12000]);assert.doesNotMatch(JSON.stringify(result),new RegExp(SECRET+'|'+TOKEN));
    }finally{AbortSignal.timeout=original;}
  });
  await test('delivery disconnected, unknown, malformed, oversized and absent config stay distinct and safe',async()=>{
    const config=()=>({url:DELIVERY_URL,token:TOKEN,session:'qa'});
    for(const status of ['FAILED','STOPPED','STARTING','SCAN_QR_CODE']){const result=await createN8nDelivery(config,async()=>Response.json({ready:false,session_status:status,messages_sent:0})).inspect();assert.equal(result.n8n,'reachable');assert.equal(result.whatsapp,'disconnected');}
    for(const value of [{ready:false,session_status:'WORKING',messages_sent:0},{ready:false,session_status:SECRET,messages_sent:0},{ready:true,session_status:'WORKING',messages_sent:1},null]){const result=await createN8nDelivery(config,async()=>Response.json(value)).inspect();assert.equal(result.whatsapp,'unknown');assert.doesNotMatch(JSON.stringify(result),new RegExp(SECRET));}
    for(const response of [new Response(SECRET,{status:502}),new Response(SECRET),Response.json({ready:true,session_status:'WORKING',messages_sent:0,raw:SECRET.repeat(200)})])assert.equal((await createN8nDelivery(config,async()=>response).inspect()).whatsapp,'unknown');
    let invoked=false;assert.equal((await createN8nDelivery(()=>({}),async()=>{invoked=true;throw Error(SECRET);}).inspect()).n8n,'not_configured');assert.equal(invoked,false);
    const timeout=await createN8nDelivery(config,async()=>{throw new DOMException(SECRET,'TimeoutError');}).inspect();assert.equal(timeout.n8n,'unreachable');assert.equal(timeout.whatsapp,'unknown');assert.doesNotMatch(JSON.stringify(timeout),new RegExp(SECRET));
  });
  await test('health transport permits only the fixed new RPC, with server credentials and public profile',async()=>{
    const calls=[];const rpc=createN8nSupabaseRpc(()=>({origin:'https://'+'a'.repeat(20)+'.supabase.co',key:'sb_secret_'+'A'.repeat(32)}),async(url,init)=>{calls.push({url,init});return Response.json(legacyReport());});
    assert.equal((await rpc('mobiliza_integration_health',{p_owner_id:LEGACY})).owner_found,true);
    assert.match(calls[0].url,/\/rest\/v1\/rpc\/mobiliza_integration_health$/);assert.equal(calls[0].init.headers['Content-Profile'],'public');assert.deepEqual(JSON.parse(calls[0].init.body),{p_owner_id:LEGACY});
    await assert.rejects(()=>rpc('arbitrary_read',{p_owner_id:OTHER}),error=>error.status===400);assert.equal(calls.length,1);
  });
  await test('cycle updates remain monotonic across overlapping completion order and owner isolation',async()=>{
    const t0=new Date('2026-12-05T10:00:00.000Z'),t1=new Date('2026-12-05T10:01:00.000Z'),t2=new Date('2026-12-05T10:02:00.000Z'),t3=new Date('2026-12-05T10:03:00.000Z');
    await recordIntegrationCycle(d1,OWNER,'omie',t1,t2,503);await recordIntegrationCycle(d1,OWNER,'omie',t0,t3,200);
    await recordIntegrationCycle(d1,OWNER,'omie',t0,t1,502);await recordIntegrationCycle(d1,OTHER,'omie',NOW,NOW,200);
    const saved=row('SELECT * FROM integration_health_cycles WHERE owner_id=? AND route=?',OWNER,'omie');assert.equal(saved.last_attempt_at,t1.toISOString());assert.equal(saved.last_http_status,503);assert.equal(saved.last_ok_at,t3.toISOString());assert.equal(saved.last_failure_at,t2.toISOString());
    const {body}=await get();const r=body.routes.find(r=>r.key==='omie');assert.equal(r.last_attempt_at,t1.toISOString());assert.equal(r.last_failure_at,t2.toISOString());assert.notEqual(r.last_ok_at,ISO);
  });
  await test('only authenticated POSTs record cycles; GET readiness and administrative GET are not heartbeats',async()=>{
    const fixture=database(),db=fixture.d1,local=fixture.sqlite;let rpcCalls=0;
    const api=createN8nApi({db:()=>db,ownerId:OWNER,now:()=>NOW,config:()=>({token:TOKEN,session:'qa',legacyOwnerId:LEGACY}),rpc:async()=>{rpcCalls++;return {job:null};},ready:async()=>{throw Error('No delivery permitted');},deliver:async()=>{throw Error('No delivery permitted');},ingest:async()=>{throw Error('No ingest expected');}});
    const call=async(method,body,headers={authorization:'Bearer '+TOKEN})=>{const req=new Request('https://qa.example/api/omie/worker',{method,headers:{'Content-Type':'application/json',...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})});return api.route('omie')[method](req);};
    assert.equal((await call('GET')).status,200);assert.equal(local.prepare('SELECT count(*) n FROM integration_health_cycles').get().n,0);
    assert.equal((await call('POST',{action:'claim'},{})).status,401);assert.equal(local.prepare('SELECT count(*) n FROM integration_health_cycles').get().n,0);
    const success=await call('POST',{action:'claim'});assert.equal(success.status,200);assert.deepEqual(await success.json(),{job:null});assert.equal(rpcCalls,1);
    let cycle=local.prepare('SELECT * FROM integration_health_cycles').get();assert.equal(cycle.owner_id,OWNER);assert.equal(cycle.last_ok_at,ISO);assert.equal(cycle.last_http_status,200);assert.equal(cycle.last_failure_at,null);
    const failure=await call('POST',{action:'invalid',body:SECRET});assert.equal(failure.status,400);assert.doesNotMatch(await failure.text(),new RegExp(SECRET));cycle=local.prepare('SELECT * FROM integration_health_cycles').get();assert.equal(cycle.last_http_status,400);assert.equal(cycle.last_failure_at,ISO);assert.equal(rpcCalls,1);
    const before=JSON.stringify(cycle);await call('GET');assert.equal(JSON.stringify(local.prepare('SELECT * FROM integration_health_cycles').get()),before);
    assert.equal(local.prepare('SELECT count(*) n FROM whatsapp_outbox').get().n,0);assert.equal(local.prepare('SELECT count(*) n FROM request_notices').get().n,0);
    const columns=local.prepare('PRAGMA table_info(integration_health_cycles)').all().map(r=>r.name);assert.deepEqual(columns,['owner_id','route','last_attempt_at','last_ok_at','last_failure_at','last_http_status']);
  });
  await test('all six adapters record authenticated POST outcomes, never GET readiness or rejected machine credentials',async()=>{
    const fixture=database(),local=fixture.sqlite,waiters=[];let sends=0;
    const api=createN8nApi({db:()=>fixture.d1,ownerId:OWNER,now:()=>NOW,waitUntil:pending=>waiters.push(pending),config:()=>({token:TOKEN,session:'qa',legacyOwnerId:LEGACY}),rpc:async()=>{throw Error('No RPC for invalid action');},ready:async()=>{sends++;},deliver:async()=>{sends++;throw Error('No send');},ingest:async()=>{sends++;throw Error('No ingest');}});
    const routes=['events','groups','requests','health','omie','laundry'];
    for(const key of routes){
      const scheduled=waiters.length;
      const request=(method,auth=true)=>new Request('https://qa.example/api/fixture',{method,headers:{'Content-Type':'application/json',...(auth?{authorization:'Bearer '+TOKEN}:{})},...(method==='POST'?{body:'{"action":"invalid"}'}:{})});
      assert.equal((await api.route(key).GET(request('GET'))).status,200);
      assert.equal((await api.route(key).POST(request('POST',false))).status,401);
      assert.equal(waiters.length,scheduled);
      assert.equal(local.prepare('SELECT count(*) n FROM integration_health_cycles WHERE route=?').get(key).n,0);
      assert.equal((await api.route(key).POST(request('POST'))).status,400);
      assert.equal(waiters.length,scheduled+1);await waiters.at(-1);
      const cycle=local.prepare('SELECT * FROM integration_health_cycles WHERE route=?').get(key);assert.equal(cycle.owner_id,OWNER);assert.equal(cycle.last_attempt_at,ISO);assert.equal(cycle.last_ok_at,null);assert.equal(cycle.last_failure_at,ISO);assert.equal(cycle.last_http_status,400);
    }
    assert.equal(local.prepare('SELECT count(*) n FROM integration_health_cycles').get().n,6);assert.equal(sends,0);
  });
  await test('delivery inspection honors an aborted request and returns unknown rather than claiming connectivity',async()=>{
    const original=AbortSignal.timeout;let seen=0;
    AbortSignal.timeout=ms=>{assert.equal(ms,12000);const controller=new AbortController();queueMicrotask(()=>controller.abort(new DOMException(SECRET,'TimeoutError')));return controller.signal;};
    try{
      const probe=createN8nDelivery(()=>({url:DELIVERY_URL,token:TOKEN,session:'qa'}),async(url,init)=>{seen++;return new Promise((resolve,reject)=>{if(init.signal.aborted)reject(init.signal.reason);else init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true});});});
      const result=await probe.inspect();assert.equal(seen,1);assert.equal(result.n8n,'unreachable');assert.equal(result.whatsapp,'unknown');assert.equal(result.session_status,null);assert.doesNotMatch(JSON.stringify(result),new RegExp(SECRET));
    }finally{AbortSignal.timeout=original;}
  });
  await test('telemetry failures and timeout preserve original API response and cannot retry delivery',async()=>{
    let calls=0;const waiters=[];const api=createN8nApi({db:()=>{throw Error(SECRET);},ownerId:OWNER,now:()=>NOW,waitUntil:pending=>{waiters.push(pending);throw Error(SECRET);},config:()=>({token:TOKEN,legacyOwnerId:LEGACY}),rpc:async()=>{calls++;return {job:null};},ready:async()=>{throw Error('no send');},deliver:async()=>{throw Error('no send');},ingest:async()=>{throw Error('no ingest');}});
    const response=await api.route('omie').POST(new Request('https://qa.example/api/omie/worker',{method:'POST',headers:{authorization:'Bearer '+TOKEN,'Content-Type':'application/json'},body:'{"action":"claim"}'}));assert.equal(response.status,200);assert.deepEqual(await response.json(),{job:null});assert.equal(calls,1);
    assert.equal(waiters.length,1);assert.equal(await waiters[0],undefined);
    await recordIntegrationCycleBestEffort(()=>{throw Error(SECRET);});const start=Date.now();await recordIntegrationCycleBestEffort(()=>new Promise(()=>{}));assert.ok(Date.now()-start<1500,'telemetry has a bounded wait');
  });
  await test('background registration retains the exact caught write after the response wait expires',async()=>{
    let finish,writes=0,settled=false;const waiters=[];
    const write=new Promise(resolve=>{finish=resolve;});
    await recordIntegrationCycleBestEffort(()=>{writes++;return write;},pending=>{waiters.push(pending);pending.then(()=>{settled=true;});});
    assert.equal(writes,1);assert.equal(waiters.length,1);assert.equal(settled,false);
    finish();assert.equal(await waiters[0],undefined);assert.equal(settled,true);
    let reject;const rejected=new Promise((resolve,no)=>{reject=no;});const caught=[];
    const recording=recordIntegrationCycleBestEffort(()=>rejected,pending=>caught.push(pending));
    reject(Error(SECRET));await recording;assert.equal(caught.length,1);assert.equal(await caught[0],undefined);
    const runtime=fs.readFileSync(path.join(root,'lib/n8n-runtime.ts'),'utf8');assert.match(runtime,/import\s*\{env,waitUntil\}\s*from 'cloudflare:workers'/);assert.match(runtime,/createN8nApi\(\{db, ownerId: SITE_OWNER_ID, waitUntil,/);
  });
  await test('route exports only an uncached GET bound to the administrator factory',()=>{
    const filename=path.join(root,'app/api/integration-health/route.ts'),module={exports:{}};const GET=()=>{};
    const source=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    new Function('require','module','exports',source)(id=>{assert.match(id,/integration-health-runtime$/);return {integrationHealth:{GET}};},module,module.exports);
    assert.equal(module.exports.dynamic,'force-dynamic');assert.equal(module.exports.GET,GET);assert.equal(module.exports.POST,undefined);
    const runtime=fs.readFileSync(path.join(root,'lib/integration-health-runtime.ts'),'utf8');assert.match(runtime,/ownerId:SITE_OWNER_ID/);assert.match(runtime,/inspectDelivery:bridge\.inspect/);assert.doesNotMatch(runtime,/N8N_API_KEY|\.deliver|\.ready|searchParams/);
  });
  console.log(`${results.filter(Boolean).length}/${results.length} integration health checks passed`);if(results.includes(false))process.exitCode=1;
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
