'use client';

import {parsePhotoServiceReport,parseServiceReport,selectPhotoServiceReport,type ReportField,type ReportPreview} from './service-report-prefill';

import {collectServiceCertificate,readScannedServiceCertificate,type CertificateSuggestion} from './service-certificate-extract';

export type ServiceReportReading=ReportPreview&{certificate?:CertificateSuggestion};

const coreFields:ReportField[]=['service_kind','performed_on','due_on','responsible','certificate_number'];

/** A second reading can fill a gap, but conflicting readings require manual review. */
function combineReadings(text:ReportPreview,ocr:ReportPreview):ReportPreview {
 const siteKey=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 if(text.siteConflict||ocr.siteConflict||text.site&&ocr.site&&siteKey(text.site.value)!==siteKey(ocr.site.value))
  return {fields:{},conflicts:[],hasText:true,siteConflict:true,site:text.site};
 if(!ocr.hasText)return text;
 if(!text.hasText)return ocr;
 const fields={...text.fields};
 const conflicts=new Set([...text.conflicts,...ocr.conflicts]);
 for(const key of Object.keys(ocr.fields) as ReportField[]){
  const value=ocr.fields[key]!;
  const previous=fields[key];
  if(previous&&previous.value.toLocaleLowerCase('pt-BR')!==value.value.toLocaleLowerCase('pt-BR'))conflicts.add(key);
  else if(!previous)fields[key]=value;
 }
 for(const key of conflicts)delete fields[key];
 return {fields,conflicts:[...conflicts],site:text.site??ocr.site,hasText:true};
}

function readScans(photos:{text:string;confidence:number}[],pages:number[],recognizeCertificate:boolean,text?:ReportPreview,certificate?:CertificateSuggestion):ServiceReportReading{
 const readable=photos.flatMap((photo,index)=>{
  if(!(photo.confidence>=45))return [];
  const page=pages[index];
  return [{text:photo.text,page,report:parsePhotoServiceReport(photo.text,page)}];
 });
 const ocr=selectPhotoServiceReport(readable.map(photo=>photo.report));
 const report=text?combineReadings(text,ocr):ocr;
 if(report.siteConflict||report.conflicts.includes('certificate_number')||report.conflicts.includes('service_kind'))return report;
 if(!recognizeCertificate||certificate)return {...report,certificate};
 const page=ocr.site?.page??ocr.fields.service_kind?.page;
 const selected=readable.find(photo=>photo.report===ocr)??readable.find(photo=>photo.page===page);
 if(!selected)return report;
 const scan=readScannedServiceCertificate(report,selected.text,selected.page,ocr.site);
 return {...scan.report,certificate:scan.certificate};
}

export async function readServiceReport(files:readonly File[],signal:AbortSignal,onProgress:(label:string)=>void,recognizeCertificate=false):Promise<ServiceReportReading>{
 const pdf=files.find(file=>file.type==='application/pdf');
 if(!pdf){
  onProgress('Preparando a leitura da foto…');
  const {readServicePhotos}=await import('./service-photo-ocr');
  const photos=await readServicePhotos(files,signal,i=>onProgress(`Lendo foto ${i} de ${files.length}…`));
  if(signal.aborted)throw new Error('Leitura interrompida.');
  return readScans(photos,photos.map((_,index)=>index+1),recognizeCertificate);
 }

 onProgress('Lendo o texto do PDF…');
 const {readLocalPdf}=await import('./inspection-pdf-extract');
 let text:ReportPreview={fields:{},conflicts:[],hasText:false};
 const collector=recognizeCertificate?collectServiceCertificate():undefined;
 let certificate:CertificateSuggestion|undefined;
 const {images}=await readLocalPdf(pdf,{signal,onCertificateText:collector?.capture,pagesToRender:pages=>{
  text=parseServiceReport(pages);
  if(collector)({report:text,certificate}=collector.apply(text));
  if(text.siteConflict||text.conflicts.includes('service_kind')||coreFields.every(key=>text.fields[key])&&pages.every(page=>page.text.trim()))return [];
  onProgress('Preparando as páginas do PDF para leitura…');
  // Scan the likely service pages and image-only pages first; up to three per attachment.
  const likely=new Set(Object.values(text.fields).map(field=>field.page));
  return [...pages.filter(p=>likely.has(p.page)),...pages.filter(p=>!p.text.trim()),...pages].map(p=>p.page);
 }});
 if(!images.length||signal.aborted)return {...text,certificate};
 try{
  const {readServicePhotos}=await import('./service-photo-ocr');
  const photos=await readServicePhotos(images.map(page=>page.image),signal,i=>onProgress(`Lendo página ${images[i-1].page} do PDF…`));
  if(signal.aborted)throw new Error('Leitura interrompida.');
  return readScans(photos,images.map(image=>image.page),recognizeCertificate,text,certificate);
 }catch(error){
  if(signal.aborted)throw error;
  return {...text,certificate};
 }
}
