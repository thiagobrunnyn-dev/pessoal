'use client';

import {useState, type ReactNode} from 'react';
import type {LucideIcon} from 'lucide-react';
import {volumeCurve} from './metric-chart';
import {registrationWindow} from './metric-series';
import './housing-sparks.css';

type DataPoint={name:string; value:number};
export type Card={
  label:string; icon:LucideIcon; total:number|null; unit?:string; unavailable?:string;
  points:DataPoint[]; detail:string; tone:'teal'|'orange'|'blue';
};
const format=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const count=(n:number)=>format.format(n);

export function SparkCard({card, comparison=false, comparisonNoun='imóvel', action}:{
  card:Card; comparison?:boolean; comparisonNoun?:string;
  action?:{pressed:boolean; onClick:()=>void};
}) {
  const [cursor,setCursor]=useState<number|null>(null);
  const {points,label,icon:Icon,detail,unit=''}=card;
  const values=points.map(p=>p.value);
  const peak=values.length?Math.max(...values):0;
  const low=Math.min(0,...values);
  const span=Math.max(peak,0)-low||1;
  const line=volumeCurve(values.map(n=>n-low),span);
  const y=(n:number)=>100-(n-low)*100/span;
  const index=cursor!=null&&cursor<points.length?cursor:values.lastIndexOf(peak);
  const current=points[index];
  const text=current?current.name+' · '+count(current.value)+unit:'';
  const available=points.length>0&&(comparison||card.total!==null);
  const total=card.total==null?card.unavailable||'A confirmar':count(card.total)+unit;
  const reading=!available?'Sem dados confirmados':cursor==null&&action&&!peak?'Nenhuma tarefa':
    cursor==null&&!comparison&&!peak?'Sem movimento no período':
    (cursor==null&&peak>0?(comparison?'Maior · ':'Pico · '):'')+text;
  return <article className="hs-card" data-tone={card.tone} aria-label={label}>
    <div className="hs-heading">
      <span className="hs-label">{label}</span>
      <Icon size={18} aria-hidden="true"/>
    </div>
    <div className="hs-row">
      <strong className="hs-number" data-long={total.length>6}>{total}</strong>
      <div className="hs-plot">
        {available?<svg className="hs-line" viewBox="0 -8 580 116" preserveAspectRatio="none" role="img"
          aria-label={label+' · '+(comparison?'Comparação por '+comparisonNoun:points.length===12?'Últimos 12 meses':'Últimos 30 dias')}>
          <desc>{points.map(p=>p.name+' · '+count(p.value)+unit).join(', ')}</desc>
          {low<0&&<path d={'M0 '+y(0)+' H580'} stroke="currentColor" opacity=".35" strokeDasharray="3 4" vectorEffect="non-scaling-stroke"/>}
          {line&&<>
            <path d={line+' L580 '+y(0)+' H0Z'} fill="currentColor" fillOpacity=".09"/>
            <path d={line} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" vectorEffect="non-scaling-stroke" fill="none"/>
          </>}
        </svg>:<span className="hs-no-data" aria-hidden="true">—</span>}
        {available&&current&&(cursor!==null||points.length===1)&&<i className="hs-dot" aria-hidden="true" style={{
          left:(points.length===1?50:100*index/(points.length-1))+'%',top:100*(8+y(current.value))/116+'%',
        }}/>}
        {available&&points.length>1&&<input type="range" min={0} max={points.length-1} value={index}
          aria-label={label+(comparison?' por '+comparisonNoun:points.length===12?' por mês':' por dia')} aria-valuetext={text}
          onFocus={()=>setCursor(index)} onChange={e=>setCursor(e.currentTarget.valueAsNumber)}
          onPointerMove={e=>{
            if(e.pointerType!=='mouse')return;
            const rect=e.currentTarget.getBoundingClientRect();
            if(rect.width)setCursor(Math.round((points.length-1)*Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))));
          }}
          onBlur={()=>setCursor(null)} onPointerLeave={e=>{if(e.pointerType==='mouse'&&document.activeElement!==e.currentTarget)setCursor(null);}}/>}
      </div>
    </div>
    <span className="hs-reading">{reading}</span>
    {action?<button type="button" className="hs-action hs-detail" aria-label={label}
      aria-pressed={action.pressed} onClick={action.onClick}>{detail}<span aria-hidden="true">→</span></button>
      :<span className="hs-detail">{detail}</span>}
  </article>;
}

export type Period={today:string;byMonth:boolean;seriesLabel?:string};
export type Breakdown<T>=(period:Period & {series?:(matches:(row:T)=>boolean)=>number[]})=>ReactNode;
type Measured<T>=Omit<Card,'total'|'points'>&{get:(r:T)=>number|null};

export function PeriodSparks<T>({rows,title,caption,fields,children,dateOf,seriesLabel,partial=false,monthly,onPeriodChange}:{
  rows:T[]; title:string; caption:string; fields:Measured<T>[]; children?:Breakdown<T>;
  dateOf:(row:T)=>unknown; seriesLabel:string; partial?:boolean; monthly?:boolean; onPeriodChange?:(byMonth:boolean)=>void;
}){
  const [choice,setChoice]=useState<boolean>();
  const select=(byMonth:boolean)=>{setChoice(byMonth);onPeriodChange?.(byMonth);};
  const {byMonth,dates,values,missing,today,series}=registrationWindow(rows,dateOf,monthly??choice??(rows.length?undefined:false));
  const incomplete=missing>0||partial;
  const cards=fields.map(({get,...field})=>{
    const counts=values(row=>get(row)??0);
    const total=rows.reduce<number|null>((n,row)=>{
      const v=get(row);
      return v===null?n:(n??0)+v;
    },rows.length?null:0);
    return {...field,total,points:missing>0&&missing===rows.length?[]:dates.map((name,i)=>({name,value:counts[i]}))};
  });
  return <>
    <section className="housing-sparks" aria-label={title}>
      <div className="hs-toolbar">
        <div className="hs-title"><h3>{title}</h3><p>{partial&&<b>Parcial · somente registros carregados. </b>}{caption} · Horário de Belém</p></div>
        <div className="hs-modes" role="group" aria-label="Período dos minigráficos">
          <button type="button" aria-pressed={!byMonth} onClick={()=>select(false)}>Últimos 30 dias</button>
          <button type="button" aria-pressed={byMonth} onClick={()=>select(true)}>Últimos 12 meses</button>
        </div>
      </div>
      <div className="hs-grid">{cards.map(card=><SparkCard key={card.label+dates[0]} card={card}/>)}</div>
      {missing>0&&<p className="hs-note">{count(missing)} {seriesLabel==='Cadastros'?(missing===1?'cadastro':'cadastros'):(missing===1?'registro':'registros')} sem data válida. Apenas os totais incluem esses registros.</p>}
    </section>
    {children?.({today,byMonth,series:incomplete?undefined:series,seriesLabel:incomplete?undefined:seriesLabel})}
  </>;
}
