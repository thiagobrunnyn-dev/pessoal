import {certificateFormValues,foldText,parseServiceCertificate,pdfItemsToLines,type PdfTextItem} from './service-certificate';
import {combineReports,parseServiceReport,type ReportPreview} from './service-report-prefill';

export type CertificateSuggestion={address:string;notes:string;page:number;warnings:string[]};
type CertificatePreview={report:ReportPreview;certificate?:CertificateSuggestion};

function applyCertificate(report:ReportPreview,input:string|readonly string[],page:number,fromOcr=false):CertificatePreview{
 if(report.siteConflict)return {report};
 const reading=parseServiceCertificate(input);
 if(!reading.recognized||!reading.serviceKind||report.conflicts.includes('service_kind')||report.conflicts.includes('certificate_number')
    ||report.fields.service_kind&&report.fields.service_kind.value!==reading.serviceKind)return {report};
 const {notes,area}=certificateFormValues(reading);
 const fields={...report.fields};
 // Use the strict, labelled reader for dates, address and OS. The layout
 // reader also accepts date prefixes, the first address and the first line.
 if(!fields.service_kind&&reading.services.length)fields.service_kind={value:reading.serviceKind,page};
 if(area&&!fields.area&&!report.conflicts.includes('area'))fields.area={value:area,page};
 if(!fromOcr&&!fields.responsible&&!report.conflicts.includes('responsible')&&reading.providerLegalName&&reading.providerTaxId)
  fields.responsible={value:reading.providerLegalName.slice(0,180),page};
 const warnings=reading.warnings.filter(warning=>{
  if(warning.startsWith('Data da realização não encontrada'))return !fields.performed_on;
  if(warning.startsWith('Vencimento não encontrado'))return !fields.due_on;
  if(warning.startsWith('Endereço do imóvel não encontrado'))return !report.site;
  if(warning.includes('sugerido o mais próximo'))return !!fields.due_on;
  return true;
 });
 return {
  report:{...report,fields,hasText:true},
  certificate:{address:report.site?.value??'',notes,page:report.site?.page??page,warnings},
 };
}

const addressKey=(value:string)=>foldText(value).replace(/[^a-z0-9]+/g,' ').trim();

/** Completa a leitura de um certificado digitalizado com o texto OCR da página selecionada. */
export function readScannedServiceCertificate(report:ReportPreview,text:string,page:number,ocrSite:ReportPreview['site']):CertificatePreview{
 if(report.siteConflict||!report.fields.service_kind||report.conflicts.includes('service_kind'))return {report};
 const interpreted=applyCertificate(report,text,page,true);
 // Só o endereço do local de serviço reconhecido pelo leitor geral pode sugerir um imóvel.
 const site=ocrSite&&report.site&&addressKey(ocrSite.value)===addressKey(report.site.value)?ocrSite:undefined;
 const certificate=interpreted.certificate;
 if(!certificate&&!site)return {report};
 return {
  report:{...interpreted.report,site:report.site},
  certificate:{address:site?.value??'',notes:certificate?.notes??'',page:site?.page??page,warnings:certificate?.warnings??[]},
 };
}

/** Interpreta o texto posicionado do mesmo PDF já aberto pelo leitor de laudos. */
export function collectServiceCertificate(){
 const pages:{page:number;lines:string[]}[]=[];
 return {
  capture(page:number,items:readonly PdfTextItem[]){
   const lines=pdfItemsToLines(items);
   if(lines.length)pages.push({page,lines});
  },
  apply(report:ReportPreview):CertificatePreview{
   const positioned=parseServiceReport(pages.map(({page,lines})=>({page,text:lines.join('\n')})));
   return applyCertificate(combineReports([report,positioned]),pages.flatMap(page=>page.lines),pages[0]?.page??1);
  }
 };
}
