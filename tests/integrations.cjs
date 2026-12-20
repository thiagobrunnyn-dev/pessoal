// Real handlers + migrations + in-memory SQLite. No network or production mutations.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{randomUUID,createHash}=require('node:crypto');
const {PDFDocument,PDFName}=require('pdf-lib');
const root=path.resolve(__dirname,'..'),OWNER=require('./owner-fixture-harness.cjs').ownerId;
const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
for(const file of fs.readdirSync(root+'/drizzle').filter(x=>/^\d{4}.*\.sql$/.test(x)).sort())sqlite.exec(fs.readFileSync(root+'/drizzle/'+file,'utf8'));
const owner={userId:OWNER,email:'qa@example.test',displayName:'Owner QA',fullName:'Owner QA'};let actor=owner,beforeBatch=null,onPdfPut=null;
const pdfObjects=new Map(),pdfBucket={put:async(k,b)=>{pdfObjects.set(k,new Uint8Array(b));if(onPdfPut){const hook=onPdfPut;onPdfPut=null;hook();}},get:async k=>{const b=pdfObjects.get(k);return b?{size:b.length,arrayBuffer:async()=>b.slice().buffer}:null;},delete:async k=>pdfObjects.delete(k)};
class Statement{constructor(sql,args=[]){this.sql=sql;this.args=args;}bind(...args){return new Statement(this.sql,args);}async first(){return sqlite.prepare(this.sql).get(...this.args)||null;}async all(){return {results:sqlite.prepare(this.sql).all(...this.args)};}async run(){return {meta:sqlite.prepare(this.sql).run(...this.args)};}}
const d1={prepare:sql=>new Statement(sql),batch:async(statements)=>{if(beforeBatch){const hook=beforeBatch;beforeBatch=null;await hook();}sqlite.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>({meta:sqlite.prepare(s.sql).run(...s.args)}));sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
const cache={};function load(file){file=path.resolve(root,file);if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'));if(cache[file])return cache[file].exports;const module={exports:{}};cache[file]=module;const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;const req=id=>{if(id==='cloudflare:workers')return {env:{DB:d1,BUCKET:pdfBucket}};if(id==='next/navigation')return {redirect:p=>{throw Error('Redirect '+p)},notFound:()=>{throw Error('Not found')}};if(id.endsWith('app/chatgpt-auth'))return {getChatGPTUser:async()=>actor,requireChatGPTUser:async()=>actor};if(id.startsWith('.')){const p=path.resolve(path.dirname(file),id);return load(p+(path.extname(p)?'':'.ts'));}return require(id);};new Function('require','module','exports',js)(req,module,module.exports);return module.exports;}
const settings=load('app/api/settings/integrations/route.ts'),gateway=load('lib/integration-gateway.ts'),docs=load('lib/integration-docs.ts'),ctx=load('lib/integration-context.ts'),access=load('lib/app-access.ts'),handlers=load('lib/integration-handlers.ts');
const get=(sql,...args)=>sqlite.prepare(sql).get(...args),run=(sql,...args)=>sqlite.prepare(sql).run(...args);
const adminRequest=(method,body,origin='https://qa.example')=>new Request('https://qa.example/api/settings/integrations',{method,headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
const call=(token,path='access',method='GET',body,extra={})=>{const headers={...(token?{authorization:'Bearer '+token}:{}),...extra};let raw=body;if(body&&!(body instanceof FormData)){headers['content-type']='application/json';raw=JSON.stringify(body);}return gateway.integrationGateway(new Request('https://qa.example/api/integrations/v1/'+path,{method,headers,...(raw?{body:raw}:{})}),{params:Promise.resolve({path:path.split('?')[0].split('/')})});};
async function key(permission='read',id=randomUUID()){actor=owner;const response=await settings.POST(adminRequest('POST',{id,name:'Synthetic n8n',permission,days:7,confirmed:true}));assert.equal(response.status,201);return {...await response.json(),permission};}
const report=[];async function test(name,fn){try{await fn();report.push([name,true]);console.log('PASS',name);}catch(e){report.push([name,false]);console.error('FAIL',name,e.stack);}}
(async()=>{let read,write,company,createBody;
await test('migration creates no credentials or production records',()=>{assert.equal(get('SELECT count(*) n FROM integration_keys').n,0);assert.equal(get('SELECT count(*) n FROM clients').n,0);assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);});
await test('anonymous and non-owner cannot issue credentials',async()=>{actor=null;assert.equal((await settings.GET()).status,401);actor={...owner,userId:'other'};assert.equal((await settings.POST(adminRequest('POST',{}))).status,401);actor=owner;assert.equal((await settings.POST(adminRequest('POST',{},'https://evil.example'))).status,403);});
await test('token creation stores only hash; lists never return secrets',async()=>{read=await key();write=await key('write');assert.match(read.token,/^mbl_[a-f0-9]{64}$/);const stored=get('SELECT * FROM integration_keys WHERE id=?',read.id);assert.match(stored.token_hash,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(stored).includes(read.token));const list=await (await settings.GET()).json();assert.equal(list.keys.length,2);assert.ok(!JSON.stringify(list).includes('token_hash'));assert.ok(!JSON.stringify(list).includes(read.token));});
await test('same creation request never issues another secret',async()=>{const r=await settings.POST(adminRequest('POST',{id:read.id,name:'Synthetic n8n',permission:'read',days:7,confirmed:true}));assert.equal(r.status,409);assert.equal(get('SELECT count(*) n FROM integration_keys').n,2);});
await test('missing/forged credentials rejected even with owner browser identity',async()=>{actor=owner;assert.equal((await call(null)).status,401);assert.equal((await call('mbl_'+'0'.repeat(64))).status,401);assert.equal((await call(read.token,'access','GET',undefined,{cookie:'anything=1'})).status,403);assert.equal((await call(read.token,'access','GET',undefined,{origin:'https://qa.example'})).status,403);});
await test('valid token works without browser login and reports its permission',async()=>{actor=null;const r=await call(read.token);assert.equal(r.status,200);assert.equal((await r.json()).permission,'read');assert.match(r.headers.get('cache-control'),/no-store/);assert.ok(get('SELECT last_used_at FROM integration_keys WHERE id=?',read.id).last_used_at);});
await test('read token cannot POST or DELETE operational records',async()=>{assert.equal((await call(read.token,'handovers','POST',{})).status,403);assert.equal((await call(read.token,'archive','DELETE',{})).status,403);assert.equal(get('SELECT count(*) n FROM clients').n,0);});
await test('fixed route allowlist rejects administrative and public session functions',async()=>{for(const p of ['members','settings/integrations','settings/google-maps','visit-access','cleaning/access','guest-channel-settings','people/private','execution-acceptances','anything'])assert.equal((await call(write.token,p)).status,404,p);assert.equal((await call(write.token,'control','DELETE',{})).status,405);});
await test('POST creates client with service attribution and retry deduplicates',async()=>{createBody={action:'client',name:'SYNTHETIC CLIENT',entity_type:'external_client',request_id:randomUUID()};let r=await call(write.token,'handovers','POST',createBody);assert.equal(r.status,200,await r.clone().text());company=(await r.json()).id;assert.equal(get('SELECT created_by FROM clients WHERE id=?',company).created_by,'integration:'+write.id);r=await call(write.token,'handovers','POST',createBody);assert.equal(r.status,200);assert.equal((await r.json()).id,company);assert.equal(get('SELECT count(*) n FROM clients').n,1);});
await test('GET reads saved data; query parameters and permission stay intact',async()=>{let r=await call(read.token,'client-catalog');assert.equal(r.status,200,await r.clone().text());assert.match(await r.text(),/SYNTHETIC CLIENT/);r=await call(read.token,'archive?entity=client&id='+company);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).id,company);});
await test('DELETE archives reversibly, retries idempotently, and retains audit',async()=>{const current=await (await call(read.token,'archive?entity=client&id='+company)).json();const body={entity:'client',id:company,expected_revision:current.revision,request_id:randomUUID(),reason:'Synthetic archive',confirmed:true};let r=await call(write.token,'archive','DELETE',body);assert.equal(r.status,200,await r.clone().text());assert.equal((await r.json()).action,'archive');assert.ok(get('SELECT archived_at FROM clients WHERE id=?',company).archived_at);r=await call(write.token,'archive','DELETE',body);assert.equal(r.status,200);assert.equal((await r.json()).alreadySaved,true);assert.equal(get('SELECT count(*) n FROM archive_events WHERE entity_id=?',company).n,1);r=await call(write.token,'archive','POST',{...body,action:'restore',expected_revision:current.revision+1,request_id:randomUUID()});assert.equal(r.status,200,await r.clone().text());assert.equal(get('SELECT archived_at FROM clients WHERE id=?',company).archived_at,null);});
await test('DELETE rejects missing confirmation, stale revisions and foreign records',async()=>{const body={entity:'client',id:company,expected_revision:0,request_id:randomUUID(),reason:'Synthetic',confirmed:false};assert.equal((await call(write.token,'archive','DELETE',body)).status,400);assert.equal((await call(write.token,'archive','DELETE',{...body,confirmed:true})).status,409);assert.equal((await call(write.token,'archive','DELETE',{...body,id:randomUUID(),confirmed:true})).status,404);});
await test('multipart POST creates vehicle and GET pagination works with read token',async()=>{const f=new FormData();for(const [k,v]of Object.entries({action:'create',id:randomUUID(),request_id:randomUUID(),expected_revision:'0',confirmed:'yes',plate:'AAA1A11',brand:'Synthetic',model:'QA',year:'2020',state_code:'CE'}))f.set(k,v);const r=await call(write.token,'vehicles','POST',f);assert.equal(r.status,200,await r.clone().text());const list=await call(read.token,'vehicles?page=0&status=active');assert.equal(list.status,200,await list.clone().text());const data=await list.json();assert.equal(data.vehicles.length,1);assert.equal(data.has_more,false);});
await test('service tokens cannot submit personal signatures',async()=>{const f=new FormData();for(const[k,v]of Object.entries({action:'sign',request_id:randomUUID(),property_id:randomUUID(),confirmed:'yes'}))f.set(k,v);assert.equal((await call(write.token,'property-inspections','POST',f)).status,403);});
await test('read token does not leak foreign owner rows',async()=>{run('INSERT INTO clients(id,owner_id,name,created_at,created_by,request_id) VALUES(?,?,?,?,?,?)',randomUUID(),'foreign-owner','DO_NOT_LEAK',new Date().toISOString(),'foreign',randomUUID());assert.ok(!(await (await call(read.token,'client-catalog')).text()).includes('DO_NOT_LEAK'));});
await test('revocation before business transaction prevents write',async()=>{const temporary=await key('write');actor=null;beforeBatch=()=>run('UPDATE integration_keys SET revoked_at=? WHERE id=?',new Date().toISOString(),temporary.id);const f=new FormData();for(const[k,v]of Object.entries({action:'create',id:randomUUID(),request_id:randomUUID(),expected_revision:'0',confirmed:'yes',plate:'BBB1B11',state_code:'CE'}))f.set(k,v);const r=await call(temporary.token,'vehicles','POST',f);assert.notEqual(r.status,200);assert.equal(get("SELECT count(*) n FROM vehicles WHERE plate='BBB1B11'").n,0);});
await test('owner revocation is idempotent and immediately blocks calls',async()=>{const temporary=await key();actor=owner;const request=()=>adminRequest('DELETE',{id:temporary.id,confirmed:true});assert.equal((await settings.DELETE(request())).status,200);assert.equal((await settings.DELETE(request())).status,200);assert.equal((await call(temporary.token)).status,401);});
await test('read token can revoke only itself',async()=>{const temporary=await key();actor=null;assert.equal((await call(temporary.token,'access','DELETE')).status,200);assert.equal((await call(temporary.token)).status,401);assert.equal((await call(read.token)).status,200);});
await test('expired token is rejected',async()=>{const temporary=await key();run('UPDATE integration_keys SET expires_at=? WHERE id=?','2000-01-01T00:00:00.000Z',temporary.id);assert.equal((await call(temporary.token)).status,401);});
await test('rate limit returns 429 with Retry-After',async()=>{const temporary=await key();run('UPDATE integration_keys SET rate_window=?,rate_count=120 WHERE id=?',Math.floor(Date.now()/60000),temporary.id);const r=await call(temporary.token);assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');});
await test('AsyncLocalStorage isolates concurrent requests and browser access',async()=>{actor=null;const a={id:read.id,ownerId:OWNER,name:'Read',permission:'read'},b={id:write.id,ownerId:OWNER,name:'Write',permission:'write'};await Promise.all([a,b].map(g=>ctx.withIntegration(g,async()=>{await new Promise(resolve=>setImmediate(resolve));assert.equal((await access.getOperator()).integrationId,g.id);})));assert.equal(await access.getOperator(),null);actor=owner;assert.equal((await access.getOperator()).role,'owner');assert.equal((await access.getOperator()).integrationId,undefined);});
// Exercise inspection attachment through the normal authenticated gateway only.
let pdfProperty,pdfSaved,pdfBytes,pdfFile,pdfForm,pdfSeed;
await test('inspection gateway read/write contract preserves original PDF and deduplicates',async()=>{
 actor=null;
 pdfSeed=(ownerId=OWNER,state='PA')=>{
  const id=randomUUID();
  run('INSERT INTO properties(id,owner_id,name,address,state_code,created_at) VALUES(?,?,?,?,?,?)',id,ownerId,'SYNTHETIC PDF PROPERTY','Synthetic address',state,'2026-01-01');
  return id;
 };
 pdfProperty=pdfSeed();
 const doc=await PDFDocument.create();
 for(let n=0;n<4;n++)doc.addPage();
 doc.catalog.set(PDFName.of('OpenAction'),doc.context.obj([doc.getPages()[0].ref,PDFName.of('Fit')]));
 pdfBytes=await doc.save();
 pdfFile=new File([pdfBytes],'synthetic-inspection.pdf',{type:'application/pdf'});
 pdfForm=(property=pdfProperty,request=randomUUID(),extra={})=>{
  const f=new FormData();
  for(const [k,v]of Object.entries({file:pdfFile,property_id:property,property_revision:'0',scope_version:'0',request_id:request,mode:'attachment_only',confirmed:'yes',...extra}))f.set(k,v);
  return f;
 };
 const endpoint='inspection-pdf-imports';
 let r=await call(read.token,endpoint+'?property_id='+pdfProperty);
 assert.equal(r.status,200,await r.clone().text());
 const initial=await r.json();
 assert.equal(initial.property.revision,0);
 assert.equal(initial.property.scope_version,0);
 assert.deepEqual(initial.imports,[]);
 assert.equal((await call(read.token,endpoint,'POST',pdfForm())).status,403);
 const request=randomUUID();
 r=await call(write.token,endpoint,'POST',pdfForm(pdfProperty,request));
 assert.equal(r.status,200,await r.clone().text());
 pdfSaved=await r.json();
 assert.equal(pdfSaved.alreadySaved,false);
 const record=get('SELECT * FROM inspection_pdf_imports WHERE id=?',pdfSaved.id);
 assert.equal(record.actor_user_id,'integration:'+write.id);
 assert.equal(record.sha256,createHash('sha256').update(pdfBytes).digest('hex'));
 assert.deepEqual(pdfObjects.get(record.object_key),pdfBytes);
 for(const req of [request,randomUUID()]){
  r=await call(write.token,endpoint,'POST',pdfForm(pdfProperty,req));
  assert.equal(r.status,200,await r.clone().text());
  assert.deepEqual(await r.json(),{id:pdfSaved.id,alreadySaved:true});
 }
 assert.equal(get('SELECT count(*) n FROM inspection_pdf_imports').n,1);
 assert.equal(pdfObjects.size,1);
 r=await call(read.token,endpoint+'?property_id='+pdfProperty);
 const listed=await r.json();
 assert.equal(listed.imports.length,1);
 assert.equal(listed.imports[0].technical.mode,'attachment_only');
 assert.deepEqual(listed.imports[0].technical.items,[]);
 assert.equal(listed.imports[0].technical.pagesWithText,0);
 r=await call(read.token,endpoint+'?file='+pdfSaved.id);
 assert.equal(r.status,200);
 assert.match(r.headers.get('cache-control'),/no-store/);
 assert.equal(r.headers.get('content-type'),'application/pdf');
 const original=new Uint8Array(await r.arrayBuffer());
 assert.deepEqual(original,pdfBytes);
 assert.equal(createHash('sha256').update(original).digest('hex'),record.sha256);
 assert.equal(get('SELECT count(*) n FROM property_inspections').n,0);
 assert.equal(get('SELECT count(*) n FROM property_furniture').n,0);
});
await test('inspection gateway rejects other modes, unconfirmed and invalid payloads without storing',async()=>{
 actor=null;
 const endpoint='inspection-pdf-imports',count=get('SELECT count(*) n FROM inspection_pdf_imports').n;
 for(const extra of [
  {mode:'extract'},{mode:'sign'},{mode:'create'},{confirmed:'no'},
  {property_revision:''},{scope_version:''},{request_id:'bad'},
  {preview:'{}'},{file:new File(['invalid'],'bad.pdf',{type:'application/pdf'})},
  {file:new File([pdfBytes],'bad.txt',{type:'application/pdf'})},
  {file:new File([new Uint8Array(12*1024*1024+1)],'large.pdf',{type:'application/pdf'})},
 ]){
  const r=await call(write.token,endpoint,'POST',pdfForm(pdfProperty,randomUUID(),extra));
  assert.ok([400,413,415].includes(r.status),await r.text());
 }
 const repeated=pdfForm();repeated.append('mode','attachment_only');
 assert.equal((await call(write.token,endpoint,'POST',repeated)).status,400);
 assert.equal((await call(write.token,endpoint,'POST',{})).status,415);
 for(const extra of [{origin:'https://qa.example'},{cookie:'session=fixture'}]){
  assert.equal((await call(write.token,endpoint,'POST',pdfForm(),extra)).status,403);
  assert.equal((await call(read.token,endpoint+'?property_id='+pdfProperty,'GET',undefined,extra)).status,403);
 }
 assert.equal(get('SELECT count(*) n FROM inspection_pdf_imports').n,count);
 assert.equal(pdfObjects.size,count);
});
await test('inspection gateway owner, archive, revision, scope and region remain guarded',async()=>{
 actor=null;
 const endpoint='inspection-pdf-imports',foreign=pdfSeed('synthetic-other-owner'),other=pdfSeed();
 for(const method of ['GET','POST']){
  const r=await call(method==='GET'?read.token:write.token,endpoint+(method==='GET'?'?property_id='+foreign:''),method,method==='POST'?pdfForm(foreign):undefined);
  assert.equal(r.status,404);
 }
 assert.equal((await call(write.token,endpoint,'POST',pdfForm(other))).status,409);
 run('UPDATE properties SET archived_at=? WHERE id=?','2026-01-01',other);
 assert.equal((await call(write.token,endpoint,'POST',pdfForm(other))).status,409);
 run('UPDATE properties SET archived_at=NULL,revision=1 WHERE id=?',other);
 assert.equal((await call(write.token,endpoint,'POST',pdfForm(other))).status,409);
 run('INSERT INTO occupancy_property_scopes(property_id,version) VALUES(?,1)',other);
 assert.equal((await call(write.token,endpoint,'POST',pdfForm(other,randomUUID(),{property_revision:'1'}))).status,409);
 // PA -> MG invalidates the original document and stale writes even for global service reads.
 run("UPDATE properties SET state_code='MG',revision=revision+1 WHERE id=?",pdfProperty);
 let r=await call(read.token,endpoint+'?property_id='+pdfProperty);
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).imports,[]);
 assert.equal((await call(read.token,endpoint+'?file='+pdfSaved.id)).status,404);
 assert.equal((await call(write.token,endpoint,'POST',pdfForm())).status,409);
});
await test('inspection gateway rejects expired/revoked/foreign service keys and mid-upload revocation',async()=>{
 const endpoint='inspection-pdf-imports';
 for(const change of [
  token=>run("UPDATE integration_keys SET revoked_at='2026-01-01' WHERE id=?",token.id),
  token=>run("UPDATE integration_keys SET expires_at='2000-01-01' WHERE id=?",token.id),
  token=>run("UPDATE integration_keys SET owner_id='synthetic-foreign-owner' WHERE id=?",token.id),
 ]){
  const token=await key('write');change(token);actor=null;
  assert.equal((await call(token.token,endpoint+'?property_id='+pdfProperty)).status,401);
  assert.equal((await call(token.token,endpoint,'POST',pdfForm())).status,401);
 }
 const token=await key('write'),property=pdfSeed();actor=null;
 const doc=await PDFDocument.create();doc.addPage([210,310]);
 const f=pdfForm(property,randomUUID(),{file:new File([await doc.save()],'race.pdf',{type:'application/pdf'})});
 const before=pdfObjects.size;
 onPdfPut=()=>run("UPDATE integration_keys SET revoked_at='2026-01-01' WHERE id=?",token.id);
 assert.notEqual((await call(token.token,endpoint,'POST',f)).status,200);
 assert.equal(get('SELECT count(*) n FROM inspection_pdf_imports WHERE property_id=?',property).n,0);
 assert.equal(pdfObjects.size,before);
});
await test('inspection gateway atomically rejects property changes while original bytes are uploading',async()=>{
 actor=null;
 const worksite=randomUUID();
 run('INSERT INTO cost_centers(id,owner_id,client_id,name,request_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)',worksite,OWNER,company,'Synthetic worksite',randomUUID(),OWNER,'2026-01-01');

 for(const mutation of [
  id=>run('UPDATE properties SET revision=revision+1 WHERE id=?',id),
  id=>run("UPDATE properties SET state_code='MG' WHERE id=?",id),
  id=>run('UPDATE properties SET worksite_id=? WHERE id=?',worksite,id),
  id=>run('INSERT INTO occupancy_property_scopes(property_id,version) VALUES(?,1)',id),
 ]){
  const property=pdfSeed(),doc=await PDFDocument.create();doc.addPage([220,320]);
  const f=pdfForm(property,randomUUID(),{file:new File([await doc.save()],'property-race.pdf',{type:'application/pdf'})});
  const before=pdfObjects.size;onPdfPut=()=>mutation(property);
  assert.equal((await call(write.token,'inspection-pdf-imports','POST',f)).status,409);
  assert.equal(get('SELECT count(*) n FROM inspection_pdf_imports WHERE property_id=?',property).n,0);
  assert.equal(pdfObjects.size,before);
 }
});
await test('catalog forms keep one request key per opening', () => {
 const control=fs.readFileSync(path.join(root,'app/control.tsx'),'utf8');
 const cleaning=fs.readFileSync(path.join(root,'app/cleaning.tsx'),'utf8');
 assert.ok(control.includes("if(modal==='equipment')form.set('request_id',requestId.current)"));
 assert.match(control,/const open=.*requestId\.current=crypto\.randomUUID\(\)/);
 assert.ok(cleaning.includes("else locationRequestId.current=crypto.randomUUID();setNewLocation(!newLocation)"));
 assert.ok(cleaning.includes("if(!isProperty)form.set('request_id',locationRequestId.current)"));
});
for (const [route,action,table] of [['cleaning','location','cleaning_locations'],['control','equipment','equipment']]) {
 await test(action+' creation deduplicates concurrent submissions, preserves distinct forms and rejects altered data', async()=>{
  actor=null;
  const property=pdfSeed(), requestId=randomUUID(), initialFiles=pdfObjects.size;
  const count=()=>get('SELECT count(*) n FROM '+table+' WHERE property_id=?',property).n;
  const form=(request=requestId,name='Catalog entry',photo=true)=>{
   const data=new FormData();
   data.set('action',action);data.set('property_id',property);data.set('name',name);
   if(request!==null)data.set('request_id',request);
   if(action==='equipment'){
    data.set('location','Room');
    const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    if(photo)data.set('identification_photo',new File([bytes],'pixel.png',{type:'image/png'}));
   }
   return data;
  };
  const submit=(payload,credential=write.token)=>call(credential,route,'POST',payload);
  assert.equal((await submit(form(),read.token)).status,403);
  assert.equal((await submit(form('broken'))).status,400);
  const malformed=form();malformed.append('request_id',requestId);
  assert.equal((await submit(malformed)).status,400);
  assert.equal(count(),0);
  // Interrupt the outer request after validation and upload, before its transaction.
  let first;
  beforeBatch=async()=>{first=await submit(form());};
  const repeated=await submit(form());
  assert.equal(first.status,200);
  const saved=await first.json();
  assert.ok(saved.id);
  assert.equal(repeated.status,200);
  assert.deepEqual(await repeated.json(),{id:saved.id,alreadySaved:true});
  assert.deepEqual(await (await submit(form())).json(),{id:saved.id,alreadySaved:true});
  assert.equal((await submit(form(requestId,'Other'))).status,409);
  assert.equal(count(),1);
  if(action==='equipment'){
   assert.equal((await submit(form(requestId,'Catalog entry',false))).status,409);
   assert.equal(get('SELECT count(*) n FROM maintenance_schedule WHERE equipment_id=?',saved.id).n,1);
   const photo=get('SELECT identification_photo_key k FROM equipment WHERE id=?',saved.id);
   assert.ok(pdfObjects.has(photo.k));
   assert.equal(pdfObjects.size,initialFiles+1);
  }
  const other=await key('write');actor=null;
  assert.equal((await submit(form(),other.token)).status,409);
  assert.equal(count(),1);
  assert.equal((await submit(form(randomUUID()))).status,200);
  assert.equal((await submit(form(null))).status,200);
  assert.equal(count(),3);
  beforeBatch=()=>run('UPDATE properties SET revision=revision+1 WHERE id=?',property);
  assert.equal((await submit(form(randomUUID()))).status,409);
  assert.equal(count(),3);
  assert.equal(pdfObjects.size,initialFiles+(action==='equipment'?3:0));
 });
}
await test('OpenAPI, routing and inactive n8n workflow are consistent and secret-free',async()=>{const spec=docs.integrationOpenApi('https://qa.example');for(const e of docs.integrationCatalog){assert.ok(handlers.integrationHandlers[e.path]);for(const method of e.methods){assert.ok(spec.paths['/'+e.path][method.toLowerCase()]);assert.equal(typeof handlers.integrationHandlers[e.path][method==='DELETE'?'POST':method],'function');}assert.ok(gateway.matchIntegrationPath(e.path.replace('{id}',randomUUID())));}assert.ok(!JSON.stringify(spec).includes(write.token));const r=await call(read.token,'openapi');assert.equal(r.status,200);assert.equal((await r.json()).openapi,'3.0.3');const flow=docs.n8nStarter('https://qa.example');assert.equal(flow.active,false);assert.equal(flow.nodes[1].parameters.method,'GET');assert.equal(flow.nodes[1].credentials,undefined);});
console.log(JSON.stringify({passed:report.filter(x=>x[1]).length,total:report.length}));sqlite.close();if(report.some(x=>!x[1]))process.exitCode=1;
})();
