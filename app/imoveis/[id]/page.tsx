import {ArrowLeft,ClipboardCheck,FileText,House,QrCode} from 'lucide-react';
import {notFound} from 'next/navigation';
import {requireOperator,recheckOperator,operatorGuard} from '../../../lib/app-access';
import {first} from '../../../lib/maintenance';
import {propertyNumber} from '../../../lib/property-number';
import {PropertyLocation} from '../../components/service-location';
import PropertyFurniture from '../../components/property-furniture';
import GuestChannelSetting from '../../components/guest-channel-setting';
import PropertyServiceSummary from '../../components/property-service-summary';
import {PropertyOccupancy} from '../../occupancy';
import PropertyPdfImports from '../../components/property-pdf-imports';
import PropertyInspections from '../../components/property-inspections';
import PropertyReturnNotices from '../../components/property-return-notices';
import '../../property-return-notices.css';
import './property-overview.css';
import Mural from '../../gestao-a-vista/mural';
export const dynamic='force-dynamic';
export const metadata={title:'Ficha do imóvel'};
export default async function Page({params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 const op=await requireOperator('/imoveis/'+encodeURIComponent(id));
 const property=await first('SELECT id,control_number,archived_at FROM properties WHERE id=? AND owner_id=?',id,op.ownerId);
 if(!property)notFound();
 await recheckOperator(op);const guard=operatorGuard(op);
 if(!await first('SELECT 1 allowed WHERE '+guard.sql,...guard.args))notFound();
 return <>
  <header className="topbar">
   <a className="brand" href="/"><img src="/mobiliza-logo-0cff20bedde7.jpeg" alt="Mobiliza Facilities"/><span>MOBILIZA GESTÃO<br/><strong>Imóveis</strong></span></a>
   <span className="clean-header-label">{op.actor.fullName||op.actor.displayName}</span>
  </header>
  <main className="shell property-sheet">
   <div className="property-overview">
    <a className="property-overview-back" href="/imoveis"><ArrowLeft size={18} aria-hidden="true"/>Voltar aos imóveis</a>
    <section className="property-overview-heading">
     <p>Ficha do imóvel</p>
     <h1>{propertyNumber(property.control_number)?'Imóvel '+propertyNumber(property.control_number):'Ficha do imóvel'}</h1>
    </section>
    <nav className="property-overview-nav no-print" aria-label="Atalhos da ficha do imóvel">
     <a className="property-overview-summary" href="#dados-imovel"><House aria-hidden="true"/>Resumo</a>
     <a href="#mobilia"><ClipboardCheck aria-hidden="true"/>Operação</a>
     <a href="#canal-solicitacoes"><QrCode aria-hidden="true"/>Solicitações</a>
     <a href="#documental-imovel"><FileText aria-hidden="true"/>Documentos</a>
    </nav>
    <PropertyReturnNotices key={id} propertyId={id}/>
   </div>
   <div id="property-detail-facade" className="property-detail-facade"/>
   <section id="dados-imovel"><PropertyLocation propertyId={id} title="Dados do imóvel" showFurnitureLink={false} facadeTargetId="property-detail-facade"/></section>
   <section id="hospedagem"><PropertyOccupancy propertyId={id}/></section>
   <section id="mobilia"><PropertyFurniture propertyId={id}/></section>
   <PropertyServiceSummary propertyId={id}/>
   <section id="vistorias-imovel"><PropertyPdfImports key={id} propertyId={id}/><PropertyInspections propertyId={id}/></section>
   <GuestChannelSetting key={id} propertyId={id}/>
   <Mural key={id} propertyId={id} propertyArchived={!!property.archived_at}/>
  </main>
 </>;
}
