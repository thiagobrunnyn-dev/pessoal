'use client';

import {useState} from 'react';
import {Activity, ChevronRight, AirVent, Sparkles, Wrench, FileCheck2, ClipboardList} from 'lucide-react';
import type {HubSummary} from '../../lib/hub-data';
import './hub-activity.css';

import type {HubActivityDay as Row} from '../../lib/hub-activity';
const areas=[
  {key:'requests',title:'Solicitações',detail:'Pedidos recebidos',icon:ClipboardList},
  {key:'reports',title:'Serviços e laudos',detail:'Realizações registradas',icon:FileCheck2},
  {key:'air',title:'Centrais de ar',detail:'Serviços concluídos',icon:AirVent},
  {key:'cleaning',title:'Limpeza',detail:'Limpezas concluídas',icon:Sparkles},
  {key:'orders',title:'Manutenção',detail:'Ordens abertas',icon:Wrench},
] as const;
const periods=[{key:7,label:'7D'},{key:30,label:'30D'},{key:90,label:'90D'},{key:365,label:'12M'}] as const;
const sum=(row:Row)=>areas.reduce((n,area)=>n+row[area.key],0);
const dateAt=(today:string,delta:number)=>new Date(Date.parse(today+'T00:00:00Z')+delta*86400000).toISOString().slice(0,10);
const short=(date:string)=>date.slice(8)+'/'+date.slice(5,7);
const month=(date:string)=>['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][Number(date.slice(5,7))-1]+'/'+date.slice(2,4);

function buckets(rows:Row[],today:string,range:number){
  const monthly=range===365;
  const keys=Array.from({length:monthly?12:range},(_,i)=>{
    if(!monthly)return dateAt(today,i-range+1);
    return new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7))-12+i,1)).toISOString().slice(0,7);
  });
  const series=new Map(keys.map(date=>[date,{date,air:0,cleaning:0,orders:0,requests:0,reports:0}]));
  for(const item of rows){
    const entry=series.get(monthly?item.date.slice(0,7):item.date);
    if(entry&&item.date<=today){
      for(const area of areas)entry[area.key]+=item[area.key];
    }
  }
  return Array.from(series.values());
}

// Each segment ends exactly on the observed value. Its control points stay between the two observations.
function path(values:number[],max:number){
  const x=(i:number)=>700*i/(values.length-1);
  const y=(i:number)=>200-200*values[i]/max;
  return values.reduce((s,_,i)=>i===0?'M0 '+y(0):s+' C'+
    (x(i-1)*.67+x(i)*.33)+' '+y(i-1)+' '+(x(i)*.67+x(i-1)*.33)+' '+y(i)+' '+x(i)+' '+y(i),'');
}
function Trend({rows,monthly,title}:{rows:Row[];monthly:boolean;title:string}){
  const [selected,pick]=useState<number|null>(null);
  const values=rows.map(sum);
  const windowSize=Math.min(rows.length===7||monthly?3:7,rows.length);
  const average=values.map((_,i)=>{
    const samples=values.slice(Math.max(0,i-windowSize+1),i+1);
    return samples.reduce((acc,n)=>acc+n,0)/samples.length;
  });
  const peak=Math.max(...values);
  const step=Math.max(1,Math.ceil(peak/4));
  const max=step*4;
  const line=path(values,max);
  const position=selected??values.indexOf(peak);
  const x=100*position/(rows.length-1);
  const y=100-100*values[position]/max;
  const label=(i:number)=>monthly?month(rows[i].date):short(rows[i].date);
  const current=rows[position];
  const focus=(clientX:number,el:HTMLInputElement)=>{
    const bounds=el.getBoundingClientRect();
    pick(Math.max(0,Math.min(rows.length-1,Math.round((clientX-bounds.left)/bounds.width*(rows.length-1)))));
  };
  return <>
    <div className="trend-keys">
      <span>{monthly?'Total mensal':'Total diário'}</span>
      <span>Média móvel · {windowSize} {monthly?'meses':'dias'}</span>
    </div>
    <div className="trend-plot">
      {[4,3,2,1,0].map(tick=><div key={tick} className="trend-grid" style={{top:100-25*tick+'%'}}><span>{tick*step}</span></div>)}
      {Array.from({length:7},(_,i)=>{
        const index=Math.round(i*(rows.length-1)/6);
        return <div key={index} className="trend-date" style={{left:index/(rows.length-1)*100+'%'}}><span>{label(index)}</span></div>;
      })}
      <svg role="img" aria-label={title} viewBox="0 0 700 200" preserveAspectRatio="none">
        <defs><linearGradient id="activity-haze" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".38"/>
          <stop offset=".7" stopColor="currentColor" stopOpacity=".07"/>
          <stop offset="1" stopColor="currentColor" stopOpacity=".01"/>
        </linearGradient></defs>
        <path fill="url(#activity-haze)" d={line+' L700 200 L0 200Z'}/>
        <path className="trend-average" fill="none" vectorEffect="non-scaling-stroke" d={path(average,max)}/>
        <path className="trend-line" fill="none" vectorEffect="non-scaling-stroke" pathLength="1" d={line}/>
      </svg>
      <i className="trend-cursor" style={{left:x+'%'}}/>
      <span className="trend-point" style={{left:x+'%',top:y+'%'}}/>
      <output aria-hidden="true" style={{left:'clamp(40px,'+x+'%,100% - 40px)',top:y+'%'}} className={y<23?'trend-tip below':'trend-tip'}>{label(position)} · {values[position]}</output>
      <input type="range" min={0} max={rows.length-1} step={1} value={position}
        aria-label="Consultar volume por data"
        aria-valuetext={label(position)+', '+values[position]+(values[position]===1?' registro, ':' registros, ')+current.air+' de centrais, '+current.cleaning+' de limpeza, '+current.orders+(current.orders===1?' ordem aberta':' ordens abertas')+', '+current.requests+(current.requests===1?' pedido':' pedidos')+' e '+current.reports+(current.reports===1?' realização':' realizações')}
        onChange={e=>pick(e.currentTarget.valueAsNumber)}
        onPointerMove={event=>{if(event.pointerType==='mouse')focus(event.clientX,event.currentTarget);}}
        onPointerLeave={e=>{if(e.pointerType==='mouse'&&e.currentTarget!==document.activeElement)pick(null);}}
        onBlur={()=>pick(null)}/>
    </div>
    <div className="trend-foot">
      <strong>{selected===null?'Pico':'Seleção'} · {label(position)}</strong>
      {areas.map(a=><span key={a.key}>{a.key==='reports'?'Laudos':a.title} <b>{current[a.key]}</b></span>)}
    </div>
  </>;
}

