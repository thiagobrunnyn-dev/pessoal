const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite'),{PDFDocument}=require('pdf-lib');
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
for(const {tag} of require('../drizzle/meta/_journal.json').entries)sql.exec(fs.readFileSync(path.join(__dirname,'../drizzle',tag+'.sql'),'utf8'));
class Stmt{
 constructor(q,a=[]){this.q=q;this.a=a;}
 bind(...a){return new Stmt(this.q,a);}
 async first(){return sql.prepare(this.q).get(...this.a)||null;}
 async all(){return {results:sql.prepare(this.q).all(...this.a)};}
 async run(){const meta=sql.prepare(this.q).run(...this.a);if(uncertain&&this.q.startsWith('UPDATE property_return_notices')){uncertain=false;throw Error('Uncertain result');}return {meta};}
}
const db={prepare:q=>new Stmt(q)},objects=new Map();
let onUpload,uncertain=false,active=true;
const bucket={put:async(k,b)=>{objects.set(k,new Uint8Array(b));onUpload?.();onUpload=null;},delete:async k=>objects.delete(k),get:async k=>{const b=objects.get(k);return b?{size:b.length,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}:null;}};
const mods=new Map(),owner=crypto.randomUUID(),actor={userId:'test-manager'},op={ownerId:owner,actor,role:'owner',revision:0};
let access=op;
const auth={getOperator:async()=>access,recheckOperator:async()=>{if(!active)throw Error('revoked');},operatorGuard:()=>({sql:'1',args:[]})};
function load(file){
 if(mods.has(file))return mods.get(file);
 const out={};mods.set(file,out);
 const src=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','exports',src)(id=>{
   if(id==='cloudflare:workers')return {env:{DB:db,BUCKET:bucket}};
   if(id==='./app-access')return auth;
   if(id.startsWith('.'))return load(path.posix.join(path.posix.dirname(file),id+'.ts'));
   return require(id);
 },out);
 return out;
}
const {GET:list,POST:save}=load('app/api/property-return-notices/route.ts'),{GET:receipt}=load('app/api/property-return-notices/[id]/receipt/route.ts');
const {GET:original}=load('app/api/property-return-notices/[id]/original/route.ts');
const {runWithRegionalAccess}=load('lib/regional-access.ts');
const base='https://panel.example/api/property-return-notices',pa=crypto.randomUUID(),ma=crypto.randomUUID(),other=crypto.randomUUID(),fixture=crypto.randomUUID();
const qaSite=require('./fixtures/worksite.cjs').site(sql,owner);
const insert={run:(id,source,name,address,state,date)=>sql.prepare('INSERT INTO properties(id,owner_id,name,address,state_code,worksite_id,created_at) VALUES(?,?,?,?,?,?,?)').run(id,source,name,address,state,source===owner&&state==='PA'?qaSite.id:null,date)};
for(const [p,o,s] of [[pa,owner,'PA'],[ma,owner,'MA'],[other,'other-owner','PA']])insert.run(p,o,'Test only','Rua Teste',s,'2026-01-01');
const request=p=>new Request(base+'?property_id='+p);
const plan=(p=pa,id=fixture,over={},origin='https://panel.example')=>new Request(base,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({id,property_id:p,responsible:'Encarregado',planned_on:'2000-01-05',revision:0,scope_version:0,...over})});
const post=(file,p=pa,id=fixture,receiving=crypto.randomUUID(),fields={})=>{
 const f=new FormData();
 for(const [k,v] of Object.entries({id,property_id:p,revision:'0',scope_version:'0',request_id:receiving,received_by:'Pessoa de teste',received_on:'2000-01-05',received_time:'08:00',...fields}))f.set(k,v);
 if(file)f.set('receipt',file);return new Request(base,{method:'POST',headers:{Origin:'https://panel.example'},body:f});
};
const download=(p=pa,id=fixture)=>receipt(new Request(base+'/'+id+'/receipt?property_id='+p),{params:Promise.resolve({id})});
(async()=>{
 const pdf=await PDFDocument.create();pdf.addPage();const bytes=await pdf.save();
 const file=new File([bytes],'teste.pdf',{type:'application/pdf'});
 access=null;assert.equal((await list(request(pa))).status,401);assert.equal((await save(plan())).status,401);assert.equal((await download()).status,401);
 access={...op,integrationId:'synthetic-service'};assert.equal((await list(request(pa))).status,401);access=op;
 assert.equal((await save(plan(pa,fixture,{},'https://other.example'))).status,403);
 assert.equal((await save(plan(other))).status,404);
 assert.equal((await save(plan(pa,fixture,{planned_on:'2026-02-30'}))).status,400);
 assert.equal((await save(plan(pa,fixture,{extra:true}))).status,400);
 assert.equal((await save(plan(pa,fixture,{revision:25}))).status,409);
 assert.equal((await (await list(request(pa))).json()).notices.length,0);
 assert.equal((await save(plan())).status,200);assert.equal((await save(plan())).status,200);
 assert.equal((await save(plan(pa,crypto.randomUUID()))).status,409);
 const alert=(await (await list(request(pa))).json()).notices[0];
 assert.equal(alert.status,'Entrega não confirmada');assert.equal(alert.receiptUrl,null);
 assert.equal((await download()).status,404);
 assert.equal((await save(post(null))).status,400);
 assert.equal((await save(post(file,ma))).status,404);
 assert.equal((await save(post(file,pa,fixture,crypto.randomUUID(),{received_on:'9999-01-01'}))).status,400);
 assert.equal((await save(post(file,pa,fixture,crypto.randomUUID(),{receipt_type:'text/html'}))).status,400);
 const fake=new File(['not a PDF'],'fake.pdf',{type:'application/pdf'});
 assert.equal((await save(post(fake))).status,400);assert.equal(objects.size,0);
 onUpload=()=>{active=false;};assert.equal((await save(post(file))).status,503);active=true;assert.equal(objects.size,0);
 const duplicate=crypto.randomUUID();uncertain=true;
 assert.equal((await save(post(file,pa,fixture,duplicate))).status,503);
 assert.equal(objects.size,1);
 assert.equal((await save(post(file,pa,fixture,duplicate))).status,200);
 assert.equal((await save(post(file,pa,fixture,duplicate,{received_time:'08:01'}))).status,409);
 const rows=(await (await list(request(pa))).json()).notices;
 assert.equal(rows[0].status,'Chaves entregues');assert.equal(rows[0].received_by,'Pessoa de teste');
 assert.equal((await (await list(request(ma))).json()).notices.length,0);
 assert.equal((await download(ma)).status,404);
 const res=await download();assert.equal(res.status,200);assert.equal(res.headers.get('Content-Disposition'),'attachment; filename="recibo-entrega-chaves.pdf"');assert.match(res.headers.get('Cache-Control'),/no-store/);
 assert.deepEqual(new Uint8Array(await res.arrayBuffer()),bytes);
 const existing=[...objects.keys()][0];const snapshot=objects.get(existing);const bad=new Uint8Array(snapshot);bad[0]^=1;objects.set(existing,bad);assert.equal((await download()).status,404);objects.set(existing,snapshot);
 const m=crypto.randomUUID();
 const attach=(value=file,p=ma,id=m,over={})=>{
  const f=new FormData(),fields={id,property_id:p,revision:'0',scope_version:'0',planned_on:'2000-01-05',responsible:'Encarregado',...over};
  Object.entries(fields).forEach(([k,v])=>f.set(k,v));if(value)f.set('notice',value);
  return new Request(base,{method:'POST',headers:{Origin:'https://panel.example'},body:f});
 };
 const getOriginal=(p=ma,id=m)=>original(new Request(base+'/'+id+'/original?property_id='+p),{params:Promise.resolve({id})});
 const beforeOriginal=objects.size;
 assert.equal((await save(attach(null))).status,400);
 assert.equal((await save(attach(fake))).status,400);
 assert.equal((await save(attach(file,ma,m,{received_by:'Não registrar'}))).status,400);
 assert.equal((await save(attach(file,ma,m,{revision:'2'}))).status,409);
 onUpload=()=>{active=false;};assert.equal((await save(attach())).status,503);active=true;
 assert.equal(objects.size,beforeOriginal);
 assert.equal((await save(attach())).status,200);
 assert.equal((await save(attach())).status,200);
 assert.equal((await save(attach(file,ma,crypto.randomUUID()))).status,409);
 assert.equal((await save(attach(file,ma,m,{responsible:'Outro'}))).status,409);
 assert.equal(objects.size,beforeOriginal+1);
 const planned=(await (await list(request(ma))).json()).notices[0];
 assert.equal(planned.recorded_at,null);assert.equal(planned.receiptUrl,null);
 assert.equal(planned.noticeUrl, '/api/property-return-notices/'+m+'/original?property_id='+ma);
 assert.equal((await getOriginal(pa)).status,404);
 const originalResponse=await getOriginal();
 assert.equal(originalResponse.status,200);assert.match(originalResponse.headers.get('Cache-Control'),/no-store/);
 assert.equal(originalResponse.headers.get('Content-Disposition'),'attachment; filename="aviso-de-devolucao.pdf"');
 assert.deepEqual(new Uint8Array(await originalResponse.arrayBuffer()),bytes);
 assert.equal((await download(ma,m)).status,404);
 const originalKey=[...objects.keys()].find(k=>k.startsWith('property-return-originals/'));
 const originalSnapshot=objects.get(originalKey);const corrupt=new Uint8Array(originalSnapshot);corrupt[0]^=1;
 objects.set(originalKey,corrupt);assert.equal((await getOriginal()).status,404);objects.set(originalKey,originalSnapshot);

 sql.exec("INSERT INTO app_members(user_id,email,display_name,role,status,revision,requested_at) VALUES('supabase:notice-test','manutencao@example.invalid','Test','maintenance_lead','active',0,'2026-01-01')");
 const r=new Request(base,{headers:{'oai-authenticated-user-id':'supabase:notice-test','oai-authenticated-user-email':'manutencao@example.invalid'}});
 await require('./fixtures/worksite.cjs').scoped(sql,qaSite.id,runWithRegionalAccess,r,db,async()=>{assert.equal((await list(request(pa))).status,200);assert.equal((await list(request(ma))).status,404);assert.equal((await save(plan(ma,m))).status,404);assert.equal((await getOriginal()).status,404);});
 sql.prepare("UPDATE properties SET archived_at='2026-01-01' WHERE id=?").run(ma);
 assert.equal((await save(post(file,ma,m))).status,409);
 sql.prepare('INSERT INTO occupancy_property_scopes (property_id,version) VALUES(?,1)').run(pa);
 assert.equal((await download()).status,404);assert.equal((await (await list(request(pa))).json()).notices.length,0);
 sql.prepare('INSERT INTO occupancy_property_scopes (property_id,version) VALUES(?,1)').run(ma);
 assert.equal((await getOriginal()).status,404);
 assert.equal(sql.prepare('SELECT count(*) n FROM property_inspections').get().n,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM housing_handovers').get().n,0);
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
 // A release running against pre-0055 storage must not accept or stage a new original.
 for(const col of ['notice_key','notice_type','notice_size','notice_hash'])sql.exec('ALTER TABLE property_return_notices DROP COLUMN '+col);
 sql.prepare('UPDATE properties SET archived_at=NULL WHERE id=?').run(ma);
 const objectCount=objects.size;
 assert.equal((await save(attach(file,ma,crypto.randomUUID(),{scope_version:'1'}))).status,503);
 assert.equal(objects.size,objectCount);
 console.log('PASS Avisos: authenticated, isolated, scheduled, observed, private and independent from handovers and inspections');
})().catch(e=>{console.error(e);process.exit(1);});
