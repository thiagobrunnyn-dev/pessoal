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
 if(path.basename(name)==='occupancy.tsx')output+='\nexports.OccupancyEditor=OccupancyEditor;exports.OccupancySummary=OccupancySummary;';
 const req=id=>{if(id==='next/dynamic')return ()=>()=>null;if(id==='react')return {useState,useRef,useEffect,useId:()=>':checkin-date:',useCallback:(fn,deps)=>useMemo(()=>fn,deps),useMemo};if(id==='react/jsx-runtime')return {jsx,jsxs:jsx,Fragment:'#fragment'};if(id==='react-dom')return {createPortal:(child,target)=>jsx('#portal',{children:child,target})};if(id==='lucide-react')return new Proxy({},{get:(_,k)=>'icon-'+String(k)});if(id.endsWith('.css'))return {};if(id.startsWith('.')){let f=path.resolve(path.dirname(name),id);if(!path.extname(f))f+=fs.existsSync(f+'.tsx')?'.tsx':'.ts';return load(f);}return require(id);};
 const fetch=(url,init={})=>new Promise((resolve,reject)=>requests.push({url,init,resolve,reject}));
 new Function('require','module','exports','fetch','setTimeout','clearTimeout','document','confirm','window',output)(req,m,m.exports,fetch,fn=>{timers.set(++nextTimer,fn);return nextTimer;},id=>timers.delete(id),doc,()=>{confirmCalls++;return confirmResult;},{confirm:()=>{confirmCalls++;return confirmResult;},addEventListener(){},removeEventListener(){},requestAnimationFrame:fn=>fn()});return m.exports;}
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
 const report={scope:'Current OccupancyEditor TSX in a controlled hooks/events harness. This checks component logic, not browser layout, physical keyboard behavior or device rendering.',passed:reports.filter(x=>x.pass).length,failed:reports.filter(x=>!x.pass).length,tests:reports};fs.writeFileSync(require('node:os').tmpdir()+'/mobiliza-lodging-ui-report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:report.passed,failed:report.failed}));process.exitCode=report.failed?1:0;
})();
