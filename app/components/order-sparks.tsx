'use client';

import {CheckCircle2, ClipboardList, Clock3, PauseCircle} from 'lucide-react';
import {PeriodSparks} from './period-sparks';

export type OrderMetricRow={status:string; opened_on:string};
const stages=[
  {key:'open',label:'Abertas',icon:ClipboardList,tone:'blue',detail:'Aguardando início'},
  {key:'in_progress',label:'Em andamento',icon:Clock3,tone:'orange',detail:'Execução iniciada'},
  {key:'paused',label:'Paradas',icon:PauseCircle,tone:'blue',detail:'Execução interrompida'},
  {key:'completed',label:'Concluídas',icon:CheckCircle2,tone:'teal',detail:'Execução finalizada'},
] as const;

export function OrderSparks({rows,monthly,onPeriodChange}:{
  rows:OrderMetricRow[]; monthly?:boolean; onPeriodChange?:(monthly:boolean)=>void;
}){
  return <PeriodSparks rows={rows} title="Ordens por situação" caption="Todas as ordens antes dos filtros, por data de abertura"
    dateOf={row=>row.opened_on} seriesLabel="Aberturas de OS" monthly={monthly} onPeriodChange={onPeriodChange}
    fields={stages.map(({key,...field})=>({...field,get:(row:OrderMetricRow)=>Number(row.status===key)}))}/>;
}
