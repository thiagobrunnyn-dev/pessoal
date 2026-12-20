const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const {harness}=require('./request-hooks-harness.cjs');
const mod={exports:{}};new Function('exports',ts.transpileModule(fs.readFileSync('lib/property-proximity.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod.exports);
const {validPoint,distanceMetres,nearbyProperties}=mod.exports;
assert(!validPoint({latitude:null,longitude:null}));assert(!validPoint({latitude:NaN,longitude:0}));assert(!validPoint({latitude:0,longitude:181}));assert(!validPoint({latitude:'0',longitude:0}));assert(validPoint({latitude:0,longitude:0}));
assert.equal(distanceMetres({latitude:0,longitude:0},{latitude:0,longitude:0}),0);
assert(Math.abs(distanceMetres({latitude:0,longitude:0},{latitude:0,longitude:1})-111195)<1);
const properties=[{id:'far',name:'Casa Far',address:'Rua A',state_code:'PA',latitude:0,longitude:.01},{id:'near',name:'Casa Near',address:'Rua B',state_code:'PA',latitude:0,longitude:.001},{id:'none',name:'Sem ponto',address:'Rua C',state_code:'PA',latitude:null,longitude:null}];
assert.deepEqual(nearbyProperties(properties,{latitude:0,longitude:0},2000).map(x=>x.row.id),['near','far']);assert.equal(properties[0].id,'far','no mutation');assert.deepEqual(nearbyProperties(properties.slice(0,1),{latitude:0,longitude:0},2000).map(x=>x.row.id),['far'],'cannot reintroduce unauthorized/excluded rows');
const prior=Object.getOwnPropertyDescriptor(globalThis,'navigator');let calls=[];
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{geolocation:{getCurrentPosition:(ok,fail,opts)=>calls.push({ok,fail,opts})}}});
try{
 const h=harness('app/control.tsx',{initialData:{properties,items:[]},view:'properties',displayName:'QA'},'default');
 assert.equal(calls.length,0,'never request on load');h.replayEffects();assert.equal(calls.length,0);
 h.button('Usar minha localização').props.onClick();h.flush();assert.equal(calls.length,1);assert.deepEqual(calls[0].opts,{enableHighAccuracy:true,timeout:15000,maximumAge:0});
 calls[0].ok({coords:{latitude:0,longitude:0,accuracy:12}});h.flush();assert.deepEqual(h.find(n=>n.type==='article').map(n=>n.key),['near']);assert.match(h.words,/1 imóveis da busca sem ponto/);
 const input=h.find(n=>n.props.id==='property-list-query')[0];input.props.onChange({target:{value:'Far'}});h.flush();assert.equal(h.find(n=>n.type==='article').length,0);
 h.button('Limpar localização').props.onClick();h.flush();assert.equal(h.find(n=>n.props.id==='property-list-query')[0].props.value,'Far');assert.deepEqual(h.find(n=>n.type==='article').map(n=>n.key),['far']);
 h.button('Usar minha localização').props.onClick();h.flush();h.button('Limpar localização').props.onClick();calls[1].ok({coords:{latitude:0,longitude:0,accuracy:12}});h.flush();assert.equal(h.button('Limpar localização'),undefined,'late callback cannot restore cleared location');
 h.button('Usar minha localização').props.onClick();calls[2].fail({code:1});h.flush();assert.match(h.words,/Permissão negada/);assert.equal(h.requests.length,0,'no network calls');
 h.button('Usar minha localização').props.onClick();h.unmount();calls[3].ok({coords:{latitude:0,longitude:0,accuracy:12}});
}finally{if(prior)Object.defineProperty(globalThis,'navigator',prior);else delete globalThis.navigator;}
const data=fs.readFileSync('lib/control-data.ts','utf8'),scope=fs.readFileSync('lib/regional-access.ts','utf8');
assert.match(data,/g\.latitude,g\.longitude/);assert.match(data,/LEFT JOIN property_geolocations g ON g.property_id=p.id AND g.owner_id=p.owner_id/);assert.match(data,/WHERE p.owner_id=\? AND p.archived_at IS NULL/);
assert.match(scope,/add\('property_geolocations',"t.property_id IN\(SELECT id FROM properties\) AND "\+snap\('property_point','t.property_id'\)\)/);
assert.match(fs.readFileSync('lib/maintenance.ts','utf8'),/prepare\(scopedSelect\(sql\)\)/);
assert.doesNotMatch(fs.readFileSync('app/control.tsx','utf8'),/watchPosition|localStorage|sessionStorage/);
console.log('PASS optional local proximity: distance/range/validation, authorized input only, unchanged filters, permission denied, late callback, no mount capture/network/persistence; scoped owner/property-point SQL retained');
