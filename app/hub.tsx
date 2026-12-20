'use client';
import HubHeader from './components/hub-header';
import HubRequests from './components/hub-requests';
import HubCharts from './components/hub-charts';
import HubFilters from './components/hub-filters';
import MetricChart from './components/metric-chart';
import {HubRing} from './components/hub-visuals';
import HubActivity from './components/hub-activity';
import {FILTER_KEYS,EMPTY_FILTERS,parseOperationFilters,operationFilterQuery,changeOperationFilter,type FilterKey,type OperationFilterOptions} from '../lib/operation-filter-values';
import {useEffect,useState,useRef} from 'react';
import dynamic from 'next/dynamic';
import {AirVent,RefreshCw,CalendarDays,Building2,BarChart3,UsersRound,BedDouble,ClipboardList,ArrowUpRight,Sofa,FileText,Wrench,Sparkles,AlarmClock,ChevronDown,BellRing,type LucideIcon} from 'lucide-react';
import './hub.css';
import './hub-theme.css';
import './hub-overview-home.css';
import './executive-system.css';
import './panel-navigation.css';
import './executive-console.css';
import './components/shortcut-cards.css';
const DashboardMetrics=dynamic(()=>import('./dashboard-metrics'),{loading:()=> <p className="muted" role="status">Carregando indicadores…</p>});
import type {HubSummary as Summary} from '../lib/hub-data';
type HubViewSummary=Summary&{attention?:{overdue:number;items:{id:string;title:string;property:string;owner:string|null;due:string|null;status:string;href:string}[]}};
const displayDate=(v:string)=>new Date(v+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'UTC'});
const displayTime=(v:string)=>new Date(v).toLocaleTimeString('pt-BR',{timeZone:'America/Belem',hour:'2-digit',minute:'2-digit'});

function HubShortcut({href,icon:Icon,tone,title,hint}:{
 href:string; icon:LucideIcon; tone:'blue'|'warm'|'teal'; title:string; hint:string;
}){
 return <a className="hub-action-card" href={href} data-accent={tone}>
  <Icon size={23} aria-hidden="true"/>
  <ArrowUpRight size={18} aria-hidden="true"/>
  <strong>{title}</strong>
  <small>{hint}</small>
 </a>;
}