export default function HubActivity({data,loading}:{data:HubSummary|null;loading:boolean}){
  const activity:Row[]|undefined|null=data?.activity;
  const [period,setPeriod]=useState<number|null>(null);
  const today=data?.today;
  const days=activity&&today?activity.filter(r=>r.date<=today&&sum(r)>0):[];
  const preferred=days.length&&today?([30,90].find(n=>{
    const start=dateAt(today,1-n);
    return days.filter(r=>r.date>=start).length>=6;
  })??365):30;
  const range=period??preferred;
  const rows=activity&&today?buckets(activity,today,range):[];
  const total=rows.reduce((count,row)=>count+sum(row),0);
  const monthly=range===365;
  const interval=rows.length?(monthly?month(rows[0].date):short(rows[0].date))+' – '+short(today!):'';
  return <section className="hub-activity" aria-label="Evolução da operação" aria-busy={loading}>
    <article className="hub-chart-panel trend-panel">
      <header className="chart-toolbar">
        <h2><Activity size={18} aria-hidden="true"/>Atividade da operação</h2>
        <div className="chart-switch" role="group" aria-label="Período de atividade">
          {periods.map(p=><button key={p.key} type="button" aria-pressed={range===p.key}
            aria-label={p.key===365?'Últimos 12 meses':'Últimos '+p.key+' dias'} onClick={()=>setPeriod(p.key)}>{p.label}</button>)}
        </div>
      </header>
      {!rows.length?<p className="hub-chart-empty" role="status">{loading?'Consultando atividade…':'Histórico de atividade indisponível.'}</p>:
        total?<Trend key={range} rows={rows} monthly={monthly} title={total+(total===1?' registro entre ':' registros entre ')+interval}/>:
        <p className="hub-chart-empty">Sem registros neste período. Selecione outro intervalo.</p>}
    </article>
    <article className="hub-chart-panel area-panel">
      <header><h2>Volume por área</h2><span>{interval}</span></header>
      <div className="area-total"><strong>{rows.length?total:'—'}</strong> {total===1?'registro':'registros'}</div>
      <div className="area-list">
       {areas.map(({key,icon:Icon,title,detail})=>{
        const series=rows.map(row=>row[key]);
        const count=series.reduce((a,b)=>a+b,0);
        // Group the 90-day miniatures into three-day intervals. The main plot keeps every day.
        const points=series.length===90?Array.from({length:30},(_,i)=>series[3*i]+series[3*i+1]+series[3*i+2]):series;
        return <a key={key} href={{requests:'/solicitacoes?overview=1',reports:'/servicos-laudos',orders:'/ordens',air:'/centrais',cleaning:'/limpeza'}[key]} data-area={key}>
          <Icon size={18} aria-hidden="true"/>
          <span>{title}<small>{detail}</small></span>
          {!!series.length&&<svg viewBox="0 0 700 200" preserveAspectRatio="none" aria-hidden="true">
            <path d={path(points,Math.max(1,...points))} vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor" strokeWidth="1.7"/>
          </svg>}
          <strong>{rows.length?count:'—'}</strong><ChevronRight size={15} aria-hidden="true"/>
        </a>;
       })}
      </div>
      <small>Pedidos e OS contam como eventos separados. Horário de Belém.</small>
    </article>
  </section>;
}
