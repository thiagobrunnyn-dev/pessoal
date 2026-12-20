const assert = require('node:assert/strict');
const fs = require('node:fs');
const postcss = require('postcss');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const ts = require('typescript');
const page = fs.readFileSync('app/imoveis/[id]/page.tsx', 'utf8');
const css = postcss.parse(fs.readFileSync('app/imoveis/[id]/property-overview.css', 'utf8'));
css.walkRules(rule => rule.selectors.forEach(sel => assert(sel.startsWith('.property-sheet '), 'Scope styles to the property sheet')));
assert.match(css.toString(), /@media \(max-width: 880px\)[\s\S]*repeat\(2, minmax\(0, 1fr\)\)/);
const js = ts.transpileModule(page, {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022}}).outputText;
const moduleMock = {exports: {}};
const widgets = [];
const stub = (name, target) => (props) => {
  widgets.push([name, props.propertyId]);
  return React.createElement('div', {id:target}, name);
};
const icons = Object.fromEntries(['ArrowLeft','ChevronRight','ClipboardCheck','FileText','House','NotebookText','QrCode'].map(name => [name, props => React.createElement('svg', {'aria-hidden':props['aria-hidden']})]));
let denied = false;
const mocks = {
 'lucide-react': icons,
 'next/navigation': {notFound() { throw Error('Not found'); }},
 '../../../lib/app-access': {requireOperator: async () => ({ownerId:'test_owner', actor:{displayName:'Teste'}}), recheckOperator: async () => {}, operatorGuard: () => ({sql:'1=1',args:[]})},
 '../../../lib/maintenance': {first: async sql => sql.startsWith('SELECT id') ? {id:'test_property',control_number:99} : !denied},
 '../../../lib/property-number': {propertyNumber: n => n},
 '../../components/service-location': {PropertyLocation:stub('Location')},
 '../../components/property-furniture': {default:stub('Furniture')},
 '../../components/guest-channel-setting': {default:stub('GuestChannel','canal-solicitacoes')},
 '../../components/property-service-summary': {default:stub('Services')},
 '../../occupancy': {PropertyOccupancy:stub('Occupancy')},
 '../../components/property-pdf-imports': {default:stub('PDFs')},
 '../../components/property-inspections': {default:stub('Inspections')},
 '../../components/property-return-notices': {default:stub('Returns','avisos-imovel')},
 '../../gestao-a-vista/mural': {default:stub('Mural','documental-imovel')},
};
new Function('require','module','exports',js)(name => name.endsWith('.css') ? {} : mocks[name] ?? require(name), moduleMock, moduleMock.exports);
(async () => {
 const params=Promise.resolve({id:'test_property'});
 const html=renderToStaticMarkup(await moduleMock.exports.default({params}));
 const nav=html.match(/<nav\b[^>]*>([\s\S]+?)<\/nav>/)[1];
 assert.deepEqual([...nav.matchAll(/href="#([^"]+)"/g)].map(x=>x[1]), ['dados-imovel','mobilia','canal-solicitacoes','documental-imovel']);
 for (const id of ['dados-imovel','hospedagem','mobilia','canal-solicitacoes','vistorias-imovel','documental-imovel','avisos-imovel']) assert.equal(html.split('id="'+id+'"').length,2);
 assert(html.indexOf('id="avisos-imovel"') > html.indexOf('</nav>'));
 assert(html.indexOf('id="avisos-imovel"') < html.indexOf('id="dados-imovel"'));
 assert.doesNotMatch(html, /href="#avisos-imovel"/);
 assert.equal(widgets.length,9);
 assert(widgets.every(x => x[1]==='test_property'));
 denied=true;
 await assert.rejects(moduleMock.exports.default({params}), /Not found/);
 console.log('PASS: four shortcuts, stable notices and prior deep links, same widgets and access guard');
})().catch(error=>{console.error(error); process.exit(1);});
