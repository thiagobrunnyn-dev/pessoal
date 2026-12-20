'use client';

import {useState} from 'react';
import {ArrowUpRight,ChartColumn,ChevronDown,ChevronLeft,ChevronRight,List} from 'lucide-react';
import type {HubSummary,OccupancyChartRow,ServiceSource,ServiceStatus} from '../../lib/hub-data';
import type {RequestStatus} from '../../lib/hub-requests';
import {HubDonut,type VisualPart} from './hub-visuals';
import './executive-charts.css';

const sources: {key:ServiceSource; label:string; href:string}[] = [
  {key:'orders', label:'Manutenção geral', href:'/ordens'},
  {key:'air', label:'Centrais de ar', href:'/centrais'},
  {key:'cleaning', label:'Limpeza', href:'/limpeza'},
];
const statusLabels: Record<ServiceStatus,string> = {
  open:'Abertos', in_progress:'Em andamento', pending:'Com pendência / parados',
  evidence_pending:'Aguardando evidência', completed:'Concluídos', not_performed:'Não realizados',
};
const requestLabels: Record<RequestStatus,string> = {
  received:'Recebidas', reviewing:'Em análise', linked_order:'Encaminhadas para OS',
  approved:'Compras aprovadas', closed:'Encerradas',
};
const pageSize = 8;
const propertyUrl = (row:OccupancyChartRow) => '/ocupacao?property_id='+encodeURIComponent(row.property_id);
const propertyNumber = (row:OccupancyChartRow) => row.control_number===null ? null : String(row.control_number).padStart(2,'0');
const propertyLabel = (row:OccupancyChartRow) => [propertyNumber(row),row.name].filter(Boolean).join(' · ');
const percentage = (count:number,total:number) => total ? Math.round(100*count/total)+'%' : '—';
const occupiedBeds = (n:number) => n+(n===1?' ocupada':' ocupadas');
const availableBeds = (n:number) => n+(n===1?' disponível':' disponíveis');

function PropertyList({rows}:{rows:OccupancyChartRow[]}) {
  return <div className="hub-occupancy-plot" role="region" tabIndex={0} aria-label="Ocupação de todos os imóveis">
    {rows.map(row=><a key={row.property_id} className="hub-occupancy-row" href={propertyUrl(row)}>
      <span className="hub-chart-row-heading"><span>{propertyLabel(row)}</span>
        <strong>{row.guests}<span>{row.guests===1?' ocupada':' ocupadas'}</span></strong>
      </span>
      <span className={'hub-chart-track'+(row.capacity===null?' capacity-unknown':'')} aria-hidden="true">
        {!!row.capacity&&<>
          <span className="beds-used" style={{width:100*row.guests/row.capacity+'%'}}/>
          <span className="beds-free" style={{width:100*(row.available??0)/row.capacity+'%'}}/>
        </>}
      </span>
      <span className="hub-chart-row-meta">{row.available===null?'Capacidade a confirmar':
        availableBeds(row.available)+' · '+row.capacity+(row.capacity===1?' vaga confirmada':' vagas confirmadas')}</span>
    </a>)}
  </div>;
}

