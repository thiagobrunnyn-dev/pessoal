'use client';

import {useId, useState, type ReactNode, type CSSProperties} from 'react';
import {belemToday} from '../../lib/dashboard-period';
import {ChartNoAxesColumn,ChartPie,ChartSpline,ListFilter,ChevronRight} from 'lucide-react';
import './metric-chart.css';

export type ChartTone = 'blue'|'orange'|'teal'|'red'|'slate'|'violet';
export type MetricPart = {
  label:string;
  icon?:ReactNode;
  series?:number[];
  value:number;
  tone?:ChartTone;
  href?:string;
  onClick?:()=>void;
  active?:boolean;
};
type Layout = 'volume'|'trend'|'ring'|'bars';
type Props = {
  title:string;
  parts:MetricPart[];
  caption?:string;
  totalLabel?:string;
  variant?:'ring'|'bars';
  seriesLabel?:string;
  today?:string;
  icon?:ReactNode;
  totalHref?:string;
  footer?:ReactNode;
  emptyText?:string;
};

const colors:ChartTone[]=['blue','teal','orange','violet','slate','red'];
const format = new Intl.NumberFormat('pt-BR');
const percent = new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:1});
const toneClass=(part:MetricPart,i:number)=>'mc-'+(part.tone||colors[i%colors.length]);
function percentage(value:number,total:number){
  if(!total)return '—';
  if(value===total)return '100%';
  if(value===0)return '0%';
  const text=percent.format(value/total);
  if(text==='0%')return '<0,1%';
  if(text==='100%')return '>99,9%';
  return text;
}

// Use the actual circumference and shrink the gap for tiny segments.
// A single category occupies the full ring. An empty dataset has no colored arc.
export function metricSlices(parts:MetricPart[]){
  const total=parts.reduce((n,p)=>n+p.value,0);
  const length=2*Math.PI*54;
  let offset=0;
  return parts.map(({value})=>{
    const size=total?value/total*length:0;
    const gap=value===total?0:Math.min(3.2,size*.16);
    const start=offset+gap/2;
    offset+=size;
    return {start,draw:size-gap,length};
  });
}

function Ring({parts,selected}:{parts:MetricPart[];selected:number}){
  const id=useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const slices=metricSlices(parts);
  return <svg className="mc-ring" viewBox="0 0 144 144" fill="none" aria-hidden="true" focusable="false">
    <defs>
      {parts.map((p,i)=><linearGradient id={'mc-'+id+'-'+i} className={toneClass(p,i)} key={i} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="var(--mc-hi)"/>
        <stop offset="0.52" stopColor="var(--mc-color)"/>
        <stop offset="1" stopColor="var(--mc-low)"/>
      </linearGradient>)}
    </defs>
    <circle cx="72" cy="72" r="68" pathLength={120} strokeDasharray=".33 1.67" className="mc-ticks" strokeWidth="3"/>
    <circle cx="72" cy="72" r="54" strokeWidth="14" className="mc-track"/>
    <circle cx="72" cy="72" r="42" className="mc-hairline"/>
    <g transform="rotate(-90 72 72)">
      {slices.map(({draw,start,length},i)=>draw>0&&<circle key={i} cx="72" cy="72" r="54"
        className={'mc-arc '+toneClass(parts[i],i)} opacity={selected<0||selected===i?1:.33}
        stroke={'url(#mc-'+id+'-'+i+')'} strokeWidth={selected===i?17:14}
        strokeDasharray={draw+' '+(length-draw)} strokeDashoffset={-start}/>)}
    </g>
  </svg>;
}

