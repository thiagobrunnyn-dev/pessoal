const assert = require('node:assert/strict');
const fs = require('node:fs');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const ts = require('typescript');
const src = fs.readFileSync('app/components/property-return-notices.tsx','utf8');
const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const fixture = {id:'test-notice',planned_on:'2026-12-22',responsible:'Responsável Teste',status:'Devolução prevista',recorded_at:null,noticeUrl:'/test-notice-file'};
function render(notices, opts={}){
  let state=0;
  const view={property:{name:'Imóvel teste',address:'Endereço fictício',archived:!!opts.archived,revision:1,scopeVersion:1},today:'2026-12-18',notices,more:false};
  const m={exports:{}};
  const mock={...React,useState(initial){const i=state++;return [i===0?!!opts.expanded:i===1?view:initial,()=>{}];}};
  const icons={ChevronRight:()=>null,NotebookText:()=>null};
  new Function('require','module','exports',js)(key=>key==='react'?mock:key==='lucide-react'?icons:require(key),m,m.exports);
  return renderToStaticMarkup(React.createElement(m.exports.default,{propertyId:'fictitious-property'}));
}
const empty=render([]);
assert.match(empty,/aria-expanded="false"[^>]*>Avisos e devoluções/);
assert.match(empty,/<section[^>]+id="avisos-imovel-detalhes"[^>]+hidden=""/);
assert.doesNotMatch(empty.split('<section')[0],/property-overview-notice-alert|Nenhuma devolução/);
const open=render([fixture]);
assert.match(open.split('<section')[0],/property-overview-notice-alert.*22\/12\/2026.*Responsável Teste/);
assert.match(open,/<section[^>]+hidden=""/);
assert.doesNotMatch(render([fixture],{expanded:true}),/<section[^>]+hidden=""/);
for(const html of [render([{...fixture,noticeUrl:null}]),render([{...fixture,recorded_at:'2026-12-17'}]),render([fixture],{archived:true}),render([])]){
 assert.doesNotMatch(html,/property-overview-notice-alert/);
}
assert.match(render([],{expanded:true}),/Anexar aviso de devolução/);
console.log('PASS: aviso formal aberto no topo; vazio, previsão manual e encerrado sem faixa; conteúdo preservado');