// Put properties with guests first. Page through every property with a known, positive capacity.
function PropertyChart({rows}:{rows:OccupancyChartRow[]}) {
  const [page,setPage] = useState(0);
  const [selected,setSelected] = useState(0);
  const start = Math.min(page,Math.ceil(rows.length/pageSize)-1)*pageSize;
  const visible = rows.slice(start,start+pageSize);
  const active = visible[selected] ?? visible[0];
  const peak = Math.max(...visible.map(row=>row.capacity!));
  const step = Math.ceil(peak/4);
  const unit = 10**Math.floor(Math.log10(step));
  const scale = Math.ceil(step/unit)*unit*4;
  function turnPage(direction:number) {
    setPage((start/pageSize)+direction);
    setSelected(0);
  }
  return <>
    <div className="beds-plot" role="group" aria-label="Vagas por número do imóvel, em ordem de hóspedes e capacidade">
      <div className="beds-grid" aria-hidden="true">
        {[4,3,2,1,0].map(tick=><span key={tick}>{tick*scale/4}</span>)}
      </div>
      {visible.map((row,index)=>
        <button key={row.property_id} type="button" className="beds-column"
          aria-label={propertyLabel(row)+', '+occupiedBeds(row.guests)+' e '+availableBeds(row.available!)}
          aria-pressed={active===row}
          onFocus={()=>setSelected(index)} onClick={()=>setSelected(index)}
          onPointerEnter={event=>{if(event.pointerType==='mouse')setSelected(index);}}>
          <span className="beds-stack" style={{height:100*row.capacity!/scale+'%'}}>
            <b>{row.capacity}</b>
            {!!row.available&&<span className="beds-free" style={{flexGrow:row.available}}/>}
            {!!row.guests&&<span className="beds-used" style={{flexGrow:row.guests}}/>}
          </span>
          <span className="beds-number">{propertyNumber(row)??'S/N'}</span>
        </button>)}
    </div>
    <div className="beds-caption">
      <a className="beds-selected" href={propertyUrl(active)}>
        <strong>{propertyLabel(active)} <ArrowUpRight size={15}/></strong>
        <span>{occupiedBeds(active.guests)} · {availableBeds(active.available!)}</span>
      </a>
      {rows.length>pageSize&&<div className="beds-pager">
        <button type="button" aria-label="Imóveis anteriores" onClick={()=>turnPage(-1)} disabled={start===0}><ChevronLeft size={17}/></button>
        <small aria-live="polite">{start/pageSize+1} / {Math.ceil(rows.length/pageSize)}</small>
        <button type="button" aria-label="Próximos imóveis" onClick={()=>turnPage(1)} disabled={start+pageSize>=rows.length}><ChevronRight size={17}/></button>
      </div>}
    </div>
  </>;
}

function Occupancy({rows,loading}:{rows?:OccupancyChartRow[]; loading:boolean}) {
  const [list,setList] = useState(false);
  const confirmed = (rows??[]).filter(row=>row.capacity!==null&&row.capacity>0)
    .sort((a,b)=>b.guests-a.guests||b.capacity!-a.capacity!);
  const capacity = confirmed.reduce((sum,row)=>sum+row.capacity!,0);
  const guests = confirmed.reduce((sum,row)=>sum+row.guests,0);
  const showList = list||!capacity;
  return <article className="hub-chart-panel beds-panel" aria-labelledby="occupancy-chart-title">
    <header className="chart-toolbar">
      <h2 id="occupancy-chart-title">Ocupação por imóvel</h2>
      <div className="chart-switch" role="group" aria-label="Visualização de ocupação">
        <button type="button" aria-pressed={!showList} disabled={!capacity} title="Gráfico de vagas confirmadas"
          aria-label="Gráfico de vagas confirmadas" onClick={()=>setList(false)}><ChartColumn size={18}/></button>
        <button type="button" aria-pressed={showList} title="Lista de todos os imóveis"
          aria-label="Lista de todos os imóveis" onClick={()=>setList(true)}><List size={18}/></button>
      </div>
    </header>
    {!rows?<p className="hub-chart-empty" role="status">{loading?'Carregando ocupação…':'Ocupação indisponível. Atualize para consultar.'}</p>
     :!rows.length?<p className="hub-chart-empty">Sem registros de imóveis.</p>
     :<>
      {capacity>0?<div className="beds-overview">
        <a href="/ocupacao"><strong>{percentage(guests,capacity)}</strong> <span>{guests} de {capacity} vagas confirmadas</span></a>
        <div className="beds-legend"><span><i className="beds-used"/>Ocupadas</span><span><i className="beds-free"/>Disponíveis</span></div>
      </div>:<p className="hub-chart-note">Sem vagas com capacidade positiva confirmada.</p>}
      {showList?<PropertyList rows={rows}/>:<PropertyChart rows={confirmed}/>}
    </>}
  </article>;
}

