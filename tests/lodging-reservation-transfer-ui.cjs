const assert=require('node:assert/strict');
const {harness,walk}=require('./request-hooks-harness.cjs');

const current={
  property:{id:'property-a',name:'Imóvel A',state_code:'PA',revision:3},
  today:'2026-12-07',
  rooms:[
    {id:'room-a-1',name:'Quarto A1',capacity:2,capacity_confirmed:true,revision:4},
    {id:'room-a-2',name:'Quarto A2',capacity:3,capacity_confirmed:true,revision:8},
  ],
};
const other={
  property:{id:'property-b',name:'Imóvel B',state_code:'PA',revision:7},
  today:current.today,
  rooms:[
    {id:'room-b-1',name:'Quarto B1',capacity:1,capacity_confirmed:true,revision:2},
    {id:'room-b-2',name:'Quarto B2',capacity:4,capacity_confirmed:true,revision:9},
  ],
};
const reservation={id:'reservation-a',revision:2,property_revision:3,status:'reserved',starts_on:'2026-12-07',ends_on:'2026-12-12'};

const only=(nodes,description)=>{
  assert.equal(nodes.length,1,description);
  return nodes[0];
};
const select=(tree,name)=>only(walk(tree,node=>node.type==='select'&&node.props.name===name),name);
const choices=selectNode=>walk(selectNode,node=>node.type==='option').map(node=>node.props.value);

function transfer(){
  return harness('app/components/lodging-reservations.tsx',{reservation,current,onSaved(){}},'ReservationTransfer');
}
const bedFields=h=>only(h.find(node=>node.type?.name==='BedFields'),'one set of accommodation controls');
const fields=h=>{
  const node=bedFields(h);
  const view=node.type(node.props);
  return {room:select(view,'room'),slot:select(view,'slot')};
};
const destination=h=>only(h.find(node=>node.type==='select'&&node.props.name===undefined),'destination selector');
const change=(h,control,value)=>{control.props.onChange({target:{value}});h.flush();};
const textFields=h=>['starts_on','ends_on','reason'].map(name=>{
  const node=only(h.find(item=>item.props.name===name),name);
  return {name,type:node.type,key:node.key,defaultValue:node.props.defaultValue,value:node.props.value};
});
const reception={reception_options:[]};

async function openTransfer(h){
  h.tree.props.onToggle({currentTarget:{open:true}});
  h.flush();
  assert.deepEqual(h.requests.map(request=>request.url),['/api/occupancy','/api/lodging/reservations?property_id=property-a']);
  h.resolve(0,{properties:[current.property,other.property]});
  h.resolve(1,reception);
  await h.settle();
}

async function testDestinationChanges(){
  const h=transfer();
  try{
    await openTransfer(h);
    const first=bedFields(h);
    const originalFields=textFields(h);
    assert.deepEqual(originalFields.map(field=>field.defaultValue),[reservation.starts_on,reservation.ends_on,undefined]);
    assert(originalFields.every(field=>field.value===undefined),'retain uncontrolled date and reason drafts');
    assert.deepEqual(choices(fields(h).room),['room-a-1','room-a-2']);
    change(h,fields(h).room,'room-a-2');
    change(h,fields(h).slot,'3');
    assert.equal(fields(h).slot.props.value,'3');

    change(h,destination(h),'property-b');
    const pending=bedFields(h);
    assert.equal(pending.type,first.type);
    assert.equal(pending.key,first.key);
    assert.equal(pending.props.detail,undefined);
    assert.deepEqual(choices(fields(h).room),['']);
    assert.equal(fields(h).room.props.disabled,true);
    assert.equal(fields(h).slot.props.disabled,true);
    assert.equal(fields(h).slot.props.value,'');
    assert.deepEqual(textFields(h),originalFields);
    assert.equal(h.requests[2].url,'/api/occupancy?property_id=property-b');
    assert.equal(h.requests[3].url,'/api/lodging/reservations?property_id=property-b');

    h.resolve(3,reception);
    await h.settle();
    assert.equal(bedFields(h).props.detail,undefined,'reception must not make stale rooms visible');
    h.resolve(2,other);
    await h.settle();
    const arrived=bedFields(h);
    assert.equal(arrived.type,first.type);
    assert.equal(arrived.key,first.key);
    assert.equal(arrived.props.detail,other);
    assert.deepEqual(choices(fields(h).room),['room-b-1','room-b-2']);
    assert.equal(fields(h).slot.props.value,'');
    assert.deepEqual(textFields(h),originalFields);
    change(h,fields(h).room,'room-b-2');
    change(h,fields(h).slot,'4');
    assert.equal(fields(h).slot.props.value,'4');
    change(h,fields(h).room,'room-b-1');
    assert.equal(fields(h).slot.props.value,'');
    assert.deepEqual(choices(fields(h).slot),['',1]);
    change(h,fields(h).slot,'1');
    assert.equal(fields(h).slot.props.value,'1');

    change(h,destination(h),'property-a');
    assert.equal(bedFields(h).type,first.type);
    assert.equal(bedFields(h).key,first.key);
    assert.deepEqual(choices(fields(h).room),['room-a-1','room-a-2']);
    assert.equal(fields(h).room.props.value,'room-a-1');
    assert.equal(fields(h).slot.props.value,'');
    assert.deepEqual(textFields(h),originalFields);
  }finally{h.unmount();}
}

async function testStaleDestination(){
  const h=transfer();
  try{
    await openTransfer(h);
    change(h,destination(h),'property-b');
    const pending=h.requests[2];
    assert.equal(pending.init.signal.aborted,false);
    change(h,destination(h),'property-a');
    assert.equal(pending.init.signal.aborted,true);
    h.resolve(2,other);
    h.resolve(3,reception);
    await h.settle();
    assert.equal(bedFields(h).props.detail,current);
    assert.deepEqual(choices(fields(h).room),['room-a-1','room-a-2']);
    assert.equal(fields(h).slot.props.value,'');
  }finally{h.unmount();}
}

(async()=>{
  await testDestinationChanges();
  console.log('PASS transfer keeps one stable room/bed JSX instance through destination loading, clears choices, and retains the other form fields');
  await testStaleDestination();
  console.log('PASS a cancelled destination request cannot replace rooms or select a bed after switching back');
})().catch(error=>{console.error(error);process.exitCode=1;});
