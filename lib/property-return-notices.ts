import {getOperator,recheckOperator,operatorGuard,type Operator} from './app-access';
import {all,first,db,bucket,noCache,validDate,addDays} from './maintenance';
import {boundedForm,boundedJson,requireSameOrigin,RequestError} from './http-security';
import {belemToday} from './dashboard-period';
import {serviceUuid} from './property-services-model';
import {readPropertyFrontPhoto,PRIVATE_FRONT_PHOTO_HEADERS} from './property-front-photo';
import {sanitizePhoto} from './photo-privacy';
import {readMuralPdf} from './mural-pdf';

const LIMIT=4*1024*1024;
const route='/api/property-return-notices';
const missing=()=>new RequestError('Imóvel ou aviso indisponível neste acesso.',404);
const stale=()=>new RequestError('O aviso ou o imóvel mudou. Atualize a ficha e confira antes de tentar novamente.',409);
const current='p.id=r.property_id AND p.owner_id=r.owner_id AND p.state_code IS r.state_code AND p.worksite_id IS r.worksite_id AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=r.scope_version';
const selection='r.id,r.planned_on,r.responsible,r.received_by,r.received_on,r.received_time,r.recorded_at,r.notice_key IS NOT NULL has_notice';
const read=async(op:Operator,id:string,pid:string,fields:string)=>first(`SELECT ${fields} FROM property_return_notices r JOIN properties p ON ${current} WHERE r.id=? AND r.property_id=? AND r.owner_id=?`,id,pid,op.ownerId);
const member=async()=>{const op=await getOperator();if(!op||op.integrationId)throw new RequestError('Acesso restrito à equipe autorizada.',401);await allowed(op);return op;};
async function allowed(op:Operator){await recheckOperator(op);const g=operatorGuard(op);if(!await first('SELECT 1 allowed WHERE '+g.sql,...g.args))throw new RequestError('Acesso operacional encerrado.',403);}
async function property(op:Operator,id:string){
 if(!serviceUuid.test(id))throw missing();
 const p=await first('SELECT p.id,p.name,p.address,p.revision,p.archived_at,p.state_code,p.worksite_id,COALESCE(s.version,0) scope_version FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id WHERE p.id=? AND p.owner_id=?',id,op.ownerId);
 if(!p)throw missing();return p;
}
function guard(op:Operator,p:any){const a=operatorGuard(op);return {sql:a.sql+' AND EXISTS(SELECT 1 FROM properties p WHERE p.id=? AND p.owner_id=? AND p.revision=? AND p.archived_at IS NULL AND p.state_code IS ? AND p.worksite_id IS ? AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=?)',args:[...a.args,p.id,op.ownerId,p.revision,p.state_code,p.worksite_id,p.scope_version]};}
function field(v:unknown,n:number,label:string){
 if(typeof v!=='string'||!v.trim()||v.length>n||/[\u0000-\u001f\u007f]/.test(v))throw new RequestError('Confira '+label+'.');
 return v.trim();
}
function checkScope(p:any,revision:unknown,scope:unknown){
 if(p.archived_at||String(revision)!==String(p.revision)||String(scope)!==String(p.scope_version))throw stale();
}
function status(on:string,recorded:string|null,today:string){
 return recorded?'Chaves entregues':on<today?'Entrega não confirmada':on===today?'Entrega prevista para hoje':on===addDays(today,1)?'Entrega de chaves amanhã':'Devolução prevista';
}
function json(data:unknown,status=200){return Response.json(data,{status,headers:noCache});}
function response(error:unknown){
 return json({error:error instanceof RequestError?error.message:'Não foi possível confirmar a operação. Atualize a ficha e tente novamente.'},error instanceof RequestError?error.status:503);
}
export async function listReturnNotices(request:Request){try{
 const op=await member(),p=await property(op,new URL(request.url).searchParams.get('property_id')||'');
 const rows=await all(`SELECT ${selection} FROM property_return_notices r JOIN properties p ON ${current} WHERE r.owner_id=? AND r.property_id=? ORDER BY r.recorded_at IS NOT NULL,r.created_at DESC,r.id DESC LIMIT 16`,op.ownerId,p.id);
 await allowed(op);const today=belemToday();
 const latest=await property(op,p.id);if(latest.revision!==p.revision||latest.scope_version!==p.scope_version)throw stale();
 return json({property:{name:p.name,address:p.address,archived:!!p.archived_at,revision:p.revision,scopeVersion:p.scope_version},today,more:rows.length>15,notices:rows.slice(0,15).map(({has_notice,...r})=>({...r,noticeUrl:has_notice?`${route}/${r.id}/original?property_id=${encodeURIComponent(p.id)}`:null,status:status(r.planned_on,r.recorded_at,today),receiptUrl:r.recorded_at?`${route}/${r.id}/receipt?property_id=${encodeURIComponent(p.id)}`:null}))});
 }catch(e){return response(e);}}
