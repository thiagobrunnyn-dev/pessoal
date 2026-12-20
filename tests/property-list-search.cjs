const assert=require('node:assert/strict'),fs=require('node:fs');
const {harness}=require('./request-hooks-harness.cjs');
const properties=Array.from({length:220},(_,i)=>({id:'p'+i,name:'Casa '+i,address:'Rua comum '+i,state_code:'PA',control_number:i+1}));
properties.push({id:'renata',name:'República Renáta',address:'Rua Nadir Mendonça, 82, São José, Santo Antônio dos Lopes/MA',state_code:'MA',control_number:256},{id:'unknown',name:'Sem região',address:'Rua João, 10',state_code:null,control_number:3});
const h=harness('app/control.tsx',{initialData:{properties,items:[]},view:'properties',displayName:'QA'},'default');
const query=()=>h.find(n=>n.type==='input'&&n.props.id==='property-list-query')[0];
const state=()=>h.find(n=>n.type==='select'&&n.props.children?.[0]?.props?.children==='Todos os estados disponíveis')[0];
const cards=()=>h.find(n=>n.type==='article');
const search=value=>{query().props.onChange({target:{value}});h.flush();};
const uf=value=>{state().props.onChange({target:{value}});h.flush();};
assert.equal(cards().length,222);
assert.equal(query().props.type,'search');assert.ok(h.find(n=>n.type==='label'&&n.props.htmlFor==='property-list-query').length);
search('  REPuBLICA   mendonca ');assert.equal(cards().length,1);assert.match(h.words,/República Renáta/);
search('santo antonio sao jose');assert.equal(cards().length,1);assert.match(h.words,/Não usa GPS/);
search('santo antonio centro');assert.equal(cards().length,0,'do not infer a missing neighborhood');search('santo antonio');
uf('PA');assert.equal(cards().length,0);assert.match(h.words,/Nenhum imóvel corresponde/);
uf('MA');assert.equal(cards().length,1);
search('256');assert.equal(cards().length,1);assert.equal(cards()[0].key,'renata');
search('nadir 82');assert.equal(cards().length,1);
search('nothing');assert.equal(cards().length,0);
h.button('Limpar busca').props.onClick();h.flush();assert.equal(query().props.value,'');assert.equal(state().props.value,'MA');assert.equal(cards().length,1);assert.equal(h.doc.activeElement.element.props.id,'property-list-query');
uf('');search('03');assert.ok(cards().some(n=>n.key==='unknown'));
search('   ');assert.equal(cards().length,222);
uf('__unknown__');assert.equal(cards().length,1);search('JOAO');assert.equal(cards().length,1);
assert.ok(h.button('Adicionar'));assert.ok(h.find(n=>n.type==='a'&&n.props.href==='/imoveis/importar').length);
assert.equal(h.requests.length,0,'search does not fetch or mutate');
const selectOrder=h.find(n=>n.type==='select'||n.props.id==='property-list-query');
assert.ok(selectOrder.indexOf(state())<selectOrder.indexOf(query()),'search sits below state');
const addresses=[
 {id:'a',name:'Residencial Norte',address:'AV. JOSÉ ALMEIDA, Nº17, CENTRO',state_code:'MA',control_number:85},
 {id:'b',name:'Casa Sul',address:'Av. José Almeida, n.º 117, Centro',state_code:'MA',control_number:17},
 {id:'c',name:'República Oeste',address:'Avenida José Almeida, 17, Centro',state_code:'PA',control_number:88},
 {id:'d',name:'Casa Leste',address:'Rua 02, n° 89B',state_code:'MA',control_number:90},
 {id:'e',name:'Casa Nova',address:'Rua 2, número 89A',state_code:'MA',control_number:91},
];
h.setProps({initialData:{properties:addresses,items:[]}});
uf('MA');search('avenida jose almeida, nº 17');
assert.deepEqual(cards().map(n=>n.key),['a'],'search scoped to MA and number 17 does not match 117 or code 17');
const cardLink=h.find(n=>n.type==='a'&&n.props.href==='/imoveis/a')[0];
assert.ok(cardLink);cardLink.props.onClick();
assert.deepEqual(h.history.state.mobilizaPropertyBrowse,{state:'MA',query:'avenida jose almeida, nº 17'});
search('');uf('');h.replayEffects();
assert.deepEqual(cards().map(n=>n.key),['a'],'restores the exact filter when the list mounts again');
search('Rua 2 89b');assert.deepEqual(cards().map(n=>n.key),['d']);
search('residencial nor');assert.deepEqual(cards().map(n=>n.key),['a']);

h.replayEffects();assert.equal(h.requests.length,0);h.unmount();
const regional=harness('app/control.tsx',{initialData:{properties:properties.slice(0,2),items:[],regional:true},view:'properties',displayName:'QA'},'default');
assert.equal(regional.find(n=>n.type==='article').length,2);assert.equal(regional.find(n=>n.type==='a'&&n.props.href==='/imoveis/importar').length,0);regional.unmount();
assert.match(fs.readFileSync('app/property-list-search.css','utf8'),/font-size:16px/);
console.log('PASS property search: authorized full list >200, accents/case/whitespace, name/address/control code, combined/unknown UF, no results, clear/focus, no fetch, existing controls and restricted list');
