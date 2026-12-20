// Controlled hooks, network and clock for the real client TSX. No production calls.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
const client='app/configuracoes/saude/health-dashboard.tsx';
const words=node=>Array.isArray(node)?node.map(words).join(' '):node&&typeof node==='object'?words(node.props?.children):typeof node==='number'||typeof node==='string'?String(node):'';
function walk(node,test,out=[]){if(Array.isArray(node))node.forEach(child=>walk(child,test,out));else if(node&&typeof node==='object'&&node.props){if(test(node))out.push(node);walk(node.props.children,test,out);}return out;}
function compile(file){return ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;}
function fixture({file=client,exportName='default',props={},ignoreAbort=false,initialVisibility='visible'}={}){
  let hooks=[],index=0,dirty=true,tree,component,disposed=false,clock=0,nextTimer=0;
  const effects=[],requests=[],timers=new Map(),listeners=new Map();
  const document={visibilityState:initialVisibility,addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},removeEventListener(name,fn){listeners.get(name)?.delete(fn);}};
  const useState=initial=>{const i=index++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};return [hooks[i].value,value=>{if(disposed)throw Error('State changed after unmount');const next=typeof value==='function'?value(hooks[i].value):value;if(!Object.is(next,hooks[i].value)){hooks[i].value=next;dirty=true;}}];};
  const useRef=initial=>{const i=index++;if(!(i in hooks))hooks[i]={current:initial};return hooks[i];};
  const useEffect=(effect,deps)=>{const i=index++,old=hooks[i];if(!old||deps.some((value,n)=>!Object.is(value,old.deps[n]))){hooks[i]={deps,effect,cleanup:old?.cleanup};effects.push(()=>{hooks[i].cleanup?.();hooks[i].cleanup=effect();});}};
  const jsx=(type,props,key)=>typeof type==='function'?type({...props,key}):{type,props:props||{},key};
  const module={exports:{}};
  const requireClient=name=>{if(name==='react')return {useState,useRef,useEffect};if(name==='react/jsx-runtime')return {jsx,jsxs:jsx,Fragment:'fragment'};if(name==='lucide-react')return new Proxy({},{get:(_,key)=>'icon-'+String(key)});if(name==='../../components/metric-chart')return 'metric-chart';if(name.endsWith('.css'))return {};throw Error('Unexpected runtime dependency: '+name);};
  const fetch=(url,init)=>new Promise((resolve,reject)=>{const request={url,init,resolve,reject};requests.push(request);if(!ignoreAbort)init.signal?.addEventListener('abort',()=>reject(new DOMException('Synthetic abort','AbortError')),{once:true});});
  const setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,at:clock+ms});return id;};
  const clearTimeout=id=>timers.delete(id);
  new Function('require','module','exports','fetch','setTimeout','clearTimeout','document',compile(file))(requireClient,module,module.exports,fetch,setTimeout,clearTimeout,document);
  component=module.exports[exportName];
  function flush(){if(disposed)return;let guard=0;while(dirty){assert.ok(guard++<25,'finite renders');dirty=false;index=0;tree=component(props);const run=effects.splice(0);run.forEach(fn=>fn());}return tree;}
  async function settle(){await new Promise(resolve=>setImmediate(resolve));flush();}
  flush();
  return {requests,document,listeners,get tree(){return tree;},get text(){return words(tree);},find:test=>walk(tree,test),button:text=>walk(tree,n=>n.type==='button'&&words(n).trim()===text)[0],flush,settle,
    async reply(n,value,status=200){requests[n].resolve({ok:status>=200&&status<300,status,json:async()=>value});await settle();},
    async reject(n,error=Error('RAW_PROVIDER_SECRET')){requests[n].reject(error);await settle();},
    async advance(ms){const end=clock+ms;let guard=0;for(;;){const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;assert.ok(guard++<30,'bounded timer loop');clock=due[1].at;timers.delete(due[0]);due[1].fn();await settle();}clock=end;},
    visibility(value){document.visibilityState=value;for(const fn of listeners.get('visibilitychange')||[])fn();flush();},
    replayEffects(){for(const hook of hooks)if(hook?.effect){hook.cleanup?.();hook.cleanup=hook.effect();}flush();},
    unmount(){hooks.forEach(hook=>hook?.cleanup?.());disposed=true;},
    get timerCount(){return timers.size;},
  };
}
const at='2026-12-05T12:15:30.000Z';
function queue(key='requests',extra={}){return {key,label:'PRIVATE_LABEL_NOT_FOR_DISPLAY',source:'d1',state:'confirmed',counts:{queued:0,sending:0,sent:0,failed:0,cancelled:0,total:0},oldest_pending_at:null,last_success_at:null,errors_24h:0,...extra};}
function report(extra={}){return {checked_at:at,checks:{delivery:{checked_at:at,n8n:'reachable',whatsapp:'connected',session_status:'WORKING',message:'PRIVATE_PROVIDER_MESSAGE'}},queues:[queue()],routes:[{key:'events',path:'PRIVATE_PROVIDER_URL',last_attempt_at:null,last_ok_at:null,last_failure_at:null,last_http_status:null}],failures:{last24h:0,recent:[]},...extra};}
const results=[];
async function test(name,run){try{await run();results.push(true);console.log('PASS',name);}catch(error){results.push(false);console.error('FAIL',name,error.stack);}}
(async()=>{
  await test('page requires administrator before rendering and nested route keeps the common frame',async()=>{
    const source=fs.readFileSync(path.join(root,'app/configuracoes/saude/page.tsx'),'utf8');
    assert.match(source,/await requireAdministrator\('\/configuracoes\/saude'\)/);
    const calls=[],gateError=Error('denied');let denied=false;
    const module={exports:{}};const jsx=(type,props)=>({type,props});
    const req=id=>id.includes('app-access')?{requireAdministrator:async target=>{calls.push(target);if(denied)throw gateError;}}:id==='react/jsx-runtime'?{jsx,jsxs:jsx}:{default:'HEALTH_CLIENT'};
    new Function('require','module','exports',compile('app/configuracoes/saude/page.tsx'))(req,module,module.exports);
    await module.exports.default();assert.deepEqual(calls,['/configuracoes/saude']);denied=true;await assert.rejects(module.exports.default(),error=>error===gateError);
    assert.match(fs.readFileSync(path.join(root,'app/configuracoes/layout.tsx'),'utf8'),/frame-layout/);
  });
  await test('admin links hide health from non-administrators and keep the production menu intact',()=>{
    const admin=fixture({file:'app/components/admin-menu.tsx',exportName:'AdminMenuLinks',props:{canManageAccess:true,canManageCatalog:false,compact:true}});
    assert.equal(admin.find(n=>n.type==='a'&&n.props.href==='/configuracoes/saude').length,1);assert.match(admin.text,/Saúde das integrações/);admin.unmount();
    const other=fixture({file:'app/components/admin-menu.tsx',exportName:'AdminMenuLinks',props:{canManageAccess:false,canManageCatalog:false,compact:true}});
    assert.equal(other.find(n=>n.type==='a'&&n.props.href==='/configuracoes/saude').length,0);other.unmount();
  });
  await test('initial consultation uses GET only, honest loading and confirmed zero with Belem time',async()=>{
    const h=fixture();assert.equal(h.requests.length,1);const request=h.requests[0];
    assert.equal(request.url,'/api/integration-health');assert.equal(request.init.method,'GET');assert.equal(request.init.cache,'no-store');assert.equal(request.init.credentials,'same-origin');assert.ok(request.init.signal instanceof AbortSignal);assert.equal(request.init.body,undefined);
    assert.match(h.text,/Consultando conexões/);assert.equal(h.find(n=>n.type==='main')[0].props['aria-busy'],true);
    await h.reply(0,report());assert.match(h.text,/Conectado/);assert.match(h.text,/Acessível/);assert.match(h.text,/Sem histórico/);assert.match(h.text,/Sem pendência/);assert.match(h.text,/09:15:30/);
    const numbers=h.find(n=>n.type==='dd').map(words);assert.ok(numbers.includes('0'));assert.doesNotMatch(h.text,/PRIVATE_/);
    assert.match(h.text,/ausência de falhas não comprova/);h.unmount();
  });
  await test('disconnected WhatsApp is separate from reachable n8n and real empty queues',async()=>{
    const h=fixture();const value=report();value.checks.delivery.whatsapp='disconnected';await h.reply(0,value);
    assert.match(h.text,/Desconectado/);assert.match(h.text,/Acessível/);assert.equal(h.find(n=>n.props['data-tone']==='error').length,1);
    assert.ok(h.find(n=>n.type==='dd').some(n=>words(n)==='0'));h.unmount();
  });
  await test('unconfigured bridge and unavailable histories never become zero or a successful queue',async()=>{
    const h=fixture(),value=report({queues:[queue('omie',{state:'unavailable',counts:{queued:null,sending:null,error:null,review_required:null,total:null},errors_24h:null})],failures:{last24h:null,recent:[]}});
    value.checks.delivery={checked_at:at,n8n:'not_configured',whatsapp:'unknown',session_status:null,message:'PRIVATE_ENV_NAME'};
    await h.reply(0,value);assert.match(h.text,/Não configurada/);assert.match(h.text,/Sem confirmação/);assert.equal(h.find(n=>n.props['data-tone']==='good').length,0);
    assert.ok(!h.find(n=>n.type==='dd').some(n=>words(n)==='0'));assert.doesNotMatch(h.text,/Nenhuma falha recente|PRIVATE_/);h.unmount();
  });
  await test('pending age, financial review and recent failures use metadata without raw identifiers',async()=>{
    const h=fixture(),value=report({queues:[queue('omie',{counts:{queued:2,sending:1,done:4,failed:1,uncertain:1,review_required:1,total:9},oldest_pending_at:'2026-12-04T12:15:30.000Z',last_success_at:'2026-12-05T11:00:00.000Z',errors_24h:null})],failures:{last24h:1,recent:[{workflow_id:'PRIVATE_WORKFLOW',workflow_label:'Omie · Compras e catálogos',execution_id:'PRIVATE_EXECUTION',event_type:'trigger_failed',occurred_at:at,received_at:at}]}});
    value.routes[0]={...value.routes[0],last_attempt_at:at,last_ok_at:'2026-12-05T11:00:00.000Z',last_failure_at:at,last_http_status:503};
    await h.reply(0,value);assert.match(h.text,/Precisa de atenção/);assert.match(h.text,/Há 1 dia/);assert.match(h.text,/A revisar/);assert.match(h.text,/rateio concluído/);assert.match(h.text,/Falha ao iniciar fluxo/);assert.match(h.text,/Omie · Compras e catálogos/);assert.match(h.text,/Pendências de falha · 24 h/);assert.match(h.text,/não é um histórico completo/);assert.doesNotMatch(h.text,/PRIVATE_/);h.unmount();
  });
  await test('recent events accept only verified public workflow labels and never render unexpected labels',async()=>{
    const h=fixture();await h.reply(0,report({failures:{last24h:1,recent:[{workflow_id:'PRIVATE_WORKFLOW',workflow_label:'PRIVATE_PROVIDER_PAYLOAD',execution_id:'PRIVATE_EXECUTION',event_type:'workflow_failed',occurred_at:at,received_at:at}]}}));
    assert.match(h.text,/Fluxo de integração/);assert.match(h.text,/Falha de execução/);assert.doesNotMatch(h.text,/PRIVATE_/);h.unmount();
  });
  await test('positive pending count with missing timestamp is unconfirmed instead of no pending',async()=>{
    const h=fixture();await h.reply(0,report({queues:[queue('analysis',{counts:{pending:1,analyzed:0,total:1},errors_24h:null})]}));
    const dates=h.find(n=>n.type==='dl'&&n.props.className==='health-dates')[0];assert.match(words(dates),/Pendência mais antiga Sem confirmação/);assert.doesNotMatch(words(dates),/Sem pendência/);h.unmount();
  });
  await test('401 and 403 clear prior data, stop polling and ignore arbitrary server errors',async()=>{
    for(const status of [401,403]){const h=fixture();await h.reply(0,report());h.button('Atualizar consulta').props.onClick();h.flush();await h.reply(1,{error:'PRIVATE_AUTH_ERROR'},status);
      assert.equal(h.find(n=>n.props.role==='alert').length,1);assert.doesNotMatch(h.text,/PRIVATE_|Acessível/);assert.match(h.text,status===401?/sessão terminou/:/somente para administradores/);assert.match(h.text,/interrompida por acesso/);
      await h.advance(180000);assert.equal(h.requests.length,2);h.unmount();}
  });
  await test('automatic refresh runs at sixty seconds and manual clicks cannot overlap a request',async()=>{
    const h=fixture();await h.reply(0,report());await h.advance(59999);assert.equal(h.requests.length,1);await h.advance(1);assert.equal(h.requests.length,2);
    const button=h.button('Consultando…');assert.equal(button.props.disabled,true);button.props.onClick();button.props.onClick();h.flush();assert.equal(h.requests.length,2);
    await h.reply(1,report());h.button('Atualizar consulta').props.onClick();h.flush();assert.equal(h.requests.length,3);await h.reply(2,report());h.unmount();
    assert.ok(h.requests.every(r=>r.init.method==='GET'&&r.init.body===undefined));
  });
  await test('hidden screen aborts, pauses polling and ignores an old response after resuming',async()=>{
    const h=fixture({ignoreAbort:true});h.visibility('hidden');assert.equal(h.requests[0].init.signal.aborted,true);assert.match(h.text,/automática pausada/);await h.advance(180000);assert.equal(h.requests.length,1);
    h.visibility('visible');assert.equal(h.requests.length,2);await h.reply(1,report());const stale=report();stale.checks.delivery.whatsapp='disconnected';await h.reply(0,stale);
    assert.match(h.text,/Conectado/);assert.doesNotMatch(h.text,/Desconectado/);h.unmount();assert.equal(h.listeners.get('visibilitychange').size,0);await h.advance(180000);assert.equal(h.requests.length,2);
  });
  await test('mounting in a hidden tab waits without claiming to be loading',async()=>{
    const h=fixture({initialVisibility:'hidden'});assert.equal(h.requests.length,0);assert.equal(h.find(n=>n.type==='main')[0].props['aria-busy'],false);assert.match(h.text,/automática pausada/);await h.advance(180000);assert.equal(h.requests.length,0);
    h.visibility('visible');assert.equal(h.requests.length,1);await h.reply(0,report());assert.match(h.text,/Conectado/);h.unmount();
  });
  await test('timeout and network errors only retry consultation and never expose raw error text',async()=>{
    const h=fixture();await h.advance(25000);assert.equal(h.requests[0].init.signal.aborted,true);assert.match(h.text,/Não foi possível confirmar/);assert.doesNotMatch(h.text,/RAW_|PRIVATE_/);
    h.button('Tentar consultar novamente').props.onClick();h.flush();assert.equal(h.requests.length,2);await h.reject(1);assert.match(h.text,/Não foi possível confirmar/);await h.advance(60000);assert.equal(h.requests.length,3);await h.reply(2,report());assert.equal(h.find(n=>n.props.role==='alert').length,0);h.unmount();
  });
  await test('Strict Mode cleanup and unmount cannot apply abandoned responses',async()=>{
    const h=fixture({ignoreAbort:true});h.replayEffects();assert.equal(h.requests.length,2);assert.equal(h.requests[0].init.signal.aborted,true);await h.reply(1,report());await h.reply(0,{error:'PRIVATE_STALE'},503);assert.doesNotMatch(h.text,/Não foi possível confirmar|PRIVATE_/);
    h.button('Atualizar consulta').props.onClick();h.flush();h.unmount();assert.equal(h.requests[2].init.signal.aborted,true);await h.reply(2,report());
  });
  await test('malformed report fails closed, with type-only server import and themed accessible print styles',async()=>{
    const h=fixture();await h.reply(0,report({queues:[queue('requests',{counts:{queued:'PRIVATE_NUMBER'}})]}));assert.match(h.text,/Não foi possível confirmar/);assert.doesNotMatch(h.text,/PRIVATE_NUMBER/);h.unmount();
    const js=compile(client);assert.doesNotMatch(js,/require\([^)]*integration-health-model/);assert.doesNotMatch(js,/localStorage|console\.(?:log|error)|innerHTML/);
    const css=fs.readFileSync(path.join(root,'app/configuracoes/saude/health-dashboard.css'),'utf8');assert.match(css,/var\(--hub-surface/);assert.match(css,/@media print/);assert.match(css,/--hub-surface:#fff/);assert.match(css,/:focus-visible/);assert.match(css,/@media\(max-width:480px\)/);
    assert.doesNotMatch(fs.readFileSync(path.join(root,client),'utf8'),/method:\s*['"](?:POST|PUT|PATCH|DELETE)/);
  });
  console.log(JSON.stringify({passed:results.filter(Boolean).length,total:results.length}));if(results.some(pass=>!pass))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
