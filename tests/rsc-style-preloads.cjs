const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const source = fs.readFileSync('build/rsc-style-preloads.ts','utf8');
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function run({omitJS=false,omitCSS=false,omitServerCSS=false,emitStyleJS=false}={}) {
 const script='_next/static/chunks/feature-A1.js';
 const style='_next/static/chunks/feature.dark-B2.js';
 const sheet='_next/static/css/feature.C3.css';
 const serverSheet='_next/static/css/other.D4.css';
 const manifest={clientReferenceDeps:{a:{js:['/'+script,'/'+style],css:['/'+sheet]}},
  serverResources:{b:{js:[],css:['/'+serverSheet]}}};
 const mod={};
 new Function('exports','require',js)(mod,()=>({getPluginApi:()=>({manager:{buildAssetsManifest:manifest}})}));
 const plugin=mod.rscStylePreloads();
 const bundle={
  [script]:{type:'chunk',fileName:script,moduleIds:['app/panel.tsx','app/panel.css']},
  [style]:{type:'chunk',fileName:style,moduleIds:['app/panel.dark.css','app/panel.css']},
  [sheet]:{type:'asset',fileName:sheet},
  [serverSheet]:{type:'asset',fileName:serverSheet},
 };
 plugin.generateBundle.handler({},bundle);
 if(!emitStyleJS)delete bundle[style];
 if(omitJS)delete bundle[script];
 if(omitCSS)delete bundle[sheet];
 if(omitServerCSS)delete bundle[serverSheet];
 plugin.writeBundle.handler.call({environment:{config:{}},info(){}},{},bundle);
 return manifest.clientReferenceDeps.a;
}
test('só remove referências a JS puramente de estilos descartado pelo Vite',()=>{
 assert.deepEqual(run(),{js:['/_next/static/chunks/feature-A1.js'],css:['/_next/static/css/feature.C3.css']});
 assert.equal(run({emitStyleJS:true}).js.length,2);
});
test('a falta de um módulo de lógica ou da folha real interrompe o build',()=>{
 assert.throws(()=>run({omitJS:true}),/JS ausente/);
 assert.throws(()=>run({omitCSS:true}),/CSS ausente/);
 assert.throws(()=>run({omitServerCSS:true}),/CSS ausente/);
});
