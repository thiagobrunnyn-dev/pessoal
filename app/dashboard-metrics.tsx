'use client';
import {useEffect,useRef,useState} from 'react';
import {AirVent,ArrowUpRight,CalendarRange,ChartNoAxesColumn,ChevronDown,KeyRound,RefreshCw,Shirt,Sparkles,Wrench} from 'lucide-react';
import './dashboard-metrics.css';
import {volumeCurve} from './components/metric-chart';
import {FILTER_KEYS,parseOperationFilters} from '../lib/operation-filter-values';
import {PERIODS,belemToday,type Period} from '../lib/dashboard-period';
type Data=Record<string,any>;
const dateLabel=(date:string)=>new Date(date+'T12:00:00Z').toLocaleDateString('pt-BR',{timeZone:'UTC'});
type Tone='accent'|'good'|'info'|'warn'|'neutral';
function ScheduleLine({days}:{days:{date:string;count:number}[]}){
 if(days.length<2||!days.some(day=>day.count>0))return null;
 const values=days.map(day=>day.count);
 const line=volumeCurve(values,Math.max(1,...values));
 return <div className="schedule-volume">
  <span>Previstas por dia</span>
  <svg viewBox="0 -7 580 114" preserveAspectRatio="none" aria-hidden="true">
   <path d={line+' L580 100 H0Z'} fill="currentColor" opacity=".08"/>
   <path d={line} stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" fill="none"/>
  </svg>
 </div>;
}
function Bars({values,empty}:{values:{label:string;value:number;tone?:Tone}[];empty?:string}){
 const max=Math.max(0,...values.map(row=>row.value));
 if(empty&&max===0)return <p className="metric-empty"><ChartNoAxesColumn size={24} aria-hidden="true"/>{empty}</p>;
 return <ul className="metric-bars" aria-label="Valores do gráfico">
  {values.map(row=><li key={row.label}>
   <div><span>{row.label}</span><strong>{row.value}</strong></div>
   <div className="metric-track" aria-hidden="true">
    <i className={'metric-fill tone-'+(row.tone||'accent')} style={{width:100*row.value/Math.max(1,max)+'%'}}/>
   </div>
  </li>)}
 </ul>;
}
function Missing({data}:{data?:Data}){return <p className="metric-unavailable">{data?.message||'Carregando resumo…'}</p>;}
export default function DashboardMetrics({reloadKey=0,initialData=null,filterQuery=''}:{filterQuery?:string;reloadKey?:number;initialData?:Data|null}){
 const [period,setPeriod]=useState<Period>(initialData?.period?.period||'week'),[date,setDate]=useState(initialData?.period?.date||belemToday()),[result,setData]=useState<Data|null>(initialData),[busy,setBusy]=useState(!initialData),[error,setError]=useState('');const generation=useRef(0),firstLoad=useRef(true),controller=useRef<AbortController|null>(null);
 async function refresh(){controller.current?.abort();controller.current=new AbortController();const n=++generation.current,request=controller.current,timer=setTimeout(()=>request.abort(),25000);setBusy(true);setData(null);setError('');try{const r=await fetch('/api/dashboard-metrics?period='+period+'&date='+encodeURIComponent(date)+(filterQuery?'&'+filterQuery:''),{cache:'no-store',signal:controller.current.signal}),d=await r.json() as Data;if(n!==generation.current)return;if(!r.ok)throw new Error(d.error||'Resumo indisponível.');const expected=parseOperationFilters(new URLSearchParams(filterQuery));if(!d.filters||FILTER_KEYS.some(key=>d.filters[key]!==expected[key]))throw new Error('Não foi possível conferir os filtros dos gráficos. Atualize a página.');setData(d);}catch(e){if(n===generation.current)setError((e as Error).name==='AbortError'?'A consulta demorou. Tente atualizar os gráficos.':(e as Error).message);}finally{clearTimeout(timer);if(n===generation.current)setBusy(false);}}
 useEffect(()=>{if(!firstLoad.current||!initialData)refresh();firstLoad.current=false;let timer:ReturnType<typeof setTimeout>|undefined;const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>refresh(),150);},shown=(event:PageTransitionEvent)=>{if(event.persisted)schedule();},visible=()=>{if(document.visibilityState==='visible')schedule();};window.addEventListener('focus',schedule);window.addEventListener('pageshow',shown);document.addEventListener('visibilitychange',visible);return()=>{generation.current++;clearTimeout(timer);controller.current?.abort();window.removeEventListener('focus',schedule);window.removeEventListener('pageshow',shown);document.removeEventListener('visibilitychange',visible);};},[period,date,reloadKey,filterQuery]);
 let expectedFilters;try{expectedFilters=parseOperationFilters(new URLSearchParams(filterQuery));}catch{expectedFilters=null;}
 const data=result&&expectedFilters&&FILTER_KEYS.every(key=>result.filters?.[key]===expectedFilters![key])&&result.period?.period===period&&result.period?.date===date?result:null;
 const available=(key:string)=>data?.[key]?.status==='available',p=data?.period;
 return <section className="dashboard-metrics panel" aria-labelledby="metrics-title">
  <div className="section-heading">
   <div>
    <h2 id="metrics-title">Indicadores por período</h2>
    <p className="muted">Os filtros gerais se aplicam aqui. Testes das centrais e da limpeza ficam de fora.</p>
   </div>
   <button className="button secondary" type="button" disabled={busy} onClick={refresh}>
    <RefreshCw size={17} aria-hidden="true" className={busy?'spin':''}/>{busy?'Atualizando…':'Atualizar gráficos'}
   </button>
  </div>
  <div className="metric-filters">
   <div className="metric-periods" role="group" aria-label="Período">
    {Object.entries(PERIODS).map(([key,label])=><button key={key} type="button" aria-pressed={period===key}
     onClick={()=>{
      if(period===key)return;
      generation.current++;
      setData(null);
      setPeriod(key as Period);
     }}>{label}</button>)}
   </div>
   <label className="field">
    <span>Data de referência</span>
    <input type="date" min="1900-01-01" max="2200-12-31" value={date} onChange={e=>{
     generation.current++;
     setData(null);
     setDate(e.target.value);
    }}/>
   </label>
  </div>
  <p className="metric-window" role="status">
   <CalendarRange size={17} aria-hidden="true"/>
   {p?<span>
    <strong>{p.start===p.last?dateLabel(p.start):dateLabel(p.start)+' a '+dateLabel(p.last)}</strong>
    {' · Horário de Belém'}
    {period==='week'&&' · Segunda a domingo'}
    {period==='fortnight'&&' · Dias 1 a 15 ou 16 ao fim do mês'}
   </span>:busy?'Consultando período…':'Selecione o período para consultar'}
  </p>
  {error&&<p className="error" role="alert">{error} Tente atualizar os gráficos.</p>}
  <div className="metric-grid" aria-busy={busy}>
   <article className="metric-card">
    <h3><AirVent aria-hidden="true"/>Manutenção de centrais de ar</h3>
    <p className="muted">Vencimentos do calendário atual e serviços concluídos nas datas informadas.</p>
    {available('air')?<>
     <ScheduleLine days={data!.air.daily}/>
     <Bars values={[
      {label:'Previstas',value:data!.air.due},
      {label:'Concluídas',value:data!.air.completed,tone:'good'},
     ]}/>
     {data!.air.due>0?<details>
      <summary>Ver previstas por dia <ChevronDown size={16} aria-hidden="true"/></summary>
      <Bars values={data!.air.daily.filter((x:{count:number})=>x.count>0)
       .map((x:{date:string;count:number})=>({label:dateLabel(x.date),value:x.count}))}/>
     </details>:<p className="metric-note">Nenhum vencimento registrado neste período.</p>}
    </>:<Missing data={data?.air||(!busy?{message:'Resumo indisponível'}:undefined)}/>}
    <a className="text-button" href="/centrais">Abrir centrais <ArrowUpRight size={16} aria-hidden="true"/></a>
   </article>
   <article className="metric-card">
    <h3><Wrench aria-hidden="true"/>Manutenção geral</h3>
    <p className="muted">Situação atual das ordens abertas no período selecionado.</p>
    {available('orders')?<Bars empty="Nenhuma ordem aberta neste período." values={[
     {label:'Abertas',value:data!.orders.counts.open},
     {label:'Em andamento',value:data!.orders.counts.in_progress,tone:'info'},
     {label:'Paradas',value:data!.orders.counts.paused,tone:'warn'},
     {label:'Concluídas',value:data!.orders.counts.completed,tone:'good'},
    ]}/>:<Missing data={data?.orders||(!busy?{message:'Resumo indisponível'}:undefined)}/>}
    <a className="text-button" href="/ordens">Abrir ordens de serviço <ArrowUpRight size={16} aria-hidden="true"/></a>
   </article>
   <article className="metric-card">
    <h3><Sparkles aria-hidden="true"/>Limpeza de imóveis</h3>
    <p className="muted">Registros por data de serviço. A contagem indica conferências e não comprova a limpeza.</p>
    {available('cleaning')?<Bars empty="Nenhuma conferência registrada neste período." values={[
     {label:'Concluídos',value:data!.cleaning.counts.completed,tone:'good'},
     {label:'Com pendência',value:data!.cleaning.counts.with_pending,tone:'warn'},
     {label:'Em andamento',value:data!.cleaning.counts.in_progress,tone:'info'},
     {label:'Não realizados / não aplicáveis',value:data!.cleaning.counts.not_performed,tone:'neutral'},
    ]}/>:<Missing data={data?.cleaning||(!busy?{message:'Resumo indisponível'}:undefined)}/>}
    <small>Rotinas sem registro ficam fora da contagem.</small>
    <a className="text-button" href="/limpeza">Abrir limpeza <ArrowUpRight size={16} aria-hidden="true"/></a>
   </article>
   <article className="metric-card">
    <h3><KeyRound aria-hidden="true"/>Entrega de repúblicas</h3>
    <p className="muted">Movimentos pelas datas de entrega e devolução informadas.</p>
    {available('handovers')?<>
     <Bars empty="Nenhuma entrega ou devolução registrada neste período." values={[
      {label:'Ciclos entregues',value:data!.handovers.delivered},
      {label:'Ciclos devolvidos',value:data!.handovers.returned,tone:'good'},
     ]}/>
     <p className="metric-current"><strong>{data!.handovers.activeNow}</strong> ciclos em uso agora
      <small>Saldo atual, independente do período selecionado.</small>
     </p>
    </>:<Missing data={data?.handovers||(!busy?{message:'Resumo indisponível'}:undefined)}/>}
    <a className="text-button" href="/entregas">Abrir entregas <ArrowUpRight size={16} aria-hidden="true"/></a>
   </article>
   <article className="metric-card metric-laundry">
    <div>
     <h3><Shirt aria-hidden="true"/>Lavanderia</h3>
     <p className="muted">Acompanhe rols, peças, etiquetas e viagens pelo Controle de Uniformes.</p>
    </div>
    <a className="text-button" href="/lavanderia">Abrir lavanderia <ArrowUpRight size={16} aria-hidden="true"/></a>
   </article>
  </div>
  {data&&<p className="metric-note">Atualizado em {new Date(data.asOf).toLocaleString('pt-BR',{timeZone:'America/Belem'})} (Belém). Recalcula ao abrir, voltar ao painel ou atualizar.</p>}
 </section>;
}
