'use client';
import MetricChart from '../../components/metric-chart';

import {useEffect,useRef,useState} from 'react';
import {Activity,ArrowLeft,Clock3,Database,RefreshCw,ShieldCheck,TriangleAlert,Wifi} from 'lucide-react';
import type {IntegrationHealthReport,IntegrationHealthQueue,IntegrationHealthRoute} from '../../../lib/integration-health-model';
import './health-dashboard.css';

const REFRESH_MS=60_000;
const QUERY_TIMEOUT_MS=25_000;
const dateTime=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Belem',dateStyle:'short',timeStyle:'medium'});
const queueLabels:Record<IntegrationHealthQueue['key'],string>={requests:'Avisos de solicitações',groups:'Envios para grupos',analysis:'Análise de mensagens',omie:'Omie',laundry:'Lavanderia',legacy_requests:'Solicitações anteriores'};
const routeLabels:Record<IntegrationHealthRoute['key'],string>={events:'Recebimento do WhatsApp',groups:'Envios para grupos',requests:'Avisos de solicitações',health:'Monitoramento do n8n',omie:'Processamento Omie',laundry:'Avisos da lavanderia'};
const countLabels:Record<string,string>={queued:'Na fila',pending:'Pendentes',sending:'Em envio',processing:'Em análise',running:'Em processamento',failed:'Com falha',error:'Com erro',uncertain:'Sem confirmação',review_required:'A revisar',sent:'Enviados',done:'Concluídos',analyzed:'Analisados',unprocessed:'A analisar',blocked:'Bloqueados',cancelled:'Cancelados',total:'Registros'};
const orderedCounts=Object.keys(countLabels);
const workflowLabels=new Set(['Solicitações · Fila automática','Omie · Compras e catálogos','Solicitações · Atendimento WhatsApp','WhatsApp · Captura para o CRM','WhatsApp · Central manual','Solicitações · Convites e PDFs','ROL digital · Fila automática','ROL digital · WhatsApp']);
type Tone='good'|'warn'|'error'|'neutral';

function stamp(value:string|null,fallback='Sem histórico'){
  if(!value||!Number.isFinite(Date.parse(value)))return fallback;
  return <time dateTime={value}>{dateTime.format(new Date(value))}</time>;
}
function age(value:string|null,checkedAt:string){
  if(!value)return 'Sem pendência';
  const seconds=Math.max(0,Math.floor((Date.parse(checkedAt)-Date.parse(value))/1000));
  if(!Number.isFinite(seconds))return 'Sem confirmação';
  if(seconds<60)return 'Há menos de 1 min';
  if(seconds<3600)return `Há ${Math.floor(seconds/60)} min`;
  if(seconds<86400)return `Há ${Math.floor(seconds/3600)} h`;
  return `Há ${Math.floor(seconds/86400)} dia(s)`;
}
function Status({label,tone='neutral'}:{label:string;tone?:Tone}){return <span className="health-status" data-tone={tone}>{label}</span>;}
function Count({label,value}:{label:string;value:number|null}){return <div><dt>{label}</dt><dd className={value===null?'health-unknown':undefined}>{value===null?'Sem confirmação':value.toLocaleString('pt-BR')}</dd></div>;}

// Validate only the redacted monitoring contract. Never render arbitrary response fields,
// provider errors, workflow identifiers, phone numbers or message payloads.
function isHealthReport(input:unknown):input is IntegrationHealthReport{
  if(!input||typeof input!=='object')return false;
  const r=input as IntegrationHealthReport;
  const date=(v:unknown)=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v));
  const count=(v:unknown)=>v===null||typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
  if(typeof r.checked_at!=='string'||!date(r.checked_at)||!r.checks?.delivery||!['reachable','unreachable','not_configured','unknown'].includes(r.checks.delivery.n8n)||!['connected','disconnected','unknown'].includes(r.checks.delivery.whatsapp)||!date(r.checks.delivery.checked_at))return false;
  if(!Array.isArray(r.queues)||r.queues.length>12||!r.queues.every(q=>q&&Object.hasOwn(queueLabels,q.key)&&['confirmed','unavailable'].includes(q.state)&&q.counts&&typeof q.counts==='object'&&!Array.isArray(q.counts)&&Object.values(q.counts).every(count)&&date(q.oldest_pending_at)&&date(q.last_success_at)&&count(q.errors_24h)))return false;
  if(!Array.isArray(r.routes)||r.routes.length>12||!r.routes.every(q=>q&&Object.hasOwn(routeLabels,q.key)&&date(q.last_attempt_at)&&date(q.last_ok_at)&&date(q.last_failure_at)&&count(q.last_http_status)))return false;
  return !!r.failures&&count(r.failures.last24h)&&Array.isArray(r.failures.recent)&&r.failures.recent.length<=100&&r.failures.recent.every(e=>e&&['workflow_failed','trigger_failed'].includes(e.event_type)&&typeof e.workflow_label==='string'&&e.workflow_label.length<=120&&typeof e.occurred_at==='string'&&date(e.occurred_at));
}