function Breakdown({data,loading}:{data:HubSummary|null; loading:boolean}) {
  const [services,setServices] = useState(false);
  const [focused,setFocused] = useState<string|null>(null);
  const serviceRows = data?.charts?.services;
  const parts:VisualPart[]|undefined = services
    ? serviceRows?.map(row=>({key:row.status,label:statusLabels[row.status],value:row.total,tone:'status-'+row.status}))
    : data?.requests && (Object.keys(requestLabels) as RequestStatus[]).map(key=>({
        key,label:requestLabels[key],tone:'status-'+key,
        value:data.requests.reduce((sum,row)=>sum+(row.statuses[key]??0),0),
      }));
  const total = parts?.reduce((sum,part)=>sum+part.value,0)??0;
  const active = parts?.find(part=>part.key===focused);
  const label = services?'Serviços':'Solicitações';
  return <article className="hub-chart-panel breakdown" aria-label={label+' por situação'}>
    <header className="chart-toolbar">
      <div className="chart-switch" role="group" aria-label="Distribuição por situação">
        <button type="button" aria-pressed={!services} onClick={()=>{setServices(false);setFocused(null);}}>Solicitações</button>
        <button type="button" aria-pressed={services} onClick={()=>{setServices(true);setFocused(null);}}>Serviços</button>
      </div>
      {services?<a href="/hoje" aria-label="Ver tarefas de hoje"><ArrowUpRight size={20}/></a>:
        <button type="button" aria-label="Detalhar solicitações" onClick={()=>{
          const target=document.getElementById('requests-overview');
          target?.focus({preventScroll:true});
          target?.scrollIntoView({block:'start'});
        }}><ArrowUpRight size={20}/></button>}
    </header>
    {!parts?<p className="hub-chart-empty" role="status">{loading?'Consultando registros…':'Dados indisponíveis. Atualize para consultar.'}</p>
    :total===0?<p className="hub-chart-empty">Sem registros de {label.toLowerCase()}.</p>
    :<>
      <div className="breakdown-body hub-service-by-status">
        <div className="breakdown-dial">
          <HubDonut key={label} parts={parts} size={152} stroke={17}>
            <strong>{active?percentage(active.value,total):total}</strong>
            <span>{active?active.label:label.toLowerCase()}</span>
          </HubDonut>
        </div>
        <div className="breakdown-keys" onMouseLeave={()=>setFocused(null)} onBlur={()=>setFocused(null)}>
          {parts.map(part=>{
            const row=serviceRows?.find(item=>item.status===part.key);
            return <details key={part.key} name="breakdown" onToggle={event=>{
              if(event.currentTarget.open)setFocused(part.key);
            }}>
              <summary onMouseEnter={()=>setFocused(part.key)} onFocus={()=>setFocused(part.key)}>
                <i className={'chart-status-'+part.key}/><span>{part.label}</span><strong>{part.value}</strong>
                <ChevronDown size={15} aria-hidden="true"/>
              </summary>
              <div className="hub-chart-source-detail">
                {row?sources.map(source=><a href={source.href} key={source.key}>{source.label}<strong>{row[source.key]}</strong></a>)
                :data?.requests.map(item=>{
                  const count=item.statuses[part.key as RequestStatus]??0;
                  if((item.kind==='maintenance'&&part.key==='approved')||(item.kind==='purchase'&&part.key==='linked_order'))return null;
                  const params=new URLSearchParams({overview:'1',kind:item.kind,status:part.key});
                  for(const [key,value] of Object.entries(data.filters))if(value)params.set(key,value);
                  return <a key={item.kind} href={'/solicitacoes?'+params}>
                    {item.kind==='maintenance'?'Manutenção':'Compras'}<strong>{count}</strong>
                  </a>;
                })}
              </div>
            </details>;
          })}
        </div>
      </div>
      {services&&<div className="services-note">
        {data?.pending&&data.pending.total>0&&<details className="hub-service-regions">
          <summary>{data.pending.total} pendentes por área</summary>
          <ul className="hub-service-split">{sources.map(source=><li key={source.key}>
           <a href={source.href}>{source.label}<strong>{data.pending[source.key]}</strong></a>
          </li>)}</ul>
        </details>}
        <p className="hub-chart-note">OS atuais e último registro real de cada central ou local/frequência de limpeza. Conclusão declarada pela equipe. A fila de evidências inclui apenas pendências registradas.</p>
      </div>}
    </>}
  </article>;
}

export default function HubCharts({data,loading=false}:{data:HubSummary|null;loading?:boolean}){
  return <section className="hub-charts" aria-label="Gráficos da operação" aria-busy={loading}>
    <Occupancy rows={data?.charts?.occupancy} loading={loading}/>
    <Breakdown data={data} loading={loading}/>
  </section>;
}
