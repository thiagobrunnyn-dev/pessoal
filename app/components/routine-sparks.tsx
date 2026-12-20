'use client';

import {
  AlertCircle, Ban, Building2, CalendarDays, CalendarRange, CheckCircle2,
  ClipboardCheck, Clock3, RefreshCw, Repeat, Sun, Wind,
} from 'lucide-react';
import {parseCatalog, statusLabel} from '../../lib/cleaning-catalog';
import {PeriodSparks, SparkCard, type Breakdown} from './period-sparks';

export const areas={air:'Centrais',cleaning:'Limpeza',order:'Manutenção geral',mobilization:'Mobilizações'};
const queues=[
  {key:'overdue',label:'Atrasadas',detail:'Ver atrasadas',icon:AlertCircle,tone:'orange'},
  {key:'today',label:'Previstas hoje',detail:'Hoje e atrasadas',icon:CalendarDays,tone:'blue'},
  {key:'unplanned',label:'Sem previsão',detail:'Ver sem previsão',icon:Clock3,tone:'blue'},
  {key:'review',label:'Para conferir',detail:'Conferir tarefas',icon:ClipboardCheck,tone:'teal'},
] as const;
type QueueCounts=Record<typeof queues[number]['key'],number>;

export function TodaySparks({summaryByArea,view,onView}:{
  summaryByArea:Record<keyof typeof areas,QueueCounts>; view:string; onView:(view:string)=>void;
}){
  return <section className="housing-sparks hs-today" aria-label="Resumo das tarefas">
    <div className="hs-toolbar">
      <div className="hs-title"><h3>Resumo das tarefas</h3>
        <p>Totais antes dos filtros. Da esquerda para a direita, cada ponto representa uma área.</p>
      </div>
      <div className="hs-areas">{Object.values(areas).map(area=><span key={area}>{area}</span>)}</div>
    </div>
    <div className="hs-grid">{queues.map(({key,...field})=>{
      const points=(Object.keys(areas) as (keyof typeof areas)[]).map(type=>({
        name:areas[type],value:summaryByArea[type][key],
      }));
      const total=points.reduce((n,p)=>n+p.value,0);
      return <SparkCard key={key} comparison comparisonNoun="área"
        card={{...field,total,points}} action={{pressed:view===key,onClick:()=>onView(key)}}/>;
    })}</div>
  </section>;
}

type Registration={created_at?:string};
export function AirSparks({items,properties,status}:{
  items:(Registration & {due_date?:string})[]; properties:Registration[];
  status:(due?:string)=>{kind:string};
}){
  const rows=[
    ...items.map(row=>({date:row.created_at,equipment:true,kind:status(row.due_date).kind})),
    ...properties.map(row=>({date:row.created_at,equipment:false,kind:''})),
  ];
  return <div className="ac-sparks">
    <PeriodSparks rows={rows} title="Resumo das centrais" dateOf={r=>r.date} seriesLabel="Cadastros"
      caption="Situação atual antes dos filtros. As linhas mostram a data de cadastro"
      fields={[
        {label:'Equipamentos',icon:Wind,tone:'blue',detail:'Centrais cadastradas',get:r=>Number(r.equipment)},
        {label:'Imóveis',icon:Building2,tone:'teal',detail:'Todos os imóveis cadastrados',get:r=>Number(!r.equipment)},
        {label:'Vencidos',icon:Clock3,tone:'orange',detail:'Limpeza em atraso',get:r=>Number(r.kind==='danger')},
        {label:'Próximos 5 dias',icon:CalendarDays,tone:'blue',detail:'Limpeza a vencer',get:r=>Number(r.kind==='warning')},
      ]}/>
  </div>;
}

const frequencies=[
  {key:'daily',label:'Diária',icon:Sun,tone:'blue'},
  {key:'weekly',label:'Semanal',icon:Repeat,tone:'teal'},
  {key:'fortnightly',label:'Quinzenal',icon:CalendarRange,tone:'orange'},
  {key:'monthly',label:'Mensal',icon:CalendarDays,tone:'blue'},
] as const;

export function CleaningSparks({locations}:{locations:(Registration & {catalog?:string})[]}){
  const rows=locations.map(location=>({
    date:location.created_at,
    active:parseCatalog(location.catalog??'').filter(r=>r?.enabled),
  }));
  return <PeriodSparks rows={rows} title="Rotinas de limpeza" dateOf={r=>r.date} seriesLabel="Cadastros"
    caption="Rotinas ativas na busca, por data de cadastro do local"
    fields={frequencies.map(({key,...field})=>{
      const count=(row:typeof rows[number])=>row.active.filter(r=>r.frequency===key).length;
      const n=rows.filter(row=>count(row)>0).length;
      return {...field,get:count,detail:n===1?'Em 1 local':'Em '+n+' locais'};
    })}/>;
}

const outcomes=[
  {key:'completed',icon:CheckCircle2,tone:'teal',detail:'Rotina concluída'},
  {key:'with_pending',icon:AlertCircle,tone:'orange',detail:'Requer atenção'},
  {key:'in_progress',icon:RefreshCw,tone:'blue',detail:'Execução iniciada'},
  {key:'not_performed',icon:Ban,tone:'orange',detail:'Rotina não executada'},
] as const;
type CleaningRecord={service_date?:string;completion_status?:string;is_test?:number|boolean};
export function CleaningHistorySparks({records,children}:{records:CleaningRecord[];children?:Breakdown<CleaningRecord>}){
  const rows=records.filter(row=>!row.is_test);
  if(!rows.length||rows.some(row=>!outcomes.some(o=>o.key===row.completion_status)))return null;
  return <PeriodSparks rows={rows} title="Resumo do histórico" dateOf={r=>r.service_date} seriesLabel="Data do serviço"
    caption="Registros do local neste filtro, por data do serviço, sem testes"
    fields={outcomes.map(({key,...field})=>({...field,label:statusLabel(key),get:(r:CleaningRecord)=>Number(r.completion_status===key)}))}>
    {children}
  </PeriodSparks>;
}
