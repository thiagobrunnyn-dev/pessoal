/* eslint-disable @typescript-eslint/no-require-imports -- Controlled hooks; no real HTTP or database. */
const assert=require('node:assert/strict');
const {harness}=require('./request-hooks-harness.cjs');
const file='app/components/lodging-inventory-panel.tsx',property='11111111-1111-4111-8111-111111111111';
const item={id:'lock',label:'Fechadura',planned:1,checked:null};
const rule={id:'lock-rule',item_key:'label:fechadura',label:'Fechadura funcional',minimum:1,blocking:true};
const context=(extra={})=>({property:{id:property,revision:2,worksite_id:'worksite-qa',worksite_name:'Obra QA',property_level:'staff'},pin:{rulesetId:'rules-qa',version:4,pinRevision:3,requiresClientAcceptance:false,rules:[rule]},can_administer:false,...extra});
const results=[];async function test(name,run){try{await run();results.push(true);console.log('PASS',name);}catch(e){results.push(false);console.error('FAIL',name,e.stack);}}
async function panel(items=[item],data=context()){const h=harness(file,{propertyId:property,sourceVersion:'inventory-qa:1',items},'default');h.resolve(0,data);await h.settle();return h;}
(async()=>{
 await test('shows pinned worksite/category/version, unknown versus zero, and the explicit rule effect',async()=>{
  const h=await panel();assert.match(h.words,/Obra QA · Categoria do imóvel: STAFF/);assert.match(h.words,/Versão de regras 4/);assert.match(h.words,/Regra impeditiva explícita/);assert.match(h.words,/ConferidoNão conferidoFaltanteDesconhecido/);assert.equal(h.find(n=>n.type==='form').length,0);assert.equal(h.requests.length,1);h.unmount();
  const zero=await panel([{...item,checked:0}]);assert.match(zero.words,/Conferido0Faltante1/);zero.unmount();
  const comfort=await panel([{...item,checked:0}],context({pin:{...context().pin,rules:[{...rule,blocking:false}],requiresClientAcceptance:true}}));assert.match(comfort.words,/Melhoria \/ conforto — tarefa sem bloqueio/);assert.match(comfort.words,/Aceite do cliente para liberação: exigido/);comfort.unmount();
 });
 await test('no pin or missing category never manufactures a rule or grants admin controls',async()=>{
  const h=await panel([],context({pin:null}));assert.match(h.words,/Nenhuma versão de regras foi fixada/);assert.equal(h.find(n=>n.type==='button').length,1);assert.ok(h.button('Atualizar regras'));h.unmount();
  const missing=await panel([],context({property:{...context().property,property_level:null},pin:null,can_administer:true}));assert.match(missing.words,/Defina obra e categoria/);assert.equal(missing.find(n=>n.type==='button').length,1);missing.unmount();
 });
 await test('refresh reads a newly pinned version without changing the inventory or sending a write',async()=>{
  const h=await panel();h.button('Atualizar regras').props.onClick();h.flush();assert.equal(h.requests.length,2);assert.equal(h.requests[1].init.method,undefined);
  h.resolve(1,context({pin:{...context().pin,version:5,pinRevision:4}}));await h.settle();assert.match(h.words,/Versão de regras 5/);h.unmount();
 });
 await test('admin creates an explicitly non-blocking draft, retains it on conflict and retries the same request',async()=>{
  let saved=0;const h=harness(file,{data:context({pin:null,can_administer:true}),items:[item],onClose(){},onSaved(){saved++;}},'InventoryRuleEditor');
  h.button('Adicionar regra').props.onClick();h.flush();let checks=h.find(n=>n.type==='input'&&n.props.type==='checkbox');assert.equal(checks[0].props.checked,false);
  h.find(n=>n.type==='input'&&n.props.type==='number')[0].props.onChange({target:{value:'1'}});h.flush();checks=h.find(n=>n.type==='input'&&n.props.type==='checkbox');checks.at(-1).props.onChange({target:{checked:true}});h.flush();
  const submit=()=>h.find(n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});const first=submit();h.flush();assert.equal(h.requests.length,1);
  const payload=JSON.parse(h.requests[0].init.body);assert.equal(payload.rules[0].blocking,false);assert.equal(payload.rules[0].minimum,1);assert.equal(payload.property_revision,2);assert.equal(payload.expected_pin_revision,0);assert.equal(payload.requires_client_acceptance,false);
  h.resolve(0,{error:'A versão mudou.'},409);await first;await h.settle();assert.match(h.words,/A versão mudou/);assert.equal(h.find(n=>n.type==='input'&&n.props.type==='number')[0].props.value,'1');assert.equal(saved,0);
  const second=submit();h.flush();assert.equal(h.requests[1].init.body,h.requests[0].init.body);h.resolve(1,{ruleset_id:'new-rules',version:1},201);await second;await h.settle();assert.equal(saved,1);h.unmount();
 });
 await test('unmount aborts the read without sending a mutation',async()=>{
  const h=harness(file,{propertyId:property,sourceVersion:'inventory-qa:1',items:[]},'default');h.unmount();assert.equal(h.requests[0].init.signal.aborted,true);assert.equal(h.requests.length,1);
 });
 console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));if(results.some(x=>!x))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