export default function Hub({displayName,accessTitle='Sócio-administrador',canManageAccess=true,passwordSession=false,regional=false,initialSummary=null,initialMetrics=null,initialQuery=''}:{initialQuery?:string;initialSummary?:any;initialMetrics?:any;displayName:string;accessTitle?:string;canManageAccess?:boolean;passwordSession?:boolean;regional?:boolean}){
 const [data,setData]=useState<HubViewSummary|null>(initialSummary),[loading,setLoading]=useState(!initialSummary),[error,setError]=useState(''),[reloadKey,setReloadKey]=useState(0),[indicatorsOpen,setIndicatorsOpen]=useState(false),[query,setQuery]=useState(initialQuery),[options,setOptions]=useState<OperationFilterOptions|null>(initialSummary?.filterOptions||null);const generation=useRef(0),controller=useRef<AbortController|null>(null),firstLoad=useRef(true),queryRef=useRef(query);queryRef.current=query;
 let filters={...EMPTY_FILTERS};try{filters=parseOperationFilters(new URLSearchParams(query));}catch{/* Invalid URL is kept for an explicit error/clear, never silently applied as global. */}
 async function refresh(currentQuery=query){controller.current?.abort();controller.current=new AbortController();const n=++generation.current,request=controller.current,timer=setTimeout(()=>request.abort(),25000);setLoading(true);setData(null);setError('');try{const expected=parseOperationFilters(new URLSearchParams(currentQuery));const r=await fetch('/api/hub'+(currentQuery?'?'+currentQuery:''),{cache:'no-store',signal:request.signal});const d=await r.json() as HubViewSummary&{error?:string};if(n!==generation.current)return;if(!r.ok)throw new Error(d.error||'Resumo indisponível.');if(!d.filters||!d.filterOptions||FILTER_KEYS.some(key=>d.filters[key]!==expected[key]))throw new Error('Não foi possível conferir o recorte. Atualize a página.');setData(d);setOptions(d.filterOptions);}catch(e){if(n===generation.current){setOptions(null);setError((e as Error).name==='AbortError'?'A consulta demorou. Tente atualizar mantendo os filtros.':(e as Error).message);}}finally{clearTimeout(timer);if(n===generation.current)setLoading(false);}}
 function updateQuery(next:string,push=true){if(push){const url=new URL(window.location.href);for(const key of FILTER_KEYS)url.searchParams.delete(key);for(const [key,value]of new URLSearchParams(next))url.searchParams.set(key,value);window.history.pushState(window.history.state,'',url.pathname+url.search+url.hash);}generation.current++;controller.current?.abort();setData(null);setError('');if(next===query)void refresh(next);else setQuery(next);}
 function selectFilter(key:FilterKey,value:string){updateQuery(operationFilterQuery(changeOperationFilter(filters,key,value)));}
 useEffect(()=>{const changed=()=>{const url=new URL(window.location.href),next=new URLSearchParams();for(const key of FILTER_KEYS)for(const value of url.searchParams.getAll(key))next.append(key,value);generation.current++;controller.current?.abort();setData(null);setError('');if(next.toString()===queryRef.current)void refresh(next.toString());else setQuery(next.toString());};window.addEventListener('popstate',changed);return()=>window.removeEventListener('popstate',changed);},[]);
 useEffect(()=>{if(!firstLoad.current||!initialSummary)void refresh(query);firstLoad.current=false;let timer:ReturnType<typeof setTimeout>|undefined;const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>void refresh(query),150);},shown=(e:PageTransitionEvent)=>{if(e.persisted)schedule();},visible=()=>{if(document.visibilityState==='visible')schedule();};window.addEventListener('focus',schedule);window.addEventListener('pageshow',shown);document.addEventListener('visibilitychange',visible);return()=>{generation.current++;controller.current?.abort();clearTimeout(timer);window.removeEventListener('focus',schedule);window.removeEventListener('pageshow',shown);document.removeEventListener('visibilitychange',visible);};},[query]);
 // Occupancy share uses only properties whose capacity is confirmed, so it never mixes known guests with unknown beds.
 const knownRows=(data?.charts?.occupancy||[]).filter(p=>p.capacity!==null&&p.capacity>0),knownCapacity=knownRows.reduce((sum,p)=>sum+(p.capacity||0),0),knownFree=knownRows.reduce((sum,p)=>sum+(p.available??0),0),occupancyShare=knownCapacity>0?knownRows.reduce((sum,p)=>sum+p.guests,0)/knownCapacity:null;
 const stats=[
  {key:'properties',label:'Imóveis ativos',href:'/imoveis',icon:Building2,value:data?.counts.properties,help:data?.occupancy?.unknown_properties?data.occupancy.unknown_properties+' com capacidade a confirmar':'Cadastros ativos'},
  {key:'guests',label:'Hóspedes alojados',href:'/ocupacao',icon:UsersRound,value:data?.occupancy?.guests,help:'Estadias ativas'},
  {key:'share',label:'Ocupação',href:'/ocupacao',icon:BedDouble,value:occupancyShare===null?'—':Math.round(100*occupancyShare)+'%',help:occupancyShare===null?'Sem capacidade confirmada':'Das vagas confirmadas'},
  {key:'available',label:'Vagas livres',href:'/ocupacao',icon:BedDouble,value:data?.counts.properties===0?'Sem imóveis':data?.occupancy?.available===null?(knownCapacity>0?knownFree:'A confirmar'):data?.occupancy?.available,help:!data?.occupancy?'Aguardando leitura':data.counts.properties===0?'Neste filtro':knownCapacity>0?'De '+knownCapacity+' vagas confirmadas':'Conferir capacidade'},
  {key:'overdue',label:'Pendências vencidas',href:'/hoje',icon:AlarmClock,value:data?.attention?.overdue??'—',help:data?.attention?'OS, centrais e mobilizações':'Aguardando leitura'},
 ] as const;
 const firstItem=data?.attention?.items[0];

 return <div className="hub-workspace hub-overview-home executive-design">
  <HubHeader day={data?.today||initialSummary?.today} displayName={displayName} accessTitle={accessTitle} regional={regional} canManageAccess={canManageAccess} passwordSession={passwordSession}/>
  <main className="hub-compact-main">
   <section className="hub-intro">
    <div className="executive-title">
     <h1>Visão Executiva</h1>
     <span className={'hub-live'+(loading?' is-busy':data?'':' is-off')} role="status"><i aria-hidden="true"/>
      {loading?'Atualizando…':data?'Atualizado às '+displayTime(data.asOf):'Sem leitura'}{regional?' · Pará':''}
     </span>
    </div>
    <div className="hub-intro-actions no-print">
     <button type="button" className="button secondary executive-refresh" title="Atualizar" aria-label="Atualizar painel" disabled={loading} onClick={()=>{void refresh(query);setReloadKey(k=>k+1);}}>
      <RefreshCw size={17} className={loading?'spin':''}/>
     </button>
     <HubFilters hasQuery={!!query} filters={filters} options={options} loading={loading} onChange={selectFilter} onClear={()=>updateQuery('')}/>
     <a className="button" href="/hoje"><CalendarDays size={17}/>Tarefas de hoje</a>
    </div>
   </section>
  {error&&<p className="error" role="alert">{error}</p>}
  <details className="hub-attention" aria-labelledby="hub-attention-title" aria-busy={loading}>
   <summary>
    <BellRing size={18} aria-hidden="true"/><strong id="hub-attention-title">Atenção hoje</strong>
    <span className="attention-preview">{loading?'Consultando ocorrências…':!data?.attention?'Resumo indisponível':firstItem?
      [firstItem.title,firstItem.property].filter(Boolean).join(' · '):'Nenhuma ocorrência no período'}</span>
    {!!data?.attention?.overdue&&<span className="attention-counter">{data.attention.overdue} {data.attention.overdue===1?'vencida':'vencidas'}</span>}
    <ChevronDown size={18} aria-hidden="true"/>
   </summary>
   <div className="hub-attention-heading"><p>Ordens de serviço, centrais e mobilizações com prazo registrado.</p><a href="/hoje">Tarefas de hoje <ArrowUpRight size={17}/></a></div>
   {loading?<p className="hub-attention-empty" role="status">Consultando ocorrências…</p>:!data?.attention?<p className="hub-attention-empty">Não foi possível ler as ocorrências. Abra Tarefas de hoje ou atualize o painel.</p>:data.attention.items.length===0?<p className="hub-attention-empty">Nenhuma ocorrência neste recorte para exibir aqui. Consulte a rotina em Tarefas de hoje.</p>:<><div className="hub-attention-columns" aria-hidden="true"><span>Prazo</span><span>Ocorrência / imóvel</span><span>Responsável</span><span>Acompanhamento</span></div><ul className="hub-attention-list">{data.attention.items.map(item=><li key={item.id}><div className="hub-attention-deadline"><small>Prazo</small><span className={'hub-attention-badge'+(item.due&&item.due<data.today?' is-overdue':'')}>{!item.due?'Não informado':item.due<data.today?'Vencido':item.due===data.today?'Hoje':displayDate(item.due)}</span>{item.due&&item.due<=data.today&&<time dateTime={item.due}>{displayDate(item.due)}</time>}</div><div className="hub-attention-occurrence"><strong>{item.title||'Não informado'}</strong><span>{item.property||'Não informado'}</span><small>{item.status||'Não informado'}</small></div><div className="hub-attention-owner"><small>Responsável</small><span>{item.owner||'Não informado'}</span></div><a className="hub-attention-action" href={item.href}>Ver ocorrência <ArrowUpRight size={16}/></a></li>)}</ul></>}
  </details>
  <section className="hub-overview hub-operational-overview" aria-label="Resumo da operação" aria-busy={loading}>
   {stats.map(s=><a className="hub-overview-card" href={s.href} key={s.key} data-stat={s.key}>
    {s.key!=='share'&&<span className="hub-stat-icon"><s.icon size={22} aria-hidden="true"/></span>}
    <span>{s.label}</span>
    <strong className={s.key==='share'?'hub-occupancy-ring':typeof s.value==='string'&&s.value!=='—'?'hub-value-text':''}>
     {s.key==='share'&&occupancyShare!==null&&<HubRing value={occupancyShare} size={64} stroke={6}/>}
     {s.value??'—'}
    </strong>
    {s.key==='available'&&knownCapacity>0&&<span className="hub-free-meter" aria-hidden="true"><i style={{width:Math.min(100,100*knownFree/knownCapacity)+'%'}}/></span>}
    <small>{loading?'Atualizando…':!data?'Indisponível':s.help}</small>
   </a>)}
  </section>
  <HubActivity data={data} loading={loading} key={'activity:'+query}/>
  <HubCharts data={data} loading={loading} key={query}/>
  {data?.occupancy&&data.occupancy.unknown_properties>0&&<aside className="mc-capacity hub-action-card" data-accent="teal">
    <div className="mc-count"><HubRing value={data.occupancy.unknown_properties/Math.max(data.counts.properties,1)} size={64} stroke={5}/><strong>{data.occupancy.unknown_properties}</strong></div>
    <div><strong>Capacidade a confirmar</strong><p>{data.occupancy.unknown_properties} de {data.counts.properties} imóveis no recorte. Confira os quartos antes de considerar o total de vagas.</p></div>
    <a href="/ocupacao?capacidade=a-confirmar">Conferir capacidade <ArrowUpRight size={16} aria-hidden="true"/></a>
  </aside>}
  <HubRequests rows={data?.requests} today={data?.today} loading={loading} query={query}/>
  <section className="mc-pending" aria-label="Pendências por área">
    {data?.pending?<MetricChart title="Serviços pendentes" totalLabel={data.pending.total===1?'pendência':'pendências'} icon={<ClipboardList size={19}/>} variant="bars"
      caption={data.pending.total?'Selecione uma área para consultar os serviços.':'Nenhum serviço pendente neste recorte.'}
      parts={[
        {label:'Manutenção geral',icon:<Wrench size={17}/>,value:data.pending.orders,tone:'orange',href:'/ordens'},
        {label:'Centrais de ar',icon:<AirVent size={17}/>,value:data.pending.air,tone:'blue',href:'/centrais'},
        {label:'Limpeza de imóveis',icon:<Sparkles size={17}/>,value:data.pending.cleaning,tone:'teal',href:'/limpeza'},
      ]}
      footer={<details><summary>Como é feita a contagem</summary><p>Ordens abertas, em andamento ou paradas. Nas centrais e limpezas, conta o último registro real de cada aparelho ou local/frequência com pendência ou em andamento.</p></details>}/>
      :<p className="muted" role="status">{loading?'Consultando serviços pendentes…':'Resumo de serviços indisponível. Atualize para consultar.'}</p>}
  </section>
  <section className="hub-action-section no-print" aria-labelledby="hub-launch-title">
   <div className="hub-section-title"><div><span className="eyebrow">ACESSO RÁPIDO</span><h2 id="hub-launch-title">Do laudo à conferência</h2></div><span className="hub-section-caption">Tudo começa no imóvel</span></div>
   <nav className="hub-action-grid hub-primary-shortcuts" aria-label="Atalhos de imóveis e vistorias">
    <HubShortcut href="/imoveis" icon={Building2} tone="warm" title="Imóveis" hint="Fichas e endereços"/>
    <HubShortcut href="/servicos-laudos" icon={FileText} tone="blue" title="Vistorias e laudos" hint="Serviços, anexos e vencimentos"/>
    <HubShortcut href="/imoveis" icon={Sofa} tone="teal" title="Inventário" hint="Escolha o imóvel e abra Mobília"/>
   </nav>
   <p className="hub-workflow-note">Para importar um PDF da KSI, abra a ficha do imóvel → Vistorias do imóvel → Importar PDFs. Confira os itens sugeridos na Mobília.</p>
  </section>
  <section className="hub-action-section no-print" aria-labelledby="hub-routine-title">
   <div className="hub-section-title"><div><span className="eyebrow">DIA A DIA</span><h2 id="hub-routine-title">Cuide da operação</h2></div></div>
   <nav className="hub-action-grid" aria-label="Rotinas operacionais">
    <HubShortcut href="/hoje" icon={CalendarDays} tone="blue" title="Tarefas de hoje" hint="Prazos e responsáveis"/>
    <HubShortcut href="/ocupacao" icon={UsersRound} tone="teal" title="Hospedagem" hint="Vagas, quartos e hóspedes"/>
    <HubShortcut href="/ordens" icon={Wrench} tone="warm" title="Manutenção" hint="Ordens de serviço"/>
    <HubShortcut href="/limpeza" icon={Sparkles} tone="blue" title="Limpeza" hint="Rotinas por imóvel"/>
   </nav>
  </section>
  <details className="hub-maintenance-summary hub-action-card" data-accent="warm"><summary><CalendarDays size={22} aria-hidden="true"/><span>Próxima manutenção das centrais</span><strong>{loading&&!data?'Consultando…':!data?'Indisponível':data.nextMaintenance?displayDate(data.nextMaintenance.due_date):'Sem data'}</strong><ChevronDown size={18} aria-hidden="true"/></summary><div className="hub-maintenance-detail">{!data?<p className="muted">Atualize o resumo para conferir a programação.</p>:data.nextMaintenance?<><p><span className={'pill '+(data.nextMaintenance.due_date<data.today?'danger':'neutral')}>{data.nextMaintenance.due_date<data.today?'Vencida':'Programada'}</span></p><h3>{data.nextMaintenance.equipment_name}</h3><p>{data.nextMaintenance.property_name} · {data.nextMaintenance.location}</p><a className="button secondary" href={'/equipamentos/'+data.nextMaintenance.equipment_id}>Ver aparelho</a></>:<p className="muted">Nenhuma data programada. Informe a data inicial ou registre a manutenção no aparelho.</p>}{data&&<p className="hub-air-totals">{data.counts.equipment} centrais cadastradas · {data.counts.overdue} com limpeza vencida</p>}</div></details>
  <details className="hub-indicators hub-action-card" data-accent="blue" onToggle={event=>setIndicatorsOpen(event.currentTarget.open)}><summary><BarChart3 size={22} aria-hidden="true"/><span>Ver indicadores dos controles</span><small>Dia, semana, quinzena e mês</small><ChevronDown size={18} aria-hidden="true"/></summary>{indicatorsOpen&&<><DashboardMetrics reloadKey={reloadKey} initialData={query?null:initialMetrics} filterQuery={query}/>{data&&<p className="hub-history-total">Histórico das centrais: {data.counts.completed} serviços concluídos registrados, excluindo testes.</p>}</>}</details>
  <footer className="hub-compact-footer">{data&&<p>Resumo atualizado em {new Date(data.asOf).toLocaleString('pt-BR',{timeZone:'America/Belem'})} (Belém).</p>}<details><summary>Avisos e acesso</summary><p>Novidades das centrais e da lavanderia: verificação horária, das 8h às 20h (Belém), no chat. Alertas das centrais: 5 dias antes do vencimento.</p><p>O acesso dos técnicos continua pelo QR e código de visita.</p></details></footer>
  </main>
 </div>;
}