// Keep the endpoints on the original observations, including the first and last day.
// Bézier handles stay between samples, so the curve never invents a peak.
export function volumeCurve(values:number[],max:number){
  if(values.length<2||!Number.isFinite(max)||max<=0)return '';
  const dx=580/(values.length-1);
  const xy=(n:number)=>Math.round(n*100)/100;
  const y=(n:number)=>xy(100-100*values[n]/max);
  return values.reduce((path,_,i)=>i===0?'M0 '+y(0):
    path+' C'+xy(dx*(i-2/3))+' '+y(i-1)+' '+xy(dx*(i-1/3))+' '+y(i)+' '+xy(dx*i)+' '+y(i),'');
}
function validSeries(p:MetricPart) {
  return (p.series?.length===30||p.series?.length===12)&&p.series.every(v=>Number.isSafeInteger(v)&&v>=0)
    &&p.series.reduce((a,b)=>a+b,0)<=p.value;
}
export function volumeSeries(parts:MetricPart[]){
  const length=parts[0]?.series?.length;
  if(!length||!parts.every(p=>validSeries(p)&&p.series?.length===length))return;
  return Array.from({length},(_,i)=>parts.reduce((n,p)=>n+p.series![i],0));
}
const periodText=(points:number)=>points===12?'últimos 12 meses':'últimos 30 dias';
function MiniLine({values}:{values:number[]}){
  const peak=Math.max(1,...values);
  const line=volumeCurve(values,peak);
  const count=values.reduce((a,b)=>a+b,0);
  return <svg className="mc-spark" viewBox="0 -8 580 116" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <title>{format.format(count)+(count===1?' registro nos ':' registros nos ')+periodText(values.length)}</title>
    <path d={line+' L580 100 H0Z'} fill="currentColor" fillOpacity=".07"/>
    <path d={line} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" vectorEffect="non-scaling-stroke" fill="none"/>
  </svg>;
}
const averageFormat=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
export function movingAverage(values:number[],size:number){
  return values.map((_,i)=>{
    const days=values.slice(Math.max(0,i-size+1),i+1);
    return days.reduce((a,b)=>a+b,0)/days.length;
  });
}
function ActivityLines({values,title,end}:{values:number[];title:string;end?:string}){
  const [cursor,setCursor]=useState<number|null>(null);
  const peak=Math.max(...values);
  const max=Math.max(1,peak);
  const monthly=values.length===12;
  const average=movingAverage(values,monthly?3:7);
  const windowLabel=monthly?'3 meses':'7 dias';
  const volumeLabel=monthly?'mensal':'diário';
  const index=cursor===null||cursor>=values.length?values.indexOf(peak):cursor;
  const endDate=Date.parse((end||belemToday())+'T12:00:00Z');
  const day=(i:number)=>{
    if(monthly){
      const end=new Date(endDate);
      const d=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+i-11,1));
      return ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][d.getUTCMonth()]+'/'+String(d.getUTCFullYear()).slice(-2);
    }
    const d=new Date(endDate+(i-values.length+1)*86400000).toISOString();
    return d.slice(8,10)+'/'+d.slice(5,7);
  };
  const stamp=day(index);
  const daily=format.format(values[index]);
  const mean=averageFormat.format(average[index]);
  return <div className="mc-trends">
    <div className="mc-keys">
      <strong>{stamp}</strong>
      <span>{monthly?'Por mês':'Por dia'} <b>{daily}</b></span>
      <span title={'Média dos últimos '+windowLabel+' dentro do período exibido'}>Média móvel · {windowLabel} <b>{mean}</b></span>
    </div>
    <div className="mc-curves">
      <svg viewBox="0 0 580 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d={volumeCurve(values,max)+' L580 100 H0Z'} fill="var(--mc-blue)" fillOpacity=".08"/>
        <path d={volumeCurve(average,max)} fill="none" stroke="var(--mc-warm)" strokeWidth="1.8" vectorEffect="non-scaling-stroke"/>
        <path d={volumeCurve(values,max)} fill="none" stroke="var(--mc-blue)" strokeWidth="2.2" vectorEffect="non-scaling-stroke"/>
      </svg>
      <span className="mc-cursor" style={{left:index*100/(values.length-1)+'%'}}><i style={{top:100-values[index]*100/max+'%'}}/></span>
      <input type="range" min={0} max={values.length-1} value={index} aria-label={'Volume '+volumeLabel+' · '+title}
        aria-valuetext={stamp+', total '+volumeLabel+' '+daily+', média móvel '+mean}
        onChange={e=>setCursor(e.currentTarget.valueAsNumber)}
        onPointerMove={e=>{
          if(e.pointerType!=='mouse')return;
          const rect=e.currentTarget.getBoundingClientRect();
          if(rect.width)setCursor(Math.max(0,Math.min(values.length-1,Math.round((e.clientX-rect.left)/rect.width*(values.length-1)))));
        }}
        onBlur={()=>setCursor(null)} onPointerLeave={e=>{if(e.pointerType==='mouse'&&document.activeElement!==e.currentTarget)setCursor(null);}}/>
    </div>
    <div className="mc-dates">{(monthly?[0,3,6,9,11]:[0,7,14,21,29]).map(i=><span key={i}>{day(i)}</span>)}</div>
  </div>;
}
const views={
  volume:['Volume por categoria',ListFilter],
  trend:['Atividade diária',ChartSpline],
  ring:['Gráfico de rosca',ChartPie],
  bars:['Gráfico de barras',ChartNoAxesColumn],
} as const;

