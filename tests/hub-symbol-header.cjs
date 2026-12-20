const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript'),React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
function load(file,stubs={}){
 const mod={exports:{}};
 const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',out)(x=>stubs[x]??require(x),mod,mod.exports);
 return mod.exports.default;
}
const es=defaultExport=>({__esModule:true,default:defaultExport});
const SignOut=load('app/components/password-sign-out.tsx');
const Help=load('app/components/help-video.tsx',{'next/navigation':{usePathname:()=>'/imoveis'},'../../lib/help-videos':{}});
const Theme=load('app/components/theme-toggle.tsx',{'../../lib/hub-theme':{}});
const Hub=load('app/components/hub-header.tsx',{'./admin-menu':es(()=>null),'./hub-navigation':es(()=>null),'./password-sign-out':es(SignOut),'./help-video':es(Help),'./theme-toggle':es(Theme)});
const props={displayName:'Operador',accessTitle:'Gestão',regional:false,canManageAccess:true,passwordSession:true};
const html=renderToStaticMarkup(React.createElement(Hub,props));
assert.doesNotMatch(html,/>Mobiliza Facilities<|>MOBILIZA GESTÃO</);
assert.match(html,/aria-label="Mobíliza, visão geral"[^>]*><img/);
assert.match(html,/aria-label="Ver como funciona"/);
assert.match(html,/aria-label="Alternar entre o visual claro e o escuro"/);
assert.match(html,/class="hub-header-signout-icon"[^>]*aria-label="Sair"[^>]*><svg/);
assert.doesNotMatch(renderToStaticMarkup(React.createElement(Hub,{...props,passwordSession:false})),/hub-header-signout-icon/);
assert.match(renderToStaticMarkup(React.createElement(SignOut)),/>Sair<\/button>/);
const css=fs.readFileSync('app/theme.css','utf8');
assert.match(css,/\.hub-header-options :is\(\.help-video-label,\.theme-toggle-label\)\{display:none\}/);
assert.match(css,/\.hub-header-options :is\(\.theme-toggle,\.help-video-button,\.hub-header-signout-icon\)\{[^}]*width:44px/);
assert.match(fs.readFileSync('app/hub.tsx','utf8'),/>Tarefas de hoje</);
console.log('PASS: accessible symbol-only internal header, preserved mobile logout and dashboard task label');