function queueNeedsAttention(queue:IntegrationHealthQueue){
  return queue.state==='confirmed'&&['failed','error','uncertain','review_required','blocked'].some(k=>(queue.counts[k]??0)>0);
}

function HealthCharts({queues,routes}:Pick<IntegrationHealthReport,'queues'|'routes'>){
  if(!queues.length&&!routes.length)return null;
  const attention=queues.filter(queueNeedsAttention).length;
  const unavailable=queues.filter(queue=>queue.state!=='confirmed').length;
  const latest=routes.filter(route=>route.last_attempt_at&&route.last_http_status!==null);
  const successful=latest.filter(({last_http_status:code})=>code!==null&&code>=200&&code<300).length;
  return <div className="op-chart-grid">
    {queues.length>0&&<MetricChart title="Situação das filas" totalLabel="Filas" variant="ring"
      caption="Cada fila conta uma vez, mesmo com vários alertas."
      parts={[
        {label:'Precisam de atenção',value:attention,tone:'orange'},
        {label:'Consultadas sem alerta',value:queues.length-unavailable-attention,tone:'teal'},
        {label:'Sem confirmação',value:unavailable,tone:'slate'},
      ]}/>}
    {routes.length>0&&<MetricChart title="Última resposta por fluxo" totalLabel="Fluxos" variant="bars"
      caption="Resultado HTTP da última tentativa registrada em cada fluxo."
      parts={[
        {label:'Sucesso',value:successful,tone:'teal'},
        {label:'Falha',value:latest.length-successful,tone:'red'},
        {label:'Sem confirmação',value:routes.length-latest.length,tone:'slate'},
      ]}/>}
  </div>;
}

function QueueCard({queue,checkedAt}:{queue:IntegrationHealthQueue;checkedAt:string}){
  const confirmed=queue.state==='confirmed';
  const counts=orderedCounts.filter(key=>Object.hasOwn(queue.counts,key));
  const trouble=queueNeedsAttention(queue);
  const pending=counts.filter(key=>['queued','pending','unprocessed','sending','processing','running'].includes(key));
  const noPending=pending.length>0&&pending.every(key=>queue.counts[key]===0);
  return <article className="health-queue"><div className="health-queue-head"><h3>{queueLabels[queue.key]}</h3><Status label={!confirmed?'Sem confirmação':trouble?'Precisa de atenção':'Consulta confirmada'} tone={!confirmed?'neutral':trouble?'warn':'good'}/></div>
    <dl className="health-counts">{counts.length?counts.map(key=><Count key={key} label={key==='total'&&queue.key==='omie'?'Tarefas':countLabels[key]} value={confirmed?queue.counts[key]:null}/>):<Count label="Pendências" value={null}/>}</dl>
    <dl className="health-dates"><div><dt>Pendência mais antiga</dt><dd>{!confirmed?'Sem confirmação':queue.oldest_pending_at?age(queue.oldest_pending_at,checkedAt):noPending?'Sem pendência':'Sem confirmação'}{confirmed&&queue.oldest_pending_at&&<><br/>{stamp(queue.oldest_pending_at)}</>}</dd></div><div><dt>Último resultado confirmado</dt><dd>{confirmed?stamp(queue.last_success_at):'Sem confirmação'}</dd></div><div><dt>Pendências de falha · 24 h</dt><dd>{confirmed&&queue.errors_24h!==null?queue.errors_24h.toLocaleString('pt-BR'):'Sem confirmação'}</dd></div></dl>
    <p className="health-queue-note">Falhas ainda pendentes e atualizadas nas últimas 24 horas; este indicador não é um histórico completo de erros.</p>
    {queue.key==='omie'&&<p className="health-queue-note">“A revisar” conta apurações financeiras, separadas do total de tarefas. Resultados em revisão não representam um rateio concluído.</p>}
  </article>;
}

