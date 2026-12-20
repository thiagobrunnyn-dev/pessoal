const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const postcss = require('postcss');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const read = file => fs.readFileSync(file, 'utf8');

for (const file of ['app/dialog-console.css','app/housing-details.css','app/service-details.css','app/arquivados/operational-test-trash.css','app/system-console.css','app/housing-console.css','app/operations-console.css',
  'app/components/requests-console.css','app/standalone-console.css','public/lavanderia-visual-v160.css']) {
  const css = postcss.parse(read(file), {from:file});
  css.walkRules(rule => {
    let scope = rule.parent;
    while (scope && !(scope.type === 'atrule' && scope.name === 'media' && /^screen\b/.test(scope.params))) scope = scope.parent;
    assert.ok(scope, file + ' must leave print untouched: ' + rule.selector);
  });
}
const shell = read('app/components/app-shell.tsx');
for (const style of ['executive-console','system-console','housing-console','operations-console']) assert.ok(shell.includes(style+'.css'));
for (const view of ['guest-requests','request-intake-inbox','hub-requests']) assert.match(read('app/components/'+view+'.tsx'),/requests-console\.css/);
assert.match(read('app/globals.css'), /standalone-console\.css/);
const laundry = read('app/lavanderia/uniformes-frame.tsx');
assert.match(laundry, /lavanderia-visual-v160\.css/);
assert.match(laundry, /themeObserver\.current\?\.disconnect\(\)/);
assert.match(laundry, /attributeFilter: \['data-theme'\]/);

function component(name, stubs = {}) {
  const mod = {exports:{}};
  const js = ts.transpileModule(read('app/components/'+name+'.tsx'), {
    compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true}
  }).outputText;
  new Function('require','module','exports',js)(id => stubs[id] ?? require(id), mod, mod.exports);
  return mod.exports;
}
let path = '/solicitacoes';
const admin = component('admin-menu');
const navigation = component('hub-navigation', {
  'next/navigation': {usePathname: () => path},
  './admin-menu': admin, './password-sign-out': () => 'Sair'
});
const header = component('hub-header', {
  './admin-menu': admin, './hub-navigation':navigation, './password-sign-out': () => 'Sair',
  './help-video': () => 'Ajuda', './theme-toggle': () => 'Tema'
}).default;
function render(manager) {
  return renderToStaticMarkup(React.createElement(header, {
    displayName:'', accessTitle:'', canManageAccess:manager, regional:!manager, passwordSession:manager,
  }));
}
const requests = render(true);
assert.match(requests, /href="\/solicitacoes"[^>]*aria-current="page"/);
assert.match(requests, /Atalhos do painel[\s\S]+AjudaTema[\s\S]+Menu do painel/);
assert.doesNotMatch(requests, /<aside/);
assert.doesNotMatch(render(false), /href="\/(equipe|configuracoes|imoveis\/importar)"|Sair/);
for (path of ['/configuracoes','/configuracoes/saude','/equipe']) {
  assert.ok(render(true).includes('href="'+path+'" aria-current="page"'));
}
console.log('PASS: shared navigation, focus order, permission-aware links, screen-only styles and laundry theme.');
