'use client';

import {BedDouble, Building2, ClipboardCheck, ClipboardList, DoorOpen, House, Landmark, Link2Off, Users, type LucideIcon} from 'lucide-react';
import type {OccupancyMetrics, OccupancyPropertySummary} from '../../lib/occupancy';
import {PeriodSparks, SparkCard, type Breakdown, type Card} from './period-sparks';

const format=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const count=(n:number)=>format.format(n);
const propertiesText=(n:number)=>count(n)+(n===1?' imóvel':' imóveis');
const profilesText=(n:number)=>count(n)+(n===1?' cadastro':' cadastros');

type Registration={created_at?:string|null};
type Property=Registration&{declared_slots?:number|null; confirmed_room_capacity?:number|null; state_code?:string|null};
type Guest=Registration&{assignment_unavailable?:boolean; client_id?:string|null; cost_center_id?:string|null};

export function PropertySparks({properties,children}:{properties:Property[]; children?:Breakdown<Property>}){
  const declared=properties.filter(p=>p.declared_slots!=null).length;
  const confirmed=properties.filter(p=>p.confirmed_room_capacity!=null).length;
  return <PeriodSparks dateOf={row=>row.created_at} seriesLabel="Cadastros" rows={properties} title="Imóveis e vagas" caption="Totais da seleção e linhas por data de cadastro do imóvel"
    fields={[
      {label:'Imóveis',tone:'blue',icon:Building2,get:()=>1,detail:'Cadastros na lista atual'},
      {label:'Vagas declaradas',tone:'orange',icon:ClipboardList,get:p=>p.declared_slots??null,detail:count(declared)+' de '+propertiesText(properties.length)+' com declaração'},
      {label:'Vagas confirmadas',tone:'teal',icon:BedDouble,get:p=>p.confirmed_room_capacity??null,detail:'Capacidade de '+count(confirmed)+' de '+propertiesText(properties.length)},
      {label:'A confirmar',tone:'orange',icon:ClipboardCheck,get:p=>Number(p.confirmed_room_capacity==null),detail:'Imóveis com capacidade pendente'},
    ]}>{children}</PeriodSparks>;
}

export function GuestSparks({profiles,children}:{profiles:Guest[]; children?:Breakdown<Guest>}){
  const hidden=profiles.filter(p=>p.assignment_unavailable).length;
  const visible=(p:Guest,value:boolean)=>p.assignment_unavailable?null:Number(value);
  return <PeriodSparks dateOf={row=>row.created_at} seriesLabel="Cadastros" rows={profiles} title="Hóspedes e vínculos" caption="Vínculos atuais por data de cadastro do hóspede"
    fields={[
      {label:'Hóspedes',tone:'blue',icon:Users,get:()=>1,detail:hidden?profilesText(hidden)+' sem acesso ao vínculo':'Cadastros na lista atual'},
      {label:'Com cliente',tone:'teal',icon:Building2,get:p=>visible(p,!!p.client_id),unavailable:'Indisponível',detail:'Cliente informado'},
      {label:'Com centro de custo',tone:'blue',icon:Landmark,get:p=>visible(p,!!p.cost_center_id),unavailable:'Indisponível',detail:'Centro de custo informado'},
      {label:'A completar',tone:'orange',icon:Link2Off,get:p=>visible(p,!p.client_id||!p.cost_center_id),unavailable:'Indisponível',detail:'Falta cliente ou centro de custo'},
    ]}>{children}</PeriodSparks>;
}

export function OccupancySparks({properties,metrics}:{properties:OccupancyPropertySummary[]; metrics:OccupancyMetrics}){
  const ordered=[...properties].sort((a,b)=>(a.control_number??Infinity)-(b.control_number??Infinity)||a.name.localeCompare(b.name,'pt-BR'));
  const make=(key:'capacity_total'|'occupied_count'|'available_count'|'occupancy_rate', label:string, icon:LucideIcon, tone:Card['tone']):Card=>{
    const points=ordered.flatMap(p=>p[key]==null?[]:[{name:p.control_number==null?p.name:'Imóvel '+p.control_number,value:p[key]}]);
    const detail=points.length===ordered.length?'Todos os imóveis ativos':propertiesText(points.length)+' de '+count(ordered.length)+' com dados';
    return {label,icon,tone,points,detail,total:metrics[key],unit:key==='occupancy_rate'?'%':'',
      unavailable:key==='occupancy_rate'&&metrics.capacity_total===0?'Sem vagas':'A confirmar'};
  };
  const cards=[
    make('capacity_total','Vagas confirmadas',BedDouble,'blue'),
    make('occupied_count','Ocupações registradas',Users,'orange'),
    make('available_count','Vagas livres',DoorOpen,'teal'),
    make('occupancy_rate','Ocupação',House,'blue'),
  ];
  return <div className="housing-sparks hs-occupancy">
    <div className="hs-grid">{cards.map(card=><SparkCard key={card.label} card={card} comparison/>)}</div>
    <p className="hs-note">Cada ponto representa um imóvel ativo, em ordem de número. A linha inclui apenas os imóveis com o indicador confirmado.</p>
  </div>;
}