function Cycles({routes}:{routes:IntegrationHealthRoute[]}){
  return <section aria-labelledby="health-cycles"><div className="health-section-heading"><h2 id="health-cycles">Últimos ciclos</h2><p>Horários do Pará · America/Belem</p></div><div className="health-events"><table><thead><tr><th scope="col">Fluxo</th><th scope="col">Última tentativa</th><th scope="col">Último ciclo OK</th><th scope="col">Última falha</th></tr></thead><tbody>{routes.map(route=><tr key={route.key}><th scope="row">{routeLabels[route.key]}</th><td>{stamp(route.last_attempt_at)}</td><td>{stamp(route.last_ok_at)}</td><td>{stamp(route.last_failure_at)}</td></tr>)}</tbody></table>{!routes.length&&<p className="health-empty">Sem histórico de ciclos registrado.</p>}</div></section>;
}

function Report({report}:{report:IntegrationHealthReport}){
  const {delivery}=report.checks;
  const whatsapp=delivery.whatsapp==='connected'?['Conectado','good']:delivery.whatsapp==='disconnected'?['Desconectado','error']:['Sem confirmação','neutral'];
  const bridge=delivery.n8n==='reachable'?['Acessível','good']:delivery.n8n==='unreachable'?['Indisponível','error']:delivery.n8n==='not_configured'?['Não configurada','warn']:['Sem confirmação','neutral'];
  const count=report.failures.last24h;
  return <><div className="health-context"><span><Clock3 size={15}/>Verificado em {stamp(report.checked_at,'Sem confirmação')}</span><span>Horário do Pará · America/Belem</span><span><ShieldCheck size={15}/>Somente acompanhamento</span></div>
    <div className="health-summary"><article className="health-summary-card"><div className="health-card-top"><span className="health-icon"><Wifi size={21}/></span><Status label={whatsapp[0]} tone={whatsapp[1] as Tone}/></div><h2>WhatsApp</h2><p className="health-summary-value">{whatsapp[0]}</p><p>{delivery.whatsapp==='connected'?'Sessão conferida pela ponte de entrega.':delivery.whatsapp==='disconnected'?'A conexão precisa ser conferida antes dos próximos envios.':'A consulta não confirmou o estado da sessão.'}</p></article>
      <article className="health-summary-card"><div className="health-card-top"><span className="health-icon"><Activity size={21}/></span><Status label={bridge[0]} tone={bridge[1] as Tone}/></div><h2>Ponte n8n</h2><p className="health-summary-value">{bridge[0]}</p><p>{delivery.n8n==='reachable'?'A ponte respondeu à verificação sem enviar mensagens.':delivery.n8n==='not_configured'?'A configuração necessária para a consulta não está disponível.':'Não foi possível confirmar a comunicação com a ponte.'}</p></article>
      <article className="health-summary-card"><div className="health-card-top"><span className="health-icon"><Database size={21}/></span><Status label={count===null?'Sem confirmação':count>0?'Falhas registradas':'Consulta confirmada'} tone={count===null?'neutral':count>0?'warn':'good'}/></div><h2>Falhas do n8n · 24 horas</h2><p className="health-summary-value">{count===null?'Sem confirmação':count.toLocaleString('pt-BR')}</p><p>{count===null?'O histórico de falhas não pôde ser consultado.':'Eventos registrados pelo monitoramento. A ausência de falhas não comprova a execução dos fluxos.'}</p></article></div>
    <HealthCharts queues={report.queues} routes={report.routes}/>
    <section aria-labelledby="health-queues"><div className="health-section-heading"><h2 id="health-queues">Filas da operação</h2><p>As contagens não alteram os registros.</p></div><div className="health-queues">{report.queues.map(queue=><QueueCard key={queue.key} queue={queue} checkedAt={report.checked_at}/>)}</div>{!report.queues.length&&<p className="health-loading">As filas ainda não foram confirmadas.</p>}</section>
    <Cycles routes={report.routes}/>
    <section aria-labelledby="health-recent" style={{marginTop:28}}><div className="health-section-heading"><h2 id="health-recent">Falhas recentes</h2><p>Metadados de execução, sem conteúdo das mensagens.</p></div><div className="health-events">{report.failures.recent.length?<table><thead><tr><th scope="col">Ocorrência</th><th scope="col">Fluxo</th><th scope="col">Evento</th></tr></thead><tbody>{report.failures.recent.map((event,index)=><tr key={event.occurred_at+'-'+index}><td>{stamp(event.occurred_at)}</td><td>{workflowLabels.has(event.workflow_label)?event.workflow_label:'Fluxo de integração'}</td><td>{event.event_type==='trigger_failed'?'Falha ao iniciar fluxo':'Falha de execução'}</td></tr>)}</tbody></table>:<p className="health-empty">{count===null?'Sem confirmação do histórico de falhas.':'Nenhuma falha recente registrada neste histórico.'}</p>}</div></section>
  </>;
}

