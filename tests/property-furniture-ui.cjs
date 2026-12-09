/* eslint-disable @typescript-eslint/no-require-imports -- Match the controlled UI regression harness. */
// Synthetic inventory only. The controlled renderer replaces every HTTP request.
const assert=require('node:assert/strict');
const {harness,walk,words}=require('./request-hooks-harness.cjs');
const propertyId='property-qa',file='app/components/property-furniture.tsx',results=[];
const item=(id,planned,checked,extra={})=>({id,label:'Item '+id,environment_id:'room-qa',planned,checked,note:'',condition:'',photo_count:0,...extra});
const furniture=(extra={})=>({id:'inventory-qa',source_kind:'property',property_id:propertyId,property_name:'Imóvel QA',version:7,
 environments:[{id:'room-qa',label:'Quarto QA',kind:'bedroom',level:'encarregado',layout:null,single_beds:null}],
 equipment:[],can_edit:false,...extra});
async function render(data){
 const h=harness(file,{propertyId},'FurnitureForProperty');assert.equal(h.requests.length,1);
 assert.equal(h.requests[0].url,'/api/property-furniture?property_id='+propertyId);
 assert.equal(h.requests[0].init.method,undefined);
 h.resolve(0,{property_id:propertyId,sources:[],selected_mobilization_id:null,furniture:data});await h.settle();return h;
}
async function test(name,run){try{await run();results.push(true);console.log('PASS',name);}catch(error){results.push(false);console.error('FAIL',name,error.stack);}}
const quantities=(h,label)=>{
 const card=h.find(n=>n.type==='article'&&n.props.className==='pf-item'&&words(n).startsWith(label))[0];assert.ok(card,label);
 return walk(card,n=>n.type==='dd').map(words);
};
(async()=>{
 await test('existing comparison distinguishes unknown, zero, shortfall, surplus and non-applicable',async()=>{
  const h=await render(furniture({equipment:[item('unknown',4,null),item('zero',0,0),item('missing',4,1),item('surplus',2,4),item('na',4,0,{applicability:'not_applicable'})]}));
  for(const comparison of h.find(n=>n.type==='dl'&&n.props.className==='pf-quantities'))assert.deepEqual(walk(comparison,n=>n.type==='dt').map(words),['Previsto','Conferido','Faltante']);
  assert.deepEqual(quantities(h,'Item unknown'),['4','Não informado','Ainda não calculada']);
  assert.deepEqual(quantities(h,'Item zero'),['0','0','0']);
  assert.deepEqual(quantities(h,'Item missing'),['4','1','3']);
  assert.deepEqual(quantities(h,'Item surplus'),['2','4','0']);
  assert.deepEqual(quantities(h,'Item na'),['4','0','Não se aplica']);
  assert.equal(h.requests.length,1);h.unmount();
 });
 await test('shows the registered bedroom category and source list version without claiming a worksite template',async()=>{
  const h=await render(furniture());assert.match(h.words,/Categoria do quarto: Encarregado/);assert.match(h.words,/Versão da lista 7/);
  assert.match(h.words,/Lista vinculada ao imóvel/);assert.doesNotMatch(h.words,/versão.*padrão.*obra/i);
  assert.equal(h.button('Aplicar lista padrão').props.disabled,true);assert.equal(h.requests.length,1);h.unmount();
 });
 await test('missing category stays unspecified and a mobilization keeps its own version',async()=>{
  const h=await render(furniture({source_kind:'mobilization',version:3,stage:'survey',client_name:'Empresa QA',cost_center_name:'Obra QA',
   environments:[{id:'room-qa',label:'Quarto sem categoria',kind:'bedroom',level:null,layout:null,single_beds:null}],equipment:[item('old',null,2)]}));
  assert.doesNotMatch(h.words,/Categoria do quarto/);assert.match(h.words,/Versão da lista 3/);assert.match(h.words,/Empresa QA · Obra QA/);
  assert.deepEqual(quantities(h,'Item old'),['Não informado','2','Ainda não calculada']);assert.equal(h.requests.length,1);h.unmount();
 });
 console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));if(results.some(x=>!x))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
