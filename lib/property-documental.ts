export const PROPERTY_DOCUMENT_CATEGORIES = [
 'AVCB', 'ACPS dos Bombeiros', 'Alvará sanitário', 'Dispensa de alvará sanitário',
 'Alvará de funcionamento', 'SPDA', 'ART / RRT', 'Contrato e aditivos',
 'Certidões e licenças', 'Plantas e projetos', 'Outros',
] as const;

export type PropertyDocumentCategory = typeof PROPERTY_DOCUMENT_CATEGORIES[number];
export const DOCUMENT_BATCH_LIMIT=10;
export const DOCUMENT_FILE_LIMIT=12*1024*1024;

export function suggestPropertyDocument(filename:string):{title:string;category:PropertyDocumentCategory;review:boolean}{
 const title=filename.replace(/\.pdf$/i,'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,160)||'Documento';
 const words=title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const matches:PropertyDocumentCategory[]=[];
 if(/\b(avcb)\b/.test(words))matches.push('AVCB');
 if(/\bacps\b/.test(words))matches.push('ACPS dos Bombeiros');
 if(/\bdispensa\b/.test(words)&&/\bsanitari[oa]\b/.test(words))matches.push('Dispensa de alvará sanitário');
 else if(/\b(?:alvara|licenca)(?: de)? sanitari[oa]\b/.test(words))matches.push('Alvará sanitário');
 if(/\balvara(?: de)? funcionamento\b/.test(words))matches.push('Alvará de funcionamento');
 if(/\bspda\b/.test(words))matches.push('SPDA');
 if(/\b(?:art|rrt)\b/.test(words))matches.push('ART / RRT');
 if(/\b(?:contrato|aditivo)\b/.test(words))matches.push('Contrato e aditivos');
 if(/\b(?:planta|projeto)\b/.test(words)&&!matches.includes('SPDA'))matches.push('Plantas e projetos');
 const review=matches.length!==1;
 return {title,category:review?'Outros':matches[0],review};
}
export function propertyDocumentForm(propertyId:string,row:{id:string;title:string;category:PropertyDocumentCategory;file:File}){
 const form=new FormData();
 form.set('action','create');form.set('request_id',row.id);form.set('confirmed','yes');
 form.set('property_id',propertyId);form.set('title',row.title.trim());form.set('category',row.category);form.set('pdf',row.file);
 return form;
}
export async function uploadPropertyDocument(form:FormData,send:typeof fetch=fetch):Promise<{state:'saved'|'failed'|'uncertain';message?:string}>{
 try{
  const r=await send('/api/mural',{method:'POST',body:form,signal:AbortSignal.timeout(30000)});
  const rejected=[400,401,403,404,409,413,415,422,429].includes(r.status);
  let body:{id?:string;error?:string}={};
  try{body=await r.json();}catch{}
  if(r.ok&&body?.id)return {state:'saved'};
  if(rejected)return {state:'failed',message:body?.error||'Envio recusado. Confira este PDF.'};
  return {state:'uncertain',message:'Envio não confirmado. Use Conferir envios sem duplicar o arquivo.'};
 }catch{
  return {state:'uncertain',message:'Envio não confirmado. Use Conferir envios sem duplicar o arquivo.'};
 }
}