async function legacyPlan(op:Operator,request:Request){
 const b=await boundedJson(request,1400);
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join(',')!=='id,planned_on,property_id,responsible,revision,scope_version'||typeof b.id!=='string'||!serviceUuid.test(b.id))throw new RequestError('Confira os dados da previsão.');
 const p=await property(op,field(b.property_id,36,'o imóvel'));checkScope(p,b.revision,b.scope_version);
 const day=field(b.planned_on,10,'a data prevista'),person=field(b.responsible,120,'o responsável');
 if(!validDate(day))throw new RequestError('Informe uma data prevista válida.');
 const past=()=>read(op,b.id,p.id,'r.planned_on,r.responsible,r.created_by');
 const same=(x:any)=>x?.planned_on===day&&x.responsible===person&&x.created_by===op.actor.userId;
 const existing=await past();if(existing){if(!same(existing))throw stale();await allowed(op);return json({id:b.id});}
 const g=guard(op,p);
 const result=await db().prepare(`INSERT INTO property_return_notices(id,owner_id,property_id,state_code,worksite_id,scope_version,planned_on,responsible,created_by,created_at)
 SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${g.sql} AND NOT EXISTS(SELECT 1 FROM property_return_notices WHERE id=? OR (owner_id=? AND property_id=? AND scope_version=? AND recorded_at IS NULL))`)
 .bind(b.id,op.ownerId,p.id,p.state_code,p.worksite_id,p.scope_version,day,person,op.actor.userId,new Date().toISOString(),...g.args,b.id,op.ownerId,p.id,p.scope_version).run();
 await allowed(op);
 if(!result.meta.changes&&!same(await past()))throw new RequestError('Já existe previsão em aberto ou o imóvel mudou. Atualize a ficha.',409);
 return json({id:b.id});
}
function validateForm(f:FormData,fields:string[],message:string){
 const keys=new Set(fields);
 for(const k of f.keys())if(!keys.has(k)||f.getAll(k).length!==1)throw new RequestError(message);
}
async function plan(op:Operator,f:FormData){
 validateForm(f,['id','property_id','revision','scope_version','planned_on','responsible','notice'],'Confira os campos do aviso.');
 const id=field(f.get('id'),36,'o aviso');if(!serviceUuid.test(id))throw missing();
 const p=await property(op,field(f.get('property_id'),36,'o imóvel'));checkScope(p,f.get('revision'),f.get('scope_version'));
 const day=field(f.get('planned_on'),10,'a data prevista'),person=field(f.get('responsible'),120,'o responsável');
 if(!validDate(day))throw new RequestError('Informe uma data prevista válida.');
 const file=await receiptFile(f.get('notice'),'aviso');
 const past=()=>read(op,id,p.id,'r.planned_on,r.responsible,r.created_by,r.notice_hash');
 const same=(x:any)=>x?.planned_on===day&&x.responsible===person&&x.notice_hash===file.sha256&&x.created_by===op.actor.userId;
 const existing=await past();if(existing){if(!same(existing))throw stale();await allowed(op);return json({id});}
 const key=`property-return-originals/${op.ownerId}/${p.id}/${id}/${crypto.randomUUID()}`;
 let uploaded=false,attempted=false,returned=false;
 try{
  await bucket().put(key,file.bytes,{httpMetadata:{contentType:file.contentType,cacheControl:'private, no-store'}});uploaded=true;
  await allowed(op);const g=guard(op,p);attempted=true;
  const result=await db().prepare(`INSERT INTO property_return_notices(id,owner_id,property_id,state_code,worksite_id,scope_version,planned_on,responsible,created_by,created_at,notice_key,notice_type,notice_size,notice_hash)
   SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${g.sql} AND NOT EXISTS(SELECT 1 FROM property_return_notices WHERE id=? OR (owner_id=? AND property_id=? AND scope_version=? AND recorded_at IS NULL))`)
   .bind(id,op.ownerId,p.id,p.state_code,p.worksite_id,p.scope_version,day,person,op.actor.userId,new Date().toISOString(),key,file.contentType,file.size,file.sha256,...g.args,id,op.ownerId,p.id,p.scope_version).run();returned=true;
  if(result.meta.changes)uploaded=false;
  await allowed(op);
  if(!result.meta.changes&&!same(await past()))throw new RequestError('Já existe previsão em aberto ou o imóvel mudou. Atualize a ficha.',409);
  return json({id});
 }finally{if(uploaded&&(!attempted||returned))try{await bucket().delete(key);}catch{}}
}
async function receiptFile(value:FormDataEntryValue|null,label='comprovante'){
 if(!(value instanceof File)||!value.size||value.size>LIMIT)throw new RequestError(`Anexe um ${label} de até 4 MB.`);
 if(value.type==='application/pdf'){const f=await readMuralPdf(value);return {bytes:f.bytes,sha256:f.sha256,size:f.size,contentType:'application/pdf'};}
 const f=new FormData();f.set('front_photo',value);
 try{return await readPropertyFrontPhoto(f,sanitizePhoto);}catch{throw new RequestError(`Envie um ${label} em PDF, JPG, PNG ou WebP válido.`);}
}
async function record(op:Operator,f:FormData){
 validateForm(f,['id','property_id','revision','scope_version','request_id','received_by','received_on','received_time','receipt'],'Confira os campos da entrega.');
 const id=field(f.get('id'),36,'o aviso'),rid=field(f.get('request_id'),36,'o envio');if(!serviceUuid.test(id)||!serviceUuid.test(rid))throw missing();
 const p=await property(op,field(f.get('property_id'),36,'o imóvel'));checkScope(p,f.get('revision'),f.get('scope_version'));
 const who=field(f.get('received_by'),120,'quem recebeu as chaves'),on=field(f.get('received_on'),10,'a data da entrega'),time=field(f.get('received_time'),5,'a hora da entrega');
 const now=new Date(),today=belemToday(now),localTime=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Belem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 if(!validDate(on)||on>today||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||on===today&&time>localTime)throw new RequestError('Informe a data e a hora em que a entrega aconteceu (horário de Belém).');
 const refresh=()=>read(op,id,p.id,'r.recorded_at,r.record_request,r.received_by,r.received_on,r.received_time,r.receipt_hash,r.recorded_by');
 const before=await refresh();if(!before)throw missing();
 const file=await receiptFile(f.get('receipt'));
 const same=(r:any)=>r?.record_request===rid&&r.received_by===who&&r.received_on===on&&r.received_time===time&&r.receipt_hash===file.sha256&&r.recorded_by===op.actor.userId;
 if(before.recorded_at){if(!same(before))throw stale();await allowed(op);return json({id});}
 if(await first('SELECT id FROM property_return_notices WHERE owner_id=? AND record_request=?',op.ownerId,rid))throw stale();
 const key=`property-return-receipts/${op.ownerId}/${p.id}/${id}/${crypto.randomUUID()}`;
 let uploaded=false,attempted=false,returned=false;
 try{
  await bucket().put(key,file.bytes,{httpMetadata:{contentType:file.contentType,cacheControl:'private, no-store'}});uploaded=true;
  await allowed(op);const g=guard(op,p);attempted=true;
  const result=await db().prepare(`UPDATE property_return_notices SET received_by=?,received_on=?,received_time=?,receipt_key=?,receipt_type=?,receipt_size=?,receipt_hash=?,recorded_by=?,recorded_at=?,record_request=?
    WHERE id=? AND property_id=? AND owner_id=? AND scope_version=? AND recorded_at IS NULL AND ${g.sql} AND NOT EXISTS(SELECT 1 FROM property_return_notices WHERE record_request=?)`)
   .bind(who,on,time,key,file.contentType,file.size,file.sha256,op.actor.userId,now.toISOString(),rid,id,p.id,op.ownerId,p.scope_version,...g.args,rid).run();returned=true;
  if(result.meta.changes)uploaded=false;
  await allowed(op);
  if(!result.meta.changes&&!same(await refresh()))throw stale();
  return json({id});
 }finally{if(uploaded&&(!attempted||returned))try{await bucket().delete(key);}catch{}}
}
export async function saveReturnNotice(request:Request){try{
 const op=await member();requireSameOrigin(request);
 if(request.headers.get('content-type')?.startsWith('application/json'))return await legacyPlan(op,request);
 if(!request.headers.get('content-type')?.startsWith('multipart/form-data'))throw new RequestError('Anexe o aviso original em PDF ou foto.');
 const f=await boundedForm(request,LIMIT+32*1024);
 return await (f.has('planned_on')||f.has('notice')?plan(op,f):record(op,f));
 }catch(e){return response(e);}}
