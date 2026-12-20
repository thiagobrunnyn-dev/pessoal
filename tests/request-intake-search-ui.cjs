// Controlled hooks exercise request order, cancellation and query ownership, without a network.
const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const {harness,walk,words}=require('./request-hooks-harness.cjs');
const file='app/components/request-intake-inbox.tsx',results=[];
const start=props=>harness(file,{displayName:'Search QA',accessTitle:'Gestão QA',...props},'default');
const label=(h,text)=>h.find(n=>n.type==='label'&&words(n).startsWith(text))[0];
const control=(h,text)=>walk(label(h,text),n=>['input','select'].includes(n.type))[0];
function input(h,text,value){const node=control(h,text);assert.ok(node,text);node.props.onChange({target:{value,checked:value}});h.flush();}
const search=(h,value)=>input(h,'Buscar em todas as solicitações',value);
const query=(h,index)=>new URL(h.requests[index].url,'https://fixture.invalid').searchParams;
const row=(name,extra={})=>({id:'11111111-1111-4111-8111-111111111111',kind:'maintenance',protocol:'MAN-SEARCH-QA',status:'received',received_at:'2026-12-01T00:00:00.000Z',name,location:'Local QA',address:'Rua QA',responsible_name:'',assigned:false,...extra});
async function resolve(h,index,rows,next_cursor=null){h.resolve(index,{requests:rows,next_cursor});await h.settle();}
async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS',name);}catch(error){results.push({name,pass:false,error:error.stack});console.log('FAIL',name,error.message);}}
(async()=>{
 await test('initial inbox loads immediately, labels full search and enforces the input limit',async()=>{
  const h=start();assert.equal(h.requests.length,1);assert.equal(query(h,0).get('search'),'');assert.equal(control(h,'Buscar em todas as solicitações').props.maxLength,160);assert.equal(h.button('Limpar busca').props.type,'button');assert.equal(h.button('Limpar busca').props.disabled,true);assert.equal(h.requests[0].init.cache,'no-store');assert.equal(h.requests[0].init.credentials,'same-origin');h.unmount();
 });
 await test('rapid typing coalesces one 300 ms debounce and searches the server rather than loaded rows',async()=>{
  const h=start();await resolve(h,0,[row('Previously loaded')],'2026-01-01T00:00:00.000Z|11111111-1111-4111-8111-111111111111');
  search(h,'  jo');search(h,'  joao  ');assert.equal(h.requests.length,1);assert.equal(h.timerCount,1);assert.doesNotMatch(h.words,/Previously loaded/);assert.equal(h.button('Carregar anteriores'),undefined);assert.match(h.words,/Carregando/);
  h.timers();assert.equal(h.requests.length,2);assert.equal(query(h,1).get('search'),'joao');assert.equal(query(h,1).has('cursor'),false);
  await resolve(h,1,[row('João beyond first page')]);assert.match(h.words,/João beyond first page/);h.unmount();
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),delays=[];
  function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='setTimeout')delays.push(node.arguments[1]?.getText(source));ts.forEachChild(node,visit);}visit(source);assert.ok(delays.includes('300'),'the search debounce is 300 milliseconds');
 });
 await test('changing search aborts in-flight work before the debounce and ignores late success',async()=>{
  const h=start();search(h,'current');assert.equal(h.requests[0].init.signal.aborted,true);h.resolve(0,{requests:[row('STALE before timer')],next_cursor:'stale'});await h.settle();assert.doesNotMatch(h.words,/STALE/);assert.equal(h.requests.length,1);
  h.timers();await resolve(h,1,[row('Current server result')]);assert.match(h.words,/Current server result/);assert.equal(h.button('Carregar anteriores'),undefined);h.unmount();
 });
 await test('older search success and failure cannot replace newer rows, cursor or error',async()=>{
  const h=start();await resolve(h,0,[]);search(h,'older');h.timers();search(h,'newer');assert.equal(h.requests[1].init.signal.aborted,true);h.timers();
  await resolve(h,2,[row('NEWEST server result')]);await resolve(h,1,[row('STALE search result')],'old-cursor');assert.match(h.words,/NEWEST/);assert.doesNotMatch(h.words,/STALE/);assert.equal(h.button('Carregar anteriores'),undefined);
  search(h,'obsolete error');h.timers();search(h,'final');h.timers();await resolve(h,4,[row('FINAL result')]);h.reject(3,new Error('STALE ERROR'));await h.settle();assert.match(h.words,/FINAL result/);assert.doesNotMatch(h.words,/STALE ERROR/);assert.equal(h.find(n=>n.props.role==='alert').length,0);h.unmount();
 });
 await test('pagination retains search and filters and a late page cannot append after search changes',async()=>{
  const cursor='2026-01-01T00:00:00.000Z|11111111-1111-4111-8111-111111111111',h=start({initialKind:'purchase',initialStatus:'reviewing'});
  await resolve(h,0,[]);input(h,'Minha responsabilidade',true);await resolve(h,1,[]);search(h,'page query');h.timers();await resolve(h,2,[row('Page one',{kind:'purchase'})],cursor);
  h.button('Carregar anteriores').props.onClick();h.flush();assert.equal(query(h,3).get('cursor'),cursor);for(const [key,value]of Object.entries({search:'page query',kind:'purchase',status:'reviewing',mine:'1'}))assert.equal(query(h,3).get(key),value);
  search(h,'replacement');assert.equal(h.requests[3].init.signal.aborted,true);assert.equal(h.button('Carregar anteriores'),undefined);h.timers();await resolve(h,4,[row('Replacement')]);await resolve(h,3,[row('STALE appended page',{id:'22222222-2222-4222-8222-222222222222'})]);assert.match(h.words,/Replacement/);assert.doesNotMatch(h.words,/STALE|Page one/);h.unmount();
 });
 await test('changing kind, status or mine resets cursor and keeps the current search',async()=>{
  const h=start();await resolve(h,0,[]);search(h,'same search');h.timers();await resolve(h,1,[row('Before filter')],'old-cursor');
  for(const [label,value,key,expected]of [['Tipo','purchase','kind','purchase'],['Situação','reviewing','status','reviewing'],['Minha responsabilidade',true,'mine','1']]){
   const before=h.requests.length;input(h,label,value);assert.equal(h.requests.length,before+1);assert.equal(query(h,before).get(key),expected);assert.equal(query(h,before).get('search'),'same search');assert.equal(query(h,before).has('cursor'),false);assert.equal(h.button('Carregar anteriores'),undefined);await resolve(h,before,[],'another-cursor');
  }h.unmount();
 });
 await test('dashboard parameters preserve scope but cannot override inbox-owned filters/search/cursor',async()=>{
  const property='33333333-3333-4333-8333-333333333333',h=start({initialKind:'purchase',initialStatus:'reviewing',overviewQuery:'overview=1&state_code=PA&property_id='+property+'&alert=due_today&kind=maintenance&status=closed&mine=1&search=hidden&cursor=hidden&id=hidden'});
  let q=query(h,0);for(const [key,value]of Object.entries({overview:'1',state_code:'PA',property_id:property,alert:'due_today',kind:'purchase',status:'reviewing',mine:'0',search:''}))assert.equal(q.get(key),value);assert.equal(q.has('cursor'),false);assert.equal(q.has('id'),false);
  await resolve(h,0,[]);search(h,'explicit');h.timers();assert.equal(query(h,1).get('search'),'explicit');await resolve(h,1,[]);
  h.setProps({overviewQuery:'overview=1&state_code=PA&state_code=MG'});q=query(h,2);assert.deepEqual(q.getAll('state_code'),['PA','MG'],'duplicate scope filters reach server validation instead of silently broadening');assert.equal(q.get('search'),'explicit');h.unmount();
 });
 await test('unassigned keeps search and filters, resets pagination and excludes the mine filter',async()=>{
  const h=start({initialKind:'purchase',initialStatus:'reviewing'});
  await resolve(h,0,[]);search(h,'unassigned search');h.timers();await resolve(h,1,[row('Before responsibility filter')],'stale-cursor');
  input(h,'Sem responsável',true);
  for(const [key,value]of Object.entries({search:'unassigned search',kind:'purchase',status:'reviewing',mine:'0',unassigned:'1'}))assert.equal(query(h,2).get(key),value);
  assert.equal(query(h,2).has('cursor'),false);assert.equal(h.button('Carregar anteriores'),undefined);
  await resolve(h,2,[row('Unassigned result')],'new-cursor');
  h.button('Carregar anteriores').props.onClick();h.flush();assert.equal(query(h,3).get('unassigned'),'1');assert.equal(query(h,3).get('cursor'),'new-cursor');
  input(h,'Minha responsabilidade',true);assert.equal(control(h,'Sem responsável').props.checked,false);
  assert.equal(query(h,4).get('mine'),'1');assert.equal(query(h,4).has('unassigned'),false);assert.equal(query(h,4).has('cursor'),false);h.unmount();
 });
 await test('clear cancels the pending search, preserves other filters and requests an empty search',async()=>{
  const h=start({initialKind:'purchase'});await resolve(h,0,[]);search(h,'erase me');h.button('Limpar busca').props.onClick();h.flush();assert.equal(control(h,'Buscar em todas as solicitações').props.value,'');assert.equal(h.button('Limpar busca').props.disabled,true);assert.equal(h.requests.length,1);h.timers();assert.equal(h.requests.length,2);assert.equal(query(h,1).get('search'),'');assert.equal(query(h,1).get('kind'),'purchase');await resolve(h,1,[]);h.unmount();
 });
 await test('current search errors permit retry and do not display old-query rows',async()=>{
  const h=start();await resolve(h,0,[row('Old result')]);search(h,'fails');h.timers();h.reject(1,new Error('Search unavailable QA'));await h.settle();assert.match(h.words,/Search unavailable QA/);assert.doesNotMatch(h.words,/Old result/);assert.equal(h.button('Atualizar').props.disabled,false);
  h.button('Atualizar').props.onClick();h.flush();assert.equal(query(h,2).get('search'),'fails');await resolve(h,2,[row('Retried result')]);assert.match(h.words,/Retried result/);h.unmount();
 });
 await test('detail mode remains immediate and sends only its request id',async()=>{
  const id='44444444-4444-4444-8444-444444444444',h=start({initialId:id,overviewQuery:'search=ignored&cursor=ignored'});assert.equal(h.requests.length,1);assert.deepEqual([...query(h,0)],[['id',id]]);assert.equal(control(h,'Buscar em todas as solicitações'),undefined);h.unmount();
 });
 await test('unmount clears queued debounce and aborts requests without starting more work',async()=>{
  const h=start();await resolve(h,0,[]);search(h,'unmounted');assert.equal(h.timerCount,1);h.unmount();assert.equal(h.timerCount,0);h.timers();assert.equal(h.requests.length,1);
  const inflight=start();inflight.unmount();assert.equal(inflight.requests[0].init.signal.aborted,true);await resolve(inflight,0,[row('STALE unmounted')]);assert.doesNotMatch(inflight.words,/STALE unmounted/);
 });
 console.log(JSON.stringify({passed:results.filter(x=>x.pass).length,failed:results.filter(x=>!x.pass).length}));if(results.some(x=>!x.pass)){console.error(results.filter(x=>!x.pass));process.exitCode=1;}
})().catch(error=>{console.error(error);process.exitCode=1;});
