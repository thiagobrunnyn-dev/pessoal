const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
function load(path,mocks={}){const exports={};const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;vm.runInNewContext(code,{exports,require:name=>{if(!(name in mocks))throw Error('Unexpected import: '+name);return mocks[name];},TextEncoder,ReadableStream,Response,Date,Uint8Array,Map,Set,Number,JSON,Object,String,Error});return exports;}
(async()=>{
 const lib=load('lib/migration-export.ts');
 const calls=[];const tables={properties:[{id:'p1',owner_id:'owner',name:'Imóvel'}],person_photo_assets:[{id:'a1',owner_id:'owner',object_key:'owner/photo',content_type:'image/jpeg',size:3,sha256:'abc'}],visit_grants:[{id:'v1',owner_id:'owner',code_hash:'secret',code_salt:'secret'}],app_members:[{user_id:'owner'}],integration_keys:[{owner_id:'owner',secret:'secret'}],visit_sessions:[{token_hash:'secret'}]};
 const database={prepare(query){const call={query,args:[]};calls.push(call);return{bind(...args){call.args=args;return this;},async all(){if(query.includes('sqlite_master'))return{results:Object.keys(tables).map(name=>({name}))};const name=query.match(/"([a-z_]+)"/)[1];if(query.startsWith('PRAGMA'))return{results:Object.keys(tables[name][0]).map(name=>({name}))};assert.deepEqual(call.args,['owner']);return{results:structuredClone(tables[name])};}};}};
 const data=await lib.migrationSnapshot(database,'owner');
 assert.equal(data.tables.properties.length,1);assert.equal(data.tables.visit_grants[0].code_hash,null);assert.equal(data.tables.visit_grants[0].code_salt,null);
 for(const table of ['app_members','integration_keys','visit_sessions'])assert.ok(data.skipped.includes(table));
 assert.equal(data.assets.length,1);assert.equal(data.assets[0].path,'files/000001');
 const payload=new Uint8Array([1,2,3]);const storage={async get(key){assert.equal(key,'owner/photo');return{size:3,etag:'etag',body:new ReadableStream({start(c){c.enqueue(payload);c.close();}})};}};
 const bytes=Buffer.from(await new Response(lib.migrationArchive(data,storage)).arrayBuffer());
 fs.mkdirSync('work',{recursive:true});fs.writeFileSync('work/export-fixture.tar',bytes);
 assert.equal(bytes.length%512,0);assert.ok(bytes.subarray(-1024).every(x=>x===0));
 assert.throws(()=>lib.tarHeader('../escape',1));assert.throws(()=>lib.tarHeader('files/000001',-1));
 let user=null;const route=load('app/api/migration-export/route.ts',{'../../../lib/owner-access':{getOwnerUser:async()=>user},'../../../lib/maintenance':{db:()=>database,bucket:()=>storage},'../../../lib/migration-export':{...lib,EXPORT_EXPIRES_AT:Date.now()+60000}});
 const request=new Request('https://example.test/api/migration-export');assert.equal((await route.GET(request)).status,403);
 user={userId:'owner'};assert.equal((await route.GET(new Request(request,{headers:{'Sec-Fetch-Site':'cross-site'}}))).status,403);
 const response=await route.GET(request);assert.equal(response.status,200);assert.match(response.headers.get('Cache-Control'),/no-store/);assert.match(response.headers.get('Content-Disposition'),/attachment/);await response.arrayBuffer();
 const expired=load('app/api/migration-export/route.ts',{'../../../lib/owner-access':{getOwnerUser:async()=>user},'../../../lib/maintenance':{},'../../../lib/migration-export':{...lib,EXPORT_EXPIRES_AT:0}});assert.equal((await expired.GET(request)).status,410);
 console.log('OK: owner scope, sensitive exclusions, private download, cross-site denial, expiry and TAR stream.');
})().catch(error=>{console.error(error);process.exitCode=1;});
