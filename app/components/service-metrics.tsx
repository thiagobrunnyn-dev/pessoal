'use client';
import {belemToday} from '../../lib/dashboard-period';
import {datedParts} from './metric-series';
import {Archive, CalendarCheck, CalendarClock, FileCheck2, FileMinus2, Files} from 'lucide-react';
import {PeriodSparks, type Period} from './period-sparks';
import MetricChart from './metric-chart';

type EquipmentStatus = (due?:string) => {kind:string};
const equipmentGroups = [
  {key:'danger', label:'Vencida', tone:'red'},
  {key:'warning', label:'Próximos 5 dias', tone:'orange'},
  {key:'ok', label:'Em dia', tone:'teal'},
  {key:'neutral', label:'Sem data inicial', tone:'slate'},
] as const;

export function EquipmentMetrics({rows,status,filter,onFilter}:{
  rows:{due_date?:string}[];
  status:EquipmentStatus;
  filter:string;
  onFilter:(filter:string)=>void;
}){
  if(!rows.length)return null;
  const today=belemToday();
  const dates=datedParts(rows,item=>item.due_date,'Prazos de limpeza',today);
  const seriesLabel=rows.some(item=>item.due_date&&item.due_date>today)?undefined:dates.seriesLabel;
  return <div className="op-chart-grid">
    <MetricChart title="Prazos de limpeza" totalLabel="Centrais" variant="ring" seriesLabel={seriesLabel}
      caption="Situação dos equipamentos exibidos."
      parts={equipmentGroups.map(({key,label,tone})=>({
        label,tone,...dates.part(item=>status(item.due_date).kind===key),
        active:filter===key,onClick:()=>onFilter(filter===key?'all':key),
      }))}/>
  </div>;
}

type ServiceRow = {
  performed_on?:string;
  file_count?:number;
  is_current?:number | boolean;
  due_on?:string | null;
  due_confirmed?:number | boolean;
};

type ServiceSelection={rows:ServiceRow[];archived:boolean};
const deadline=(row:ServiceRow,today:string)=>!row.due_on||!row.due_confirmed?'unknown'
  :row.due_on<today?'past':row.due_on===today?'today':'future';

export function ServiceListMetrics({rows,archived}:ServiceSelection){
  if(!rows.length)return null;
  const today=belemToday();
  const filesMissing={label:'Sem anexo',icon:FileMinus2,tone:'orange' as const,get:(row:ServiceRow)=>Number(!(Number(row.file_count)>0)),detail:'Registros sem arquivo'};
  return <PeriodSparks rows={rows} title={archived?'Serviços arquivados':'Serviços e documentos'}
    caption="Totais da seleção e linhas por data de realização" seriesLabel="Realizações" dateOf={row=>row.performed_on}
    fields={archived?[
      {label:'Arquivados',icon:Archive,tone:'blue',get:()=>1,detail:'Realizações arquivadas'},
      {label:'Com anexo',icon:FileCheck2,tone:'teal',get:row=>Number(Number(row.file_count)>0),detail:'Registros com arquivo'},
      filesMissing,
      {label:'Data confirmada',icon:CalendarCheck,tone:'blue',get:row=>Number(deadline(row,today)!=='unknown'),detail:'Vencimento confirmado'},
    ]:[
      {label:'Realizações',icon:Files,tone:'blue',get:()=>1,detail:'Referências vigentes e histórico'},
      {label:'Vigentes',icon:FileCheck2,tone:'teal',get:row=>Number(!!row.is_current),detail:'Referências atuais'},
      {label:'Vencidas',icon:CalendarClock,tone:'orange',get:row=>Number(!!row.is_current&&deadline(row,today)==='past'),detail:'Referências atuais fora do prazo'},
      filesMissing,
    ]}>
    {period=><ServiceBreakdown rows={rows} archived={archived} period={period}/>}
  </PeriodSparks>;
}

export function ServiceBreakdown({rows,archived,period}:ServiceSelection & {period?:Period}){
  if(!rows.length)return null;
  const current=rows.filter(row=>row.is_current);
  const today=period?.today??belemToday();
  const dates=datedParts(rows,row=>row.performed_on,'Realizações',today,period?.byMonth);
  const liveDates=datedParts(current,row=>row.performed_on,'Realizações',today,period?.byMonth);

  return <div className="op-chart-grid">
    {!archived&&current.length>0&&<MetricChart title="Vencimentos" variant="ring" totalLabel="Vigentes" seriesLabel={liveDates.seriesLabel} today={today}
      caption="Somente referências vigentes. Datas de Belém."
      parts={[
        {label:'Vencidas',...liveDates.part(row=>deadline(row,today)==='past'),tone:'red'},
        {label:'Vencem hoje',...liveDates.part(row=>deadline(row,today)==='today'),tone:'orange'},
        {label:'No prazo',...liveDates.part(row=>deadline(row,today)==='future'),tone:'teal'},
        {label:'Data a confirmar',...liveDates.part(row=>deadline(row,today)==='unknown'),tone:'slate'},
      ]}/>}
    <MetricChart title="Laudos e evidências" variant="bars" totalLabel="Registros" seriesLabel={dates.seriesLabel} today={today}
      caption={archived?'Registros arquivados na seleção.':'Inclui as referências vigentes e o histórico da seleção.'}
      parts={[
        {label:'Com anexo',...dates.part(row=>Number(row.file_count)>0),tone:'blue'},
        {label:'Sem anexo',...dates.part(row=>!(Number(row.file_count)>0)),tone:'orange'},
      ]}/>
  </div>;
}
