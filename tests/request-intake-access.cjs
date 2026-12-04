const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
let operator=null,revoked=false,sideEffects=0;
class RequestError extends Error{constructor(message,status=400){super(message);this.status=status;}}
function moduleFrom(file,mocks){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id=>{for(const [suffix,value]of Object.entries(mocks))if(id.endsWith(suffix))return value;throw Error(id);},m,m.exports);return m.exports;}
const access=moduleFrom('lib/request-intake-access.ts',{'/app-access':{getOperator:async()=>operator,recheckOperator:async()=>{if(revoked)throw new RequestError('Revogado',401);}},'/http-security':{RequestError}});
const mocks={'/request-intake-access':access,'/request-intake-public':{GUEST_HEADERS:{},publicFormData:()=>{sideEffects++;return{};},submitIntake:async()=>{sideEffects++;return{};},startIntakeSession:async()=>{sideEffects++;return{data:{},cookie:'test'};}},'/guest-channel-public':{guestLimit:async()=>{}},'/request-intake-model':{intakeKind:x=>x},'/http-security':{RequestError,requireSameOrigin:()=>{},boundedJson:async()=>({}),boundedForm:async()=>({})}};
const route=moduleFrom('app/api/request-forms/[kind]/route.ts',mocks),session=moduleFrom('app/api/request-forms/[kind]/session/route.ts',mocks);
(async()=>{let passed=0;for(const kind of ['maintenance','purchase'])for(const handler of [route.GET,route.POST,session.POST]){
 for(const denied of [null,{integrationId:'integration'},{role:'operator',revoked:true}]){operator=denied;revoked=!!denied?.revoked;sideEffects=0;const r=await handler(new Request('https://example.test'),{params:Promise.resolve({kind})});assert.equal(r.status,401);assert.equal(sideEffects,0);passed++;}
 for(const role of ['owner','operator']){operator={role};revoked=false;sideEffects=0;const r=await handler(new Request('https://example.test'),{params:Promise.resolve({kind})});assert.equal(r.status,200);assert.equal(sideEffects,1);passed++;}
}
for(const path of ['compra','manutencao'])assert.match(fs.readFileSync(`app/formularios/${path}/page.tsx`,'utf8'),new RegExp(`await requireOperator\\('/formularios/${path}'\\)`));
console.log(JSON.stringify({passed,pagesProtected:2}));})().catch(e=>{console.error(e);process.exitCode=1;});