type FrameProps = Props & {total:number; timeline?:number[]; children:ReactNode};
function ChartFrame({title,parts,total,totalLabel='Total',variant='ring',totalHref,timeline,seriesLabel,today,children}:FrameProps){
  const [choice,setLayout]=useState<Layout>('volume');
  const layout=choice==='trend'&&!timeline?'volume':choice;
  const modes:Layout[]=timeline?['volume','trend']:['volume'];
  modes.push(variant,variant==='ring'?'bars':'ring');
  const [hover,setHover]=useState(-1);
  const [focus,setFocus]=useState(-1);
  const index=hover>=0?hover:focus;
  const selected=layout==='ring'&&parts[index]?.value>0?index:-1;
  const amount=selected<0?total:parts[selected].value;
  const number=format.format(amount);
  const label=selected<0?totalLabel:percentage(amount,total);
  const readout=<><strong style={{'--digits':Math.max(0,number.length-3)} as CSSProperties}>{number}</strong><span>{label}</span></>;
  const targetIndex=(node:EventTarget)=>Number((node as Element).closest('[data-metric-row]')?.getAttribute('data-metric-row')??-1);
  return <div className="mc-live" data-layout={layout}>
        {total>0&&<div className="mc-modes" role="group" aria-label={'Visualização de '+title}>
          {modes.map(mode=>{
            const [label,Icon]=views[mode];
            const name=mode==='trend'&&timeline?.length===12?'Atividade mensal':label;
            return <button key={mode} type="button" className="mc-mode" title={name} aria-label={name+' · '+title}
              aria-pressed={layout===mode} onClick={()=>{setLayout(mode);setHover(-1);setFocus(-1);}}>
              <Icon size={16} strokeWidth={1.9} aria-hidden="true"/>
            </button>;
          })}
        </div>}
      <div className="mc-plot">
        <div className="mc-figure">
          {layout==='ring'&&<Ring parts={parts} selected={selected}/>}
          {totalHref?<a className="mc-center" href={totalHref} aria-label={'Ver '+title+' · '+format.format(total)}>{readout}</a>:<div className="mc-center">{readout}</div>}
          {timeline&&seriesLabel&&(layout==='volume'||layout==='trend')&&<span className="mc-unit">{seriesLabel} · {periodText(timeline.length)}</span>}
        </div>
        {layout==='trend'&&timeline&&<ActivityLines values={timeline} title={title} end={today}/>}
        <div className="mc-legend" onPointerOver={event=>{if(event.pointerType!=='touch')setHover(targetIndex(event.target));}}
          onPointerLeave={()=>setHover(-1)} onFocus={event=>setFocus(targetIndex(event.target))} onBlur={()=>setFocus(-1)}>
          {children}
        </div>
      </div>
  </div>;
}

/** The same text and destinations are kept in both views, including zero counts. */
export function metricCard(props:Props,key?:string){
  const {parts,title,icon,caption,emptyText,footer}=props;
  if(!parts.length||parts.some(p=>!Number.isSafeInteger(p.value)||p.value<0))return null;
  const total=parts.reduce((acc,p)=>acc+p.value,0);
  const timeline=props.seriesLabel?volumeSeries(parts):undefined;
  return <article className="metric-chart" key={key} aria-label={title}>
    <div className="mc-inside">
      <div className="mc-heading">{icon&&<span className="mc-icon">{icon}</span>}<div>
        <h3>{title}</h3>{caption&&<p>{caption}</p>}
      </div></div>
      <ChartFrame {...props} total={total} timeline={timeline}>
    {parts.map((part,i)=>{
      const fraction=total?part.value/total:0;
      const share=percentage(part.value,total);
      const common={
        className:'mc-row '+toneClass(part,i),
        'data-metric-row':i,
        'data-positive':part.value>0,
        style:{'--mc-share':fraction*100+'%'} as CSSProperties,
      };
      const body=<>
        <span className="mc-name">{part.icon?<span className="mc-symbol" aria-hidden="true">{part.icon}</span>:<i aria-hidden="true"/>}{part.label}</span>
        {timeline&&part.series?<MiniLine values={part.series}/>:<span className="mc-gauge" aria-hidden="true"><i/></span>}
        <span className="mc-share" data-valid={total>0}>{share}</span>
        <strong className="mc-value">{format.format(part.value)}</strong>
        {(part.href||part.onClick)&&<ChevronRight className="mc-go" size={15} aria-hidden="true"/>}
        <span className="mc-rail" aria-hidden="true"><i/></span>
      </>;
      if(part.href)return <a key={part.label} {...common} href={part.href}>{body}</a>;
      if(part.onClick)return <button key={part.label} {...common} type="button" aria-pressed={part.active} onClick={part.onClick}>{body}</button>;
      return <div key={part.label} {...common}>{body}</div>;
    })}
      </ChartFrame>
      {!total&&emptyText&&<p className="mc-empty">{emptyText}</p>}
      {footer&&<div className="mc-footer">{footer}</div>}
    </div>
  </article>;
}
export default function MetricChart(props:Props){return metricCard(props);}
