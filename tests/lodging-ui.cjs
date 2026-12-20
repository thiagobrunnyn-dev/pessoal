// Controlled hook/event harness for exact TSX, without a browser or installed test libraries.
// Covers closure/race state and generated element props, not real DOM layout or physical keyboard behavior.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),reports=[];
const walk=(tree,p,out=[])=>{if(Array.isArray(tree)){for(const t of tree)walk(t,p,out);}else if(tree&&typeof tree==='object'&&tree.props){if(p(tree))out.push(tree);walk(tree.props.children,p,out);}return out;};
const words=tree=>Array.isArray(tree)?tree.map(words).join(''):tree&&typeof tree==='object'?words(tree.props?.children):typeof tree==='string'||typeof tree==='number'?String(tree):'';
function harness(file,props,exportName="OccupancyEditor"){
 let hooks=[],index=0,dirty=true,effects=[],tree,component,disposed=false;const requests=[],timers=new Map(),loaded=[];let nextTimer=0,confirmResult=false,confirmCalls=0;
 const doc={body:{style:{overflow:'auto'}},activeElement:null};
 const useState=initial=>{const i=index++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};return [hooks[i].value,value=>{const n=typeof value==='function'?value(hooks[i].value):value;if(!Object.is(hooks[i].value,n)){hooks[i].value=n;dirty=true;}}];};
 const useRef=initial=>{const i=index++;if(!(i in hooks))hooks[i]={current:initial};return hooks[i];};
 const useEffect=(effect,deps)=>{const i=index++,old=hooks[i];if(!old||!deps||deps.some((d,n)=>!Object.is(d,old.deps?.[n]))){hooks[i]={deps,cleanup:old?.cleanup};effects.push(()=>{hooks[i].cleanup?.();hooks[i].cleanup=effect();});}};
 const useMemo=(fn,deps)=>{const i=index++,old=hooks[i];if(!old||!deps||deps.some((d,n)=>!Object.is(d,old.deps?.[n])))hooks[i]={deps,value:fn()};return hooks[i].value;};
 const jsx=(type,props,key)=>({type,props:props||{},key});
 const cache={};function load(name){name=path.resolve(root,name);if(cache[name])return cache[name].exports;loaded.push(path.relative(root,name));const m={exports:{}};cache[name]=m;
 let output=ts.transpileModule(fs.readFileSync(name,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 if(path.basename(name)==='occupancy.tsx')output+='\nexports.OccupancyEditor=OccupancyEditor;exports.OccupancySummary=OccupancySummary;exports.OccupancyPropertyPanel=OccupancyPropertyPanel;';
 const req=id=>{if(id==='next/dynamic')return ()=>()=>null;if(id==='react')return {useState,useRef,useEffect,useId:()=>':checkin-date:',useCallback:(fn,deps)=>useMemo(()=>fn,deps),useMemo};if(id==='react/jsx-runtime')return {jsx,jsxs:jsx,Fragment:'#fragment'};if(id==='react-dom')return {createPortal:(child,target)=>jsx('#portal',{children:child,target})};if(id==='lucide-react')return new Proxy({},{get:(_,k)=>'icon-'+String(k)});if(id.endsWith('.css'))return {};if(id.startsWith('.')){let f=path.resolve(path.dirname(name),id);if(!path.extname(f))f+=fs.existsSync(f+'.tsx')?'.tsx':'.ts';return load(f);}return require(id);};
 const fetch=(url,init={})=>new Promise((resolve,reject)=>requests.push({url,init,resolve,reject}));
 const later=fn=>{timers.set(++nextTimer,fn);return nextTimer;},clear=id=>timers.delete(id);
 new Function('require','module','exports','fetch','setTimeout','clearTimeout','document','confirm','window',output)(req,m,m.exports,fetch,later,clear,doc,()=>{confirmCalls++;return confirmResult;},{setTimeout:later,clearTimeout:clear,confirm:()=>{confirmCalls++;return confirmResult;},addEventListener(){},removeEventListener(){},requestAnimationFrame:fn=>fn()});return m.exports;}
 function nodes(node,disabled=false){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(x=>nodes(x,disabled));if(!node.props)return [];const disabledHere=disabled||!!node.props.disabled;let dom=node.props.ref?.current;if(!dom||!dom.__qa){dom={__qa:true,offsetParent:{},focus(){doc.activeElement=this;},showModal(){this.open=true;},close(){this.open=false;}};}dom.element=node;dom.disabled=disabledHere;dom.children=nodes(node.props.children,disabledHere);dom.querySelectorAll=()=>dom.children.flatMap(flat).filter(n=>!n.disabled&&(['button','input','select','textarea'].includes(n.element.type)||(n.element.type==='a'&&n.element.props.href)));dom.querySelector=()=>dom.querySelectorAll()[0]||null;if(node.props.ref)node.props.ref.current=dom;return [dom];}
 function flat(node){return [node,...node.children.flatMap(flat)];}
 function flush(){if(disposed)return;let count=0;while(dirty){assert.ok(count++<25,'finite render');dirty=false;index=0;effects=[];tree=component(props);nodes(tree);for(const f of effects)f();}return tree;}
 component=load(file)[exportName];flush();
 const api={get tree(){return tree},get words(){return words(tree)},doc,requests,loaded,find:p=>walk(tree,p),button:label=>walk(tree,n=>n.type==='button'&&words(n)===label)[0],flush,setProps:next=>{props={...props,...next};dirty=true;flush();},timers:()=>{const pending=[...timers.values()];timers.clear();for(const fn of pending)fn();flush();},settle:async()=>{await new Promise(r=>setImmediate(r));flush();},resolve:(n,body,status=200)=>requests[n].resolve({ok:status>=200&&status<300,status,json:async()=>body}),reject:(n,error)=>requests[n].reject(error),unmount:()=>{for(const h of hooks)h?.cleanup?.();disposed=true;},confirm:ok=>confirmResult=ok,get confirmCalls(){return confirmCalls}};return api;
}
const pid='11111111-1111-4111-8111-111111111111',rid='22222222-2222-4222-8222-222222222222',person='33333333-3333-4333-8333-333333333333';
const room={id:rid,property_id:pid,name:'Quarto QA',capacity:2,capacity_confirmed:true,revision:7,occupied_count:0,available_count:2,scope_changed:false};
const data={property:{id:pid,name:'Alojamento QA',revision:3,archived_at:null},rooms:[room],stays:[],people:[{id:person,display_name:'Pessoa QA',job_title:'',revision:2}],today:'2026-10-07'};
const change=(node,value)=>node.props.onChange({target:{value,checked:value}});
const label=(h,text)=>h.find(n=>n.type==='label'&&words(n).startsWith(text))[0];
const control=(h,text)=>walk(label(h,text),n=>['input','select','textarea'].includes(n.type))[0];
const submit=h=>{h.find(n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});h.flush();};
function form(entry={action:'room_create'},extra={}){let closed=0,saved=0;const h=harness('app/occupancy.tsx',{entry,data:{...data,...extra},onClose(){closed++;},onSaved:async()=>{saved++;}});return Object.assign(h,{counts:()=>({closed,saved})});}
const confirm=h=>{change(control(h,'Conferi '),true);h.flush();};
const input=(h,text,value)=>{change(control(h,text),value);h.flush();};
async function test(name,fn){try{await fn();reports.push({name,pass:true});console.log('PASS',name);}catch(e){reports.push({name,pass:false,error:e.stack});console.log('FAIL',name,e.message);}}
(async()=>{
 await test('property headline separates capacity from real occupation, with unknown and zero states',async()=>{
   for(const [metrics,expected] of [
     [{capacity_total:8,occupied_count:6,available_count:2,occupancy_rate:75},['6 de 8 vagas ocupadas','2 vagas livres · 75% de ocupação']],
     [{capacity_total:null,occupied_count:1,available_count:null,occupancy_rate:null},['1 vaga ocupada','Vagas livres a confirmar']],
     [{capacity_total:0,occupied_count:0,available_count:0,occupancy_rate:null},['0 de 0 vagas ocupadas','0 vagas livres']]
   ]){
     const h=harness('app/occupancy.tsx',{metrics,propertyView:true},'OccupancySummary');
     assert.deepEqual(h.find(n=>['strong','span'].includes(n.type)).map(words),expected);
     const catalog=harness('app/occupancy.tsx',{metrics},'OccupancySummary');
     assert.match(catalog.words,/Vagas confirmadas/);h.unmount();catalog.unmount();
   }
 });

 await test('unknown capacity remains null and unconfirmed on save',async()=>{const h=form();input(h,'Nome do quarto','QA');confirm(h);submit(h);assert.equal(h.requests.length,1);const body=JSON.parse(h.requests[0].init.body);assert.equal(body.capacity,null);assert.equal(body.capacity_confirmed,false);h.resolve(0,{id:rid,revision:1});await h.settle();assert.equal(h.counts().saved,1);h.unmount();});
 await test('explicit zero requires confirmation and persists as zero',async()=>{const h=form();input(h,'Nome do quarto','QA');input(h,'Capacidade operacional','0');change(control(h,'Conferi os dados'),true);h.flush();submit(h);assert.equal(h.requests.length,0);assert.match(h.words,/Confirme a capacidade/);change(control(h,'Conferi e confirmo'),true);h.flush();change(control(h,'Conferi os dados'),true);h.flush();submit(h);assert.equal(JSON.parse(h.requests[0].init.body).capacity,0);assert.equal(JSON.parse(h.requests[0].init.body).capacity_confirmed,true);h.unmount();});
 await test('check-in permits absent title and shift and preserves all source revisions',async()=>{const h=form({action:'check_in',room});input(h,'Hóspede já cadastrado',person);input(h,'Vaga no quarto','1');h.button('Escolher data').props.onClick();h.flush();h.button('Usar hoje').props.onClick();h.flush();confirm(h);submit(h);const body=JSON.parse(h.requests[0].init.body);assert.equal(body.shift,'');assert.equal(body.person_revision,2);assert.equal(body.expected_revision,7);assert.equal(body.property_revision,3);assert.match(h.words,/Função não informada/);h.unmount();});
 await test('check-in calendar opens in place, disables future dates and saves the selected past date',async()=>{
  const h=form({action:'check_in',room});input(h,'Hóspede já cadastrado',person);input(h,'Vaga no quarto','1');
  h.button('Escolher data').props.onClick();h.flush();
  const byLabel=value=>h.find(n=>n.type==='button'&&n.props['aria-label']===value)[0];
  assert.equal(byLabel('08/10/2026').props.disabled,true);
  assert.equal(byLabel('Próximo mês').props.disabled,true);
  byLabel('Mês anterior').props.onClick();h.flush();
  assert.ok(h.words.includes('setembro de 2026'));
  byLabel('30/09/2026').props.onClick();h.flush();
  assert.ok(h.button('30/09/2026'));assert.equal(h.button('Usar hoje'),undefined);
  confirm(h);submit(h);assert.equal(JSON.parse(h.requests[0].init.body).entry_on,'2026-09-30');h.unmount();
 });
 await test('unknown entry date folds and disables the check-in calendar',async()=>{
  const h=form({action:'check_in',room});h.button('Escolher data').props.onClick();h.flush();
  input(h,'A pessoa já está hospedada',true);
  assert.equal(h.button('Data desconhecida').props.disabled,true);
  assert.equal(h.button('Usar hoje'),undefined);h.unmount();
 });
 await test('edit check-in on an occupied slot uses the same calendar and sends only the new arrival',async()=>{
  const stay={id:'44444444-4444-4444-8444-444444444444',person_name:'Pessoa QA',room_name:'Quarto QA',slot_number:1,entry_on:null,exit_on:null,planned_exit_on:'2026-10-18',revision:2};
  const h=form({action:'edit_check_in',stay},{people:[]});
  h.button('Escolher data').props.onClick();h.flush();h.button('Usar hoje').props.onClick();h.flush();
  confirm(h);submit(h);const body=JSON.parse(h.requests[0].init.body);
  assert.equal(body.action,'edit_check_in');assert.equal(body.expected_revision,2);assert.equal(body.entry_on,'2026-10-07');
  assert.equal('exit_on' in body,false);assert.equal('planned_exit_on' in body,false);assert.equal('slot_number' in body,false);h.unmount();
 });
 await test('double submit sends once and uncertain retry reuses identical request',async()=>{const h=form();input(h,'Nome do quarto','QA');confirm(h);submit(h);submit(h);assert.equal(h.requests.length,1);const body=h.requests[0].init.body;h.reject(0,new Error('Synthetic network failure'));await h.settle();assert.match(h.words,/envio ainda não foi confirmado/);assert.equal(h.find(n=>n.type==='fieldset')[0].props.disabled,true);input(h,'Nome do quarto','Must not change');assert.equal(control(h,'Nome do quarto').props.value,'QA');submit(h);assert.equal(h.requests.length,2);assert.equal(h.requests[1].init.body,body);h.resolve(1,{id:rid,revision:1,alreadySaved:true});await h.settle();assert.equal(h.counts().saved,1);h.unmount();});
 await test('definite revision conflict retains form data and explains fresh read requirement',async()=>{const h=form({action:'room_update',room});input(h,'Nome do quarto','Edited QA');change(control(h,'Conferi e confirmo'),true);h.flush();change(control(h,'Conferi os dados'),true);h.flush();submit(h);h.resolve(0,{error:'Conflito QA'},409);await h.settle();assert.equal(control(h,'Nome do quarto').props.value,'Edited QA');assert.match(h.words,/Feche e atualize/);assert.equal(h.find(n=>n.type==='fieldset')[0].props.disabled,false);h.unmount();});
 await test('cancel and escape preserve dirty form until discard is accepted',async()=>{const h=form();input(h,'Nome do quarto','Draft QA');h.confirm(false);h.button('Cancelar').props.onClick();assert.equal(h.counts().closed,0);h.find(n=>n.type==='dialog')[0].props.onCancel({preventDefault(){}});assert.equal(h.counts().closed,0);h.confirm(true);h.button('Cancelar').props.onClick();assert.equal(h.counts().closed,1);assert.equal(h.requests.length,0);h.unmount();});
 await test('unmount aborts pending write response and never confirms stale UI',async()=>{const h=form();input(h,'Nome do quarto','QA');confirm(h);submit(h);h.unmount();assert.equal(h.requests[0].init.signal.aborted,true);h.resolve(0,{id:rid,revision:1});await h.settle();assert.equal(h.counts().saved,0);});
 await test('missing persons blocks check-in and offers the existing inline guest form',async()=>{const h=form({action:'check_in',room},{people:[]});assert.equal(h.button('Adicionar hóspede').props.disabled,true);assert.ok(h.button('Cadastrar novo hóspede'));assert.match(h.words,/Nenhum hóspede ativo cadastrado nesta UF/);h.unmount();});
 await test('incomplete roster never presents assumed free slots',async()=>{const h=form({action:'check_in',room:{...room,occupied_count:1}});const choices=walk(control(h,'Vaga no quarto'),n=>n.type==='option');assert.equal(choices.length,1);input(h,'Hóspede já cadastrado',person);input(h,'Vaga no quarto','1');confirm(h);submit(h);assert.equal(h.requests.length,0);assert.match(h.words,/Selecione uma vaga disponível/);h.unmount();});
 await test('checkout validates dates and preserves entry identity in immutable record request',async()=>{const stay={id:'44444444-4444-4444-8444-444444444444',person_name:'Pessoa QA',person_title:'',room_name:'Quarto QA',slot_number:1,entry_on:'2026-10-02',exit_on:null,revision:1,scope_changed:false};const h=form({action:'check_out',stay});input(h,'Data do check-out real','2026-10-01');confirm(h);submit(h);assert.equal(h.requests.length,0);input(h,'Data do check-out real','2026-10-02');confirm(h);submit(h);const body=JSON.parse(h.requests[0].init.body);assert.equal(body.stay_id,stay.id);assert.equal(body.expected_revision,1);assert.equal(body.exit_on,'2026-10-02');assert.equal('person_profile_id' in body,false);h.unmount();});
 await test('forecast editor sends a planned date without a real checkout',async()=>{const stay={id:'44444444-4444-4444-8444-444444444444',person_name:'Pessoa QA',room_name:'Quarto QA',slot_number:1,entry_on:'2026-10-02',exit_on:null,planned_exit_on:null,revision:1,scope_changed:false};const h=form({action:'plan_checkout',stay});input(h,'Check-out previsto','2026-10-10');confirm(h);submit(h);const body=JSON.parse(h.requests[0].init.body);assert.equal(body.action,'plan_checkout');assert.equal(body.planned_exit_on,'2026-10-10');assert.equal('exit_on' in body,false);h.unmount();});
 await test('clear forecast does not check out the guest; explicit save sends a null planned date',async()=>{
  const stay={id:'44444444-4444-4444-8444-444444444444',person_name:'Pessoa QA',room_name:'Quarto QA',slot_number:1,entry_on:'2026-10-02',exit_on:null,planned_exit_on:'2026-10-15',revision:2};
  const h=form({action:'plan_checkout',stay});
  h.button('Limpar data').props.onClick();h.flush();
  assert.equal(control(h,'Check-out previsto').props.value,'');
  assert.equal(h.requests.length,0);
  confirm(h);submit(h);
  const body=JSON.parse(h.requests[0].init.body);
  assert.equal(body.action,'plan_checkout');assert.equal(body.planned_exit_on,null);assert.equal('exit_on' in body,false);h.unmount();
 });
 await test('check-in can clear its optional exit date without clearing the entry date',async()=>{
  const h=form({action:'check_in',room});
  input(h,'Hóspede já cadastrado',person);input(h,'Vaga no quarto','1');
  h.button('Escolher data').props.onClick();h.flush();h.button('Usar hoje').props.onClick();h.flush();
  input(h,'Check-out previsto','2026-10-18');h.button('Limpar data').props.onClick();h.flush();
  confirm(h);submit(h);
  const body=JSON.parse(h.requests[0].init.body);
  assert.equal(body.entry_on,'2026-10-07');assert.equal(body.planned_exit_on,null);h.unmount();
 });
 await test('report period changes abort old requests and a late answer cannot replace current results',async()=>{const h=harness('app/components/lodging-report.tsx',{today:'2026-10-07',propertyId:pid},'default');assert.equal(h.requests.length,1);input(h,'De (inclusive)','2026-09-01');input(h,'Até (inclusive)','2026-09-30');submit(h);assert.equal(h.requests.length,2);assert.equal(h.requests[0].init.signal.aborted,true);assert.ok(h.requests[1].url.includes('from=2026-09-01'));assert.ok(h.requests[1].url.includes('property_id='+pid));const result={from:'2026-09-01',to:'2026-09-30',today:'2026-10-07',totals:{realized:2,forecast:0,unknown_entry:0,without_forecast:0,stays:1},people:[{key:'p',name:'Current result',detail:'',realized:2,forecast:0,unknown_entry:0}],properties:[],companies:[],clients:[],cost_centers:[]};h.resolve(1,result);await h.settle();assert.match(h.words,/Current result/);h.resolve(0,{...result,people:[{...result.people[0],name:'Stale result'}]});await h.settle();assert.ok(!h.words.includes('Stale result'));h.unmount();});
 await test('document picker accepts its input element and uncertain upload retries exactly once without losing file',async()=>{const h=harness('app/components/guest-documents.tsx',{profileId:pid,profileRevision:0,archived:false,disabled:false},'default');h.button('Fotos de documentos').props.onClick();h.flush();assert.equal(h.requests.length,1);h.resolve(0,{documents:[]});await h.settle();const picker=h.find(n=>n.props.fileLabel==='Escolher foto do documento')[0];picker.props.onSelect({files:[new File(['synthetic'],'test.png',{type:'image/png'})]});h.flush();change(control(h,'Conferi o hóspede'),true);h.flush();h.button('Salvar foto de documento').props.onClick();h.button('Salvar foto de documento').props.onClick();h.flush();assert.equal(h.requests.length,2);const requestId=h.requests[1].init.body.get('request_id');h.reject(1,new Error('Synthetic response loss'));await h.settle();assert.match(h.words,/arquivo foi mantido/);h.button('Conferir o mesmo envio').props.onClick();h.flush();assert.equal(h.requests.length,3);assert.equal(h.requests[2].init.body.get('request_id'),requestId);assert.equal(h.requests[2].init.body.get('photo').name,'test.png');h.unmount();});
 await test('room thumbnails only reference the private current asset and fall back on image error',()=>{
  const h=harness('app/components/occupancy-room-photo.tsx',{room:{...room,photo_asset_id:'asset-qa'}},'RoomPhotoThumbnail');
  const img=h.find(n=>n.type==='img')[0];
  assert.equal(img.props.src,'/api/occupancy/room-photo?room_id='+room.id+'&asset_id=asset-qa');
  assert.equal(img.props.referrerPolicy,'no-referrer');
  img.props.onError();h.flush();assert.equal(h.find(n=>n.type==='img').length,0);h.unmount();
 });
 await test('resident avatar private source and missing/broken fallback',async()=>{
  const h=harness('app/components/occupancy-guest-avatar.tsx',{name:'Márcia Barreto',assetId:'synthetic-photo'},'default');
  const img=h.find(n=>n.type==='img')[0];assert.equal(img.props.src,'/api/people/photos/synthetic-photo');assert.equal(img.props.referrerPolicy,'no-referrer');assert.equal(img.props.loading,'lazy');
  img.props.onError();h.flush();assert.equal(h.find(n=>n.type==='img').length,0);assert.equal(h.words,'MB');h.unmount();
  const empty=harness('app/components/occupancy-guest-avatar.tsx',{name:'Márcia Barreto'},'default');assert.equal(empty.words,'MB');assert.equal(empty.find(n=>n.type==='img').length,0);empty.unmount();
 });
 // Individual room/check-in forms keep draft fields across an authorized detail refresh.
 const before={...data,property:{...data.property,address:'Rua QA',scope_version:0,state_code:'PA',worksite_id:null},historical_rooms:[],truncated:false};
 const updated={...before,property:{...before.property,revision:4,address:'Rua QA atualizada'},people:[{...data.people[0],revision:3}]};
 function allowSave(h,action){
  if(action==='check_in')input(h,'Conferi a pessoa',true);
  else {input(h,'Conferi e confirmo',true);input(h,'Conferi os dados',true);}
 }
 function expectDetail(request){
  assert.equal(request.init.method||'GET','GET');
  assert.equal(request.init.cache,'no-store');
  const url=new URL(request.url,'https://synthetic.local');
  assert.equal(url.pathname,'/api/occupancy');
  assert.deepEqual([...url.searchParams],[['property_id',pid]]);
 }
 const editors=h=>h.find(n=>n.type?.name==='OccupancyEditor');
 async function openFromProperty(action){
  const h=harness('app/occupancy.tsx',{propertyId:pid,embedded:true,onChanged:async()=>{},onEditing:()=>{}},'OccupancyPropertyPanel');
  h.timers();expectDetail(h.requests[0]);h.resolve(0,before);await h.settle();
  const button=action==='room_update'
    ?h.find(n=>n.type==='button'&&n.props['aria-label']==='Editar '+room.name)[0]
    :h.button(action==='room_create'?'Cadastrar quarto':'Adicionar hóspede');
  assert.ok(button&&!button.props.disabled,'action available for the original detail');
  button.props.onClick({currentTarget:{isConnected:true,focus(){}}});h.flush();
  assert.equal(editors(h).length,0,'do not render the outdated editor before the new detail arrives');
  assert.equal(h.requests.length,2);
  expectDetail(h.requests[1]);
  return h;
 }
 for(const action of ['room_create','room_update','check_in'])await test('embedded property refreshes before opening '+action,async()=>{
  const h=await openFromProperty(action);
  const changed={...room,name:'Quarto atualizado',revision:8};
  h.resolve(1,{...updated,rooms:[changed]});await h.settle();
  const entries=editors(h);
  assert.equal(entries.length,1);
  const {entry,data:detail}=entries[0].props;
  assert.equal(entry.action,action);
  assert.equal(detail.property.id,pid);assert.equal(detail.property.revision,4);
  if(action!=='room_create'){
   assert.equal(entry.room.id,rid);assert.equal(entry.room.revision,8);
   assert.equal(entry.room.name,changed.name);
  }
  if(action==='check_in')assert.equal(detail.people[0].revision,3);
  assert.equal(h.requests.length,2,'opening must not submit any changes');
  h.unmount();
 });
 await test('check-in cannot open after a failed refresh or when the last free slot has been taken',async()=>{
  const failed=await openFromProperty('check_in');
  failed.reject(1,new Error('rede'));await failed.settle();
  assert.equal(editors(failed).length,0);assert.equal(failed.requests.length,2);failed.unmount();

  const full=await openFromProperty('check_in');
  const occupied={...room,occupied_count:2,available_count:0};
  const stays=[1,2].map(slot=>({id:'stay-'+slot,property_id:pid,room_id:rid,room_name:room.name,slot_number:slot,person_name:'Pessoa '+slot,shift:'',entry_on:'2026-10-05',exit_on:null,scope_changed:false,revision:1}));
  full.resolve(1,{...updated,rooms:[occupied],stays});await full.settle();
  assert.equal(editors(full).length,0);
  assert.equal(full.requests.length,2);full.unmount();
 });
 await test('a post-commit conflict keeps the same request and never starts a new draft',async()=>{
  const h=form({action:'room_create'},before);
  input(h,'Nome do quarto','Quarto 01');confirm(h);submit(h);
  h.resolve(0,{code:'verify_write',error:'Confira o resultado.'},409);await h.settle();
  assert.equal(h.requests.length,1);
  assert.equal(h.find(n=>n.type==='fieldset')[0].props.disabled,true);
  submit(h);
  assert.equal(h.requests[1].init.body,h.requests[0].init.body);
  h.resolve(1,{id:rid,revision:1,alreadySaved:true});await h.settle();
  assert.equal(h.counts().saved,1);h.unmount();
 });
 async function staleEditor(action){
  const h=form(action==='room_create'?{action}:{action,room},before);
  if(action==='check_in'){
   input(h,'Hóspede já cadastrado',person);
   input(h,'Vaga no quarto','1');
   input(h,'Turno (opcional)','Turno B');
   input(h,'Check-out previsto','2026-10-22');
   h.button('Escolher data').props.onClick();h.flush();h.button('Usar hoje').props.onClick();h.flush();
  }else{
   input(h,'Nome do quarto','Quarto revisado');
   input(h,'Capacidade operacional','3');
  }
  allowSave(h,action);submit(h);
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].init.method,'POST');
  const body=JSON.parse(h.requests[0].init.body);
  assert.equal(body.action,action);assert.equal(body.property_revision,3);
  h.resolve(0,{code:'property_changed',error:'O imóvel foi editado.'},409);await h.settle();
  assert.equal(h.requests.length,2);
  expectDetail(h.requests[1]);
  return h;
 }
 function changedFormBlocked(h){
  const button=h.find(n=>n.type==='button'&&n.props.type==='submit')[0];
  assert.ok(!button||button.props.disabled,'unsafe draft cannot be submitted');
  if(h.find(n=>n.type==='form').length)submit(h);
  assert.equal(h.requests.filter(r=>r.init.method==='POST').length,1);
  assert.deepEqual(h.counts(),{closed:0,saved:0});
 }
 for(const action of ['room_create','room_update','check_in'])await test(action+' preserves the draft, requires review and uses refreshed revisions exactly once',async()=>{
  const h=await staleEditor(action);
  const first=JSON.parse(h.requests[0].init.body);
  h.resolve(1,updated);await h.settle();
  assert.equal(h.requests.length,2,'no automatic second write');
  if(action==='check_in'){
   assert.equal(control(h,'Conferi a pessoa').props.checked,false);
   assert.equal(control(h,'Hóspede já cadastrado').props.value,person);
   assert.equal(control(h,'Vaga no quarto').props.value,'1');
   assert.equal(control(h,'Turno (opcional)').props.value,'Turno B');
   assert.equal(control(h,'Check-out previsto').props.value,'2026-10-22');
   assert.ok(h.button('07/10/2026'));
   assert.equal(first.person_revision,2);
  }else{
   assert.equal(control(h,'Conferi e confirmo').props.checked,false);
   assert.equal(control(h,'Conferi os dados').props.checked,false);
   assert.equal(control(h,'Nome do quarto').props.value,'Quarto revisado');
   assert.equal(control(h,'Capacidade operacional').props.value,'3');
  }
  submit(h);assert.equal(h.requests.length,2,'review must be explicit');
  allowSave(h,action);submit(h);submit(h);
  assert.equal(h.requests.length,3,'double submit is blocked');
  const next=JSON.parse(h.requests[2].init.body);
  assert.ok(next.request_id);assert.notEqual(next.request_id,first.request_id);
  assert.deepEqual(next,{...first,request_id:next.request_id,property_revision:4,...(action==='check_in'?{person_revision:3}:{})});
  h.resolve(2,{id:rid,revision:action==='room_update'?8:1,alreadySaved:false});await h.settle();
  assert.deepEqual(h.counts(),{closed:0,saved:1});h.unmount();
 });
 await test('check-in drops a newly occupied slot only, retaining the guest, dates and shift',async()=>{
  const h=await staleEditor('check_in');
  h.resolve(1,{...updated,rooms:[{...room,occupied_count:1,available_count:1}],stays:[{id:'44444444-4444-4444-8444-444444444444',property_id:pid,room_id:rid,slot_number:1,exit_on:null,scope_changed:false}]});
  await h.settle();
  assert.equal(control(h,'Vaga no quarto').props.value,'');
  assert.equal(control(h,'Hóspede já cadastrado').props.value,person);
  assert.equal(control(h,'Turno (opcional)').props.value,'Turno B');
  assert.equal(control(h,'Check-out previsto').props.value,'2026-10-22');
  assert.ok(h.button('07/10/2026'));
  allowSave(h,'check_in');submit(h);
  assert.equal(h.requests.length,2,'a different slot must not be auto-selected');
  input(h,'Vaga no quarto','2');allowSave(h,'check_in');submit(h);
  assert.equal(JSON.parse(h.requests[2].init.body).slot_number,2);h.unmount();
 });
 await test('check-in discards a missing guest without choosing a replacement or losing a free slot',async()=>{
  const h=await staleEditor('check_in');
  h.resolve(1,{...updated,people:[{...updated.people[0],id:'55555555-5555-4555-8555-555555555555'}]});await h.settle();
  assert.equal(control(h,'Hóspede já cadastrado').props.value,'');
  assert.equal(control(h,'Vaga no quarto').props.value,'1');
  allowSave(h,'check_in');submit(h);
  assert.equal(h.requests.length,2,'an active guest must be chosen again');h.unmount();
 });
 await test('concurrent room edit cannot be overwritten by advancing its revision',async()=>{
  const h=await staleEditor('room_update');
  h.resolve(1,{...updated,rooms:[{...room,revision:8,name:'Novo nome pela gestão'}]});await h.settle();
  changedFormBlocked(h);h.unmount();
 });
 await test('the same property ID cannot carry a draft to a different worksite, state or scope version',async()=>{
  for(const changes of [{state_code:'GO'},{worksite_id:'66666666-6666-4666-8666-666666666666'},{scope_version:1}]){
   const h=await staleEditor('room_create');
   h.resolve(1,{...updated,property:{...updated.property,...changes}});await h.settle();
   changedFormBlocked(h);h.unmount();
  }
 });
 await test('failed individual detail refresh allows only a read retry and retains the draft',async()=>{
  const h=await staleEditor('room_create');
  h.reject(1,new Error('rede'));await h.settle();
  changedFormBlocked(h);
  h.button('Atualizar cadastro').props.onClick();h.flush();
  expectDetail(h.requests[2]);
  h.resolve(2,updated);await h.settle();
  assert.equal(control(h,'Nome do quarto').props.value,'Quarto revisado');
  assert.equal(control(h,'Capacidade operacional').props.value,'3');
  assert.equal(control(h,'Conferi os dados').props.checked,false);
  assert.equal(h.requests.length,3);h.unmount();
 });
 const report={scope:'Current OccupancyEditor TSX in a controlled hooks/events harness. This checks component logic, not browser layout, physical keyboard behavior or device rendering.',passed:reports.filter(x=>x.pass).length,failed:reports.filter(x=>!x.pass).length,tests:reports};fs.writeFileSync(require('node:os').tmpdir()+'/mobiliza-lodging-ui-report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failed:report.failed}));process.exitCode=report.failed?1:0;
})();

