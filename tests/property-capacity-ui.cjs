const assert=require('node:assert/strict');
const {harness,walk,words}=require('./request-hooks-harness.cjs');
const fields=harness('app/components/property-details-fields.tsx',{},'PropertyCountFields');
const level=fields.find(n=>n.type==='select'&&n.props.name==='property_level')[0];
assert.ok(level);assert.equal(level.props.multiple,undefined);assert.equal(level.props.defaultValue,'');
assert.deepEqual(walk(level,n=>n.type==='option').map(words),['Não informado','OPERACIONAL','TÉCNICO','ENCARREGADO','STAFF','ENGENHARIA E COORDENAÇÃO','SUPERVISORES']);
const slots=fields.find(n=>n.type==='input'&&n.props.name==='declared_slots')[0];assert.equal(slots.props.min,0);assert.equal(slots.props.step,1);assert.equal(slots.props.required,undefined);
fields.unmount();
for(const [declared,rooms,warn]of [[null,null,false],[0,null,false],[0,0,false],[4,3,true],[4,4,false]]){const h=harness('app/components/property-capacity-summary.tsx',{data:{property_level:'supervisors',declared_slots:declared,confirmed_room_capacity:rooms}},'default');assert.ok(h.words.includes('SUPERVISORES'));assert.equal(h.words.includes('difere'),warn);assert.ok(h.words.includes('Capacidade confirmada dos quartos'));if(declared===null&&rooms===null)assert.equal((h.words.match(/Não informado/g)||[]).length,2);h.unmount();}
console.log('PASS capacity UI: single-choice six-option select, empty default, optional integer input, unknown/zero/divergence rendering');
const capacity=harness('app/components/property-capacity-summary.tsx',{data:{property_level:'foreman',declared_slots:8,confirmed_room_capacity:8}},'default');
const grid=capacity.find(n=>n.type==='dl')[0];
assert.match(grid.props.className,/property-characteristics--capacity/);
assert.deepEqual(walk(grid,n=>n.type==='dt').map(words),['Nível','Total de vagas declaradas','Capacidade confirmada dos quartos']);
const css=require('node:fs').readFileSync('app/globals.css','utf8');
assert.match(css,/@media\(max-width:640px\)\{\.property-characteristics--capacity\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\.property-characteristics--capacity>div:first-child\{grid-column:1\/-1\}/);
capacity.unmount();

async function testCapacityReview() {
  const review=harness('app/occupancy.tsx',{displayName:'Operador',accessTitle:'Gestão',initialCapacityReview:true},'default');
  const property=(id,name,capacity,archived_at=null)=>({
    id,name,address:'Rua de teste',state_code:'PA',control_number:Number(id),archived_at,
    room_count:1,unknown_rooms:capacity===null?1:0,capacity_total:capacity,confirmed_capacity:capacity??0,
    available_count:capacity,occupied_count:0,occupancy_rate:capacity?0:null,
  });
  review.timers();
  review.resolve(0,{today:'2026-12-07',properties:[
    property('1','Capacidade pendente',null),
    property('2','Capacidade zero confirmada',0),
    property('3','Capacidade arquivada',null,'2026-10-01'),
  ]});
  await review.settle();
  assert.ok(review.words.includes('Capacidade pendente'));
  assert.ok(!review.words.includes('Capacidade zero confirmada'));
  assert.ok(!review.words.includes('Capacidade arquivada'));
  review.find(node=>node.type==='input'&&node.props.type==='search')[0].props.onChange({target:{value:'zero'}});
  review.flush();
  assert.ok(review.words.includes('Nenhum imóvel nesta busca'));
  review.button('Limpar filtros').props.onClick();
  review.flush();
  assert.ok(review.words.includes('Capacidade zero confirmada'));
  assert.ok(review.words.includes('Capacidade arquivada'));
  assert.equal(review.requests.length,1);
  review.unmount();
  console.log('PASS capacity review link filter excludes archived and confirmed zero, and combines with property search');
}
testCapacityReview().catch(error=>{console.error(error);process.exitCode=1;});