type DownloadContext={params:Promise<{id:string}>};
async function downloadEvidence(request:Request,{params}:DownloadContext,kind:'receipt'|'notice'){try{
 const op=await member(),{id}=await params,pid=new URL(request.url).searchParams.get('property_id')||'';
 if(!serviceUuid.test(id)||!serviceUuid.test(pid))throw missing();
 const fields=kind==='receipt'?'r.receipt_key AS object_key,r.receipt_type AS object_type,r.receipt_size AS object_size,r.receipt_hash AS object_hash':'r.notice_key AS object_key,r.notice_type AS object_type,r.notice_size AS object_size,r.notice_hash AS object_hash';
 const item=await read(op,id,pid,fields);if(!item?.object_key||item.object_size<1||item.object_size>LIMIT)throw missing();
 const extensions:Record<string,string>={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
 const ext=extensions[item.object_type];if(!ext)throw missing();
 const object=await bucket().get(item.object_key);if(!object||object.size!==item.object_size)throw missing();
 const bytes=await object.arrayBuffer(),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(bytes.byteLength!==item.object_size||hash!==item.object_hash)throw missing();
 await allowed(op);
 if((await read(op,id,pid,fields))?.object_key!==item.object_key)throw missing();
 return new Response(bytes,{headers:{...PRIVATE_FRONT_PHOTO_HEADERS,'Content-Type':item.object_type,'Content-Disposition':`attachment; filename="${kind==='notice'?'aviso-de-devolucao':'recibo-entrega-chaves'}.${ext}"`}});
 }catch(e){return response(e);}}

export function downloadReturnReceipt(request:Request,context:DownloadContext){return downloadEvidence(request,context,'receipt');}
export function downloadReturnOriginal(request:Request,context:DownloadContext){return downloadEvidence(request,context,'notice');}
