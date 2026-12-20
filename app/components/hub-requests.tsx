import {ArrowUpRight,Bell,Inbox,Search,ClipboardCheck,CircleCheck,ClipboardList,ShoppingCart,Wrench} from 'lucide-react';
import {INTAKE_STATUSES} from '../../lib/request-intake-model';
import type {HubRequestRow,RequestStatus} from '../../lib/hub-requests';
import {metricCard} from './metric-chart';
import './requests-console.css';

const tones={received:'blue',reviewing:'orange',approved:'teal',linked_order:'teal',closed:'slate'} as const;
const icons={received:Inbox,reviewing:Search,linked_order:ClipboardCheck,approved:ClipboardCheck,closed:CircleCheck};
export default function HubRequests({rows,loading,query,today}:{today?:string;rows:HubRequestRow[]|undefined;loading:boolean;query:string}){
 const propertyQuery=new URLSearchParams({origem:'imovel'});
 const propertyId=new URLSearchParams(query).get('property_id');
 if(propertyId)propertyQuery.set('property_id',propertyId);
 const link=(kind:string,status='',alert='')=>{const q=new URLSearchParams(query);q.set('overview','1');q.set('kind',kind);if(status)q.set('status',status);if(alert)q.set('alert',alert);return '/solicitacoes?'+q;};
 return <section id="requests-overview" tabIndex={-1} className="hub-requests" aria-label="Solicitações de manutenção e orçamentos" aria-busy={loading}>
 <div className="hub-requests-heading"><h2><ClipboardList size={20}/>Solicitações recebidas</h2><a href={'/solicitacoes?'+new URLSearchParams(query)+(query?'&':'')+'overview=1'}>Formulários gerais <ArrowUpRight size={16}/></a></div>
 <p className="hub-request-note"><a href={'/solicitacoes?'+propertyQuery.toString()}>Canais por imóvel (QR)</a> · Solicitações enviadas pelo canal do imóvel ficam nesta fila.</p>
 {!rows?<p className="hub-chart-empty" role="status">{loading?'Consultando solicitações…':'Solicitações indisponíveis. Atualize o resumo.'}</p>:<div className="hub-request-grid">{rows.map(row=>{
   const maintenance=row.kind==='maintenance';
   const statuses:RequestStatus[]=['received','reviewing',maintenance?'linked_order':'approved','closed'];
   const recent=statuses.some(status=>row.daily?.[status].some(count=>count>0));
   const series=recent||!row.monthly?row.daily:row.monthly;
   return metricCard({
     title:maintenance?'Solicitações de manutenção':'Compras / orçamentos',
     totalLabel:row.total===1?'solicitação':'solicitações',
     totalHref:link(row.kind),
     icon:maintenance?<Wrench size={18} aria-hidden="true"/>:<ShoppingCart size={18} aria-hidden="true"/>,
     seriesLabel:'Entradas',today,
     parts:statuses.map(status=>{
       const Icon=icons[status];
       return {label:INTAKE_STATUSES[status],value:row.statuses[status],tone:!maintenance&&status==='received'?'orange':tones[status],
         href:link(row.kind,status),icon:<Icon size={17}/>,series:series?.[status]};
     }),
     emptyText:'Nenhuma solicitação neste recorte.',
     footer:row.total>0&&<div className="hub-request-alerts" aria-label="Alertas das solicitações">{row.statuses.received>0&&<a href={link(row.kind,'received')}><Bell size={16}/><span>{row.statuses.received} recebida{row.statuses.received===1?'':'s'} para análise</span><ArrowUpRight size={15}/></a>}{row.past_due>0&&<a className="hub-request-late" href={link(row.kind,'','past_due')}><Bell size={16}/><span>{row.past_due} com data necessária passada</span><ArrowUpRight size={15}/></a>}{row.due_today>0&&<a href={link(row.kind,'','due_today')}><Bell size={16}/><span>{row.due_today} com data necessária hoje</span><ArrowUpRight size={15}/></a>}{!row.statuses.received&&!row.past_due&&!row.due_today&&<p className="hub-request-note">Sem alertas neste recorte.</p>}</div>,
   },row.kind);
 })}</div>}
 <p className="hub-request-note">Os totais incluem todo o recorte. As linhas mostram quando os pedidos de cada situação atual chegaram, no horário de Belém. Os alertas consideram a data necessária das compras em aberto.{query?' O recorte considera imóveis vinculados e conferidos.':' Pedidos ainda sem vínculo aparecem apenas para a gestão global.'}</p>
 </section>;
}