export default function HealthDashboard(){
  const [report,setReport]=useState<IntegrationHealthReport|null>(null);
  const [loading,setLoading]=useState(true),[paused,setPaused]=useState(false),[error,setError]=useState<number|null>(null);
  const refresh=useRef<()=>void>(()=>{});
  useEffect(()=>{
    let active=true,sequence=0,inFlight=false,pollAllowed=true;
    let controller:AbortController|null=null,timer:ReturnType<typeof setTimeout>|null=null;
    const visible=()=>document.visibilityState!=='hidden';
    const clearTimer=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
    const schedule=()=>{clearTimer();if(active&&visible()&&pollAllowed)timer=setTimeout(()=>void load(),REFRESH_MS);};
    async function load(){
      if(!active||inFlight||!visible())return;
      clearTimer();inFlight=true;const current=++sequence,requestController=new AbortController();controller=requestController;
      setLoading(true);
      const timeout=setTimeout(()=>requestController.abort(),QUERY_TIMEOUT_MS);
      try{
        const response=await fetch('/api/integration-health',{method:'GET',credentials:'same-origin',cache:'no-store',signal:requestController.signal,headers:{Accept:'application/json'}});
        if(!active||current!==sequence||requestController.signal.aborted)return;
        if(!response.ok){if(response.status===401||response.status===403)pollAllowed=false;setReport(null);setError(response.status);return;}
        const value:unknown=await response.json();
        if(!active||current!==sequence||requestController.signal.aborted)return;
        if(!isHealthReport(value))throw new Error('Invalid health contract');
        setReport(value);setError(null);
      }catch{
        if(active&&current===sequence){setReport(null);setError(503);}
      }finally{
        clearTimeout(timeout);
        if(active&&current===sequence){inFlight=false;controller=null;setLoading(false);schedule();}
      }
    }
    refresh.current=()=>{pollAllowed=true;void load();};
    const visibility=()=>{
      const hidden=!visible();setPaused(hidden);
      if(hidden){clearTimer();sequence++;controller?.abort();controller=null;inFlight=false;setLoading(false);}
      else{pollAllowed=true;void load();}
    };
    setPaused(!visible());document.addEventListener('visibilitychange',visibility);
    if(visible())void load();else setLoading(false);
    return()=>{active=false;sequence++;clearTimer();controller?.abort();refresh.current=()=>{};document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const errorMessage=error===401?'Sua sessão terminou. Entre novamente para consultar as integrações.':error===403?'Este acompanhamento está disponível somente para administradores.':'Não foi possível confirmar a consulta. Tente atualizar novamente.';
  return <main className="integration-health" aria-busy={loading}><a href="/configuracoes" className="health-back"><ArrowLeft size={16}/>Configurações</a><header className="health-heading"><div><span className="health-eyebrow">ACOMPANHAMENTO DA OPERAÇÃO</span><h1>Saúde das integrações</h1><p>Conexões, filas e últimas verificações para acompanhar o funcionamento do Mobiliza.</p></div><div className="health-refresh"><button type="button" className="health-button" disabled={loading} onClick={()=>refresh.current()}><RefreshCw size={17}/>{loading?'Consultando…':'Atualizar consulta'}</button><small role="status">{paused?'Atualização automática pausada.':loading?'Consultando o estado atual…':error===401||error===403?'Atualização automática interrompida por acesso.':'Atualiza a cada 60 s enquanto esta tela está visível.'}</small></div></header>
    {error!==null&&<div className="health-error" role="alert"><TriangleAlert size={20}/><div><p>{errorMessage}</p>{error===401?<p><a href="/entrar">Entrar no Mobiliza</a></p>:<button type="button" className="health-button" disabled={loading} onClick={()=>refresh.current()}>Tentar consultar novamente</button>}</div></div>}
    {loading&&!report&&<p className="health-loading" role="status">Consultando conexões e filas…</p>}
    {report&&<Report report={report}/>}
    <p className="health-footer">Esta tela apenas consulta informações. Não envia mensagens, não reprocessa filas e não reconecta serviços. “Sem confirmação” indica que o estado não pôde ser verificado; “Sem histórico” indica que ainda não há um ciclo registrado.</p>
  </main>;
}
