const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const {DatabaseSync}=require('node:sqlite');
const page=fs.readFileSync('app/imoveis/[id]/page.tsx','utf8'),ui=fs.readFileSync('app/gestao-a-vista/mural.tsx','utf8');
assert.match(page,/<a href="#documental-imovel"><FileText[^>]*\/>Documentos<\/a>/);
assert.match(page,/<Mural key=\{id\} propertyId=\{id\} propertyArchived=\{!!property.archived_at\}\/>/);
assert.match(ui,/section id="documental-imovel"/);
assert.match(ui,/f\.set\('property_id',fixedPropertyId\|\|property\)/);
assert.match(ui,/entry\.action==='create'&&!fixedPropertyId/);
assert.match(ui,/propertyId\)q\.set\('property_only','1'\)/);
const db=new DatabaseSync(':memory:');
db.exec(`
 CREATE TABLE properties(id,owner_id,state_code,worksite_id,revision,archived_at,name,control_number);
 CREATE TABLE occupancy_property_scopes(property_id,version);
 CREATE TABLE mural_documents(id,owner_id,property_id,title,category,file_version,revision,archived_at,updated_at,current_version_id,state_code,worksite_id,scope_version);
 CREATE TABLE mural_document_versions(id,document_id,owner_id,size,page_count,original_name);
`);
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
for(const [id,owner,num] of [[a,'test',16],[b,'test',18],[c,'other',22]]) db.prepare('INSERT INTO properties VALUES(?,?,\'PA\',NULL,1,NULL,?,?)').run(id,owner,'Imóvel '+num,num);
for(const [id,p,owner,archived] of [['avcb',a,'test',null],['old',a,'test','2026-01-01'],['otherproperty',b,'test',null],['model',null,'test',null],['otherowner',c,'other',null]]) db.prepare('INSERT INTO mural_documents VALUES(?,?,?,?,?,1,1,?,\'2026-01-01\',NULL,\'PA\',NULL,0)').run(id,owner,p,id,'AVCB',archived);
const sql=(s,...a)=>db.prepare(s).all(...a);
class RequestError extends Error {constructor(message,status=400){super(message);this.status=status;}}
let deny=false;
const mocks={'./maintenance':{all:async(...a)=>sql(...a),first:async(...a)=>sql(...a)[0]},'./app-access':{recheckOperator:async()=>{if(deny)throw new RequestError('Sem acesso',403)},operatorGuard:()=>({sql:'1',args:[]})},'./regional-access':{isRegionalRequest:()=>false},'./http-security':{RequestError},'./mural-pdf':{}};
function load(path){const mod={exports:{}};const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',js)(x=>mocks[x],mod,mod.exports);return mod.exports;}
const {muralList}=load('lib/mural-documents.ts'),{PROPERTY_DOCUMENT_CATEGORIES}=load('lib/property-documental.ts');
(async()=>{
 for(const type of ['AVCB','Alvará sanitário','Dispensa de alvará sanitário','Alvará de funcionamento','SPDA','Outros'])assert(PROPERTY_DOCUMENT_CATEGORIES.includes(type));
 const op={ownerId:'test'}, q=(s)=>new URLSearchParams(s);
 const main=await muralList(op,q('property_only=1&property_id='+a));
 assert.deepEqual(main.documents.map(d=>d.id),['avcb']);
 assert.deepEqual(main.properties.map(p=>p.id),[a]);assert.equal(main.can_use_general,false);
 const archived=await muralList(op,q('view=archived&property_only=1&property_id='+a));
 assert.deepEqual(archived.documents.map(d=>d.id),['old']);
 const general=await muralList(op,q(''));
 assert.deepEqual(general.documents.map(d=>d.id).sort(),['avcb','model','otherproperty']);
 assert.equal(general.can_use_general,true);
 await assert.rejects(muralList(op,q('property_only=1&property_id='+c)),e=>e.status===404);
 await assert.rejects(muralList(op,q('property_only=1&property_id=general')),e=>e.status===400);
 deny=true;await assert.rejects(muralList(op,q('property_only=1&property_id='+a)),e=>e.status===403);
 console.log('PASS: Documental tab, fixed upload destination, document categories, property and owner isolation, historical scope, original Mural list');
})().catch(e=>{console.error(e);process.exitCode=1;});