// The property sheet may have been edited since its embedded occupancy panel loaded.
function batch(){
 const saved=[];
 const h=harness('app/components/occupancy-room-batch.tsx',{
  data:{...data,property:{...data.property,state_code:'PA',worksite_id:null},rooms:[]},
  onClose(){},onSaved(count){saved.push(count);},
 },'default');
 return Object.assign(h,{saved});
}
function readBatch(h,index){
 const request=h.requests[index];
 assert.ok(request,'expected a fresh read of the room catalog');
 const url=new URL(request.url,'https://synthetic.local');
 assert.equal(url.pathname,'/api/occupancy');
 assert.equal(url.searchParams.get('property_id'),pid);
 assert.equal(url.searchParams.get('catalog'),'room_batch');
 assert.equal(request.init.method||'GET','GET');
 assert.equal(request.init.cache,'no-store');
}
async function batchCatalog(h,index,revision,names=[],changes={}){
 readBatch(h,index);
 h.resolve(index,{
  property:{id:pid,name:'Alojamento QA',address:'Endereço QA',archived_at:null,revision,state_code:'PA',worksite_id:null,worksite_name:null,scope_version:0,...changes},
  rooms:names.map(name=>({property_id:pid,name})),
 });
 await h.settle();
}
function generateBatch(h,quantity='3',capacity='1'){
 input(h,'Quantidade de quartos',quantity);
 input(h,'Vagas por quarto',capacity);
 h.button('Gerar lista de quartos').props.onClick();h.flush();
}
function batchPost(h,index){
 assert.equal(h.requests[index].init.method,'POST');
 const body=JSON.parse(h.requests[index].init.body);
 assert.equal(body.action,'room_create_batch');
 assert.equal(body.property_id,pid);
 assert.equal(body.confirmed,true);
 assert.ok(body.request_id);
 return body;
}
async function conflict(h,custom=false){
 await batchCatalog(h,0,4);
 generateBatch(h);
 const rooms=['Quarto 01','Quarto 02','Quarto 03'].map(name=>({name,capacity:1}));
 if(custom){
  rooms[1]={name:'Suíte 02',capacity:4};
  change(h.find(n=>n.type==='input'&&n.props.maxLength===100)[1],rooms[1].name);h.flush();
  change(h.find(n=>n.type==='input'&&n.props.placeholder==='A confirmar')[2],'4');h.flush();
 }
 confirm(h);submit(h);
 const first=batchPost(h,1);
 assert.equal(first.property_revision,4);
 assert.deepEqual(first.rooms,rooms);
 h.resolve(1,{code:'property_changed',error:'O imóvel foi editado. Confira o cadastro atualizado antes de salvar o lote.'},409);
 await h.settle();
 assert.equal(h.requests.length,3);
 readBatch(h,2);
 assert.deepEqual(h.saved,[]);
 return first;
}
;(async()=>{
 const h=batch();
 await batchCatalog(h,0,4,['Quarto 01']);
 generateBatch(h,'6','4');
 assert.match(h.words,/6 quartos · 24 vagas informadas/);
 const list=h.find(n=>n.type==='input'&&n.props.maxLength===100);
 assert.equal(list[0].props.value,'Quarto 02');
 const fields=h.find(n=>n.type==='input'&&n.props.placeholder==='A confirmar');
 change(fields[1],'2');h.flush();
 assert.match(h.words,/6 quartos · 22 vagas informadas/);
 confirm(h);submit(h);
 assert.equal(h.requests.length,2);
 const body=batchPost(h,1);
 assert.equal(body.property_revision,4);assert.equal(body.rooms.length,6);assert.deepEqual(body.rooms[0],{name:'Quarto 02',capacity:2});
 h.reject(1,new Error('rede'));await h.settle();
 assert.match(h.words,/Tente novamente para conferir o mesmo lote/);
 submit(h);assert.equal(h.requests[2].init.body,h.requests[1].init.body);
 h.resolve(2,{id:rid,revision:1,alreadySaved:true});await h.settle();
 assert.deepEqual(h.saved,[6]);h.unmount();
 console.log('PASS mobile batch model reviews current room names, totals and same-request retry');

 const edited=batch(),first=await conflict(edited);
 await batchCatalog(edited,2,5);
 assert.deepEqual(edited.find(n=>n.type==='input'&&n.props.maxLength===100).map(n=>n.props.value),first.rooms.map(r=>r.name));
 assert.match(edited.words,/3 quartos · 3 vagas informadas/);
 assert.equal(control(edited,'Conferi ').props.checked,false);
 assert.ok(edited.button('Salvar 3 quartos').props.disabled);
 submit(edited);
 assert.equal(edited.requests.length,3,'never resubmit a refreshed batch without review');
 confirm(edited);submit(edited);submit(edited);
 assert.equal(edited.requests.length,4,'double submit is blocked');
 const retry=batchPost(edited,3);
 assert.equal(retry.property_revision,5);
 assert.deepEqual(retry.rooms,first.rooms);
 assert.notEqual(retry.request_id,first.request_id);
 edited.resolve(3,{id:rid,revision:1,alreadySaved:false});await edited.settle();
 assert.deepEqual(edited.saved,[3]);edited.unmount();
 console.log('PASS revision conflict preserves three one-slot rooms, requires confirmation and sends once with the refreshed revision');

 const duplicate=batch();
 await conflict(duplicate,true);
 await batchCatalog(duplicate,2,5,['SUÍTE  02']);
 assert.equal(duplicate.find(n=>n.type==='input'&&n.props.maxLength===100)[1].props.value,'Suíte 02');
 assert.match(duplicate.words,/3 quartos · 6 vagas informadas/);
 confirm(duplicate);
 assert.ok(duplicate.button('Salvar 3 quartos').props.disabled);
 submit(duplicate);
 assert.equal(duplicate.requests.length,3,'new duplicate names must be fixed before submission');
 assert.deepEqual(duplicate.saved,[]);duplicate.unmount();
 console.log('PASS refreshed room names are checked against the preserved batch');

 const failed=batch();
 await conflict(failed);
 failed.reject(2,new Error('rede'));await failed.settle();
 assert.ok(failed.button('Atualizar cadastro'));
 const assertBlocked=batchForm=>{
  const button=batchForm.find(n=>n.type==='button'&&n.props.type==='submit')[0];
  assert.ok(!button||button.props.disabled);
  if(batchForm.find(n=>n.type==='form').length)submit(batchForm);
  assert.equal(batchForm.requests.filter(r=>r.init.method==='POST').length,1);
  assert.deepEqual(batchForm.saved,[]);
 };
 assertBlocked(failed);
 failed.button('Atualizar cadastro').props.onClick();failed.flush();
 readBatch(failed,3);
 failed.resolve(3,{error:'O imóvel foi arquivado. Reative-o antes de cadastrar quartos.'},409);
 await failed.settle();
 assertBlocked(failed);failed.unmount();
 const other=batch();
 await conflict(other);
 await batchCatalog(other,2,5,[],{id:rid});
 assertBlocked(other);other.unmount();
 const moved=batch();
 await conflict(moved);
 await batchCatalog(moved,2,5,[],{scope_version:1});
 assertBlocked(moved);assert.match(moved.words,/UF ou a obra mudou/);moved.unmount();
 console.log('PASS failed refresh, archived or mismatched property prevent stale batch submission');
})().catch(error=>{console.error(error);process.exitCode=1;});
