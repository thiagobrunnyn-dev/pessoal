import {createHash} from 'node:crypto';
import {operatorGuard,recheckOperator,type Operator} from './app-access';
import {belemToday} from './dashboard-period';
import {RequestError} from './http-security';
import {bucket,db,first,noCache,validDate,INTERVAL_DAYS} from './maintenance';
import {BASELINE_LABEL_DUE,recomputeSchedule} from './maintenance-schedule';
import {maintenanceEvidenceSql} from './maintenance-evidence';
import {requireGlobalCatalog} from './regional-access';
import {readServicePhoto} from './service-photo';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const photoTypes=['image/jpeg','image/png','image/webp'];
function requireLabelAccess(op:Operator){
 requireGlobalCatalog();
 if(op.integrationId)throw new RequestError('Acesse a ficha pelo painel para consultar as etiquetas.',403);
}
function photoKey(ownerId:string,equipmentId:string,id:string){
 return `maintenance-labels/${ownerId}/${equipmentId}/${id}`;
}
function field(form:FormData,key:string,max:number){
 const value=form.get(key)??'';
 if(typeof value!=='string'||value.trim().length>max)throw new RequestError('Confira o formato e o tamanho dos campos da etiqueta.');
 return value.trim();
}
const activeEquipment=`FROM equipment e JOIN properties p ON p.id=e.property_id AND p.owner_id=e.owner_id
 LEFT JOIN maintenance_schedule s ON s.equipment_id=e.id AND s.owner_id=e.owner_id
 WHERE e.id=? AND e.owner_id=? AND e.archived_at IS NULL AND p.archived_at IS NULL`;

// A pre-existing label is an audited historical reference, never a completed
// maintenance visit. Keep its private photograph out of the public QR history.
export async function saveMaintenanceLabel(form:FormData,op:Operator){
 requireLabelAccess(op);
 const equipment=field(form,'equipment_id',80),request=field(form,'request_id',36),revision=field(form,'equipment_revision',16);
 const expected=Number(revision),service_date=field(form,'service_date',10),due_date=field(form,'due_date',10);
 const services=field(form,'services',4000),technician=field(form,'technician',120);
 if(!equipment||!uuid.test(request)||!/^\d+$/.test(revision)||!Number.isSafeInteger(expected)||form.get('confirmed')!=='yes')
  throw new RequestError('Confira o equipamento e confirme os dados da etiqueta antes de salvar.');
 if(!services)throw new RequestError('Informe os serviços executados.');
 if(!validDate(service_date)||service_date.startsWith('0000-')||service_date>belemToday())throw new RequestError('Confira a data do serviço realizado.');
 if(!validDate(due_date)||due_date<=service_date||due_date.startsWith('9999-'))throw new RequestError('Confira a próxima manutenção. Use uma data real e posterior ao serviço.');
 const update=form.get('update_schedule')==='yes',extended=form.get('extend_interval')==='yes';
 const expectedService=field(form,'expected_service_date',10),expectedDue=field(form,'expected_due_date',10);
 if(update&&(!form.has('expected_service_date')||!form.has('expected_due_date')))
  throw new RequestError('Verifique a programação atual antes de solicitar a alteração.');
 const file=form.get('label_photo');
 if(!file||typeof file==='string'||form.getAll('label_photo').length!==1||!photoTypes.includes(file.type)||!file.size||file.size>4*1024*1024)
  throw new RequestError('Anexe uma foto da etiqueta em JPG, PNG ou WebP de até 4 MB.');
 const bytes=readServicePhoto(await file.arrayBuffer(),file.type);
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const data={service_date,due_date,services,technician,photo_type:file.type,sha256};
 const fingerprint=createHash('sha256').update(JSON.stringify({equipment,expected,actor:op.actor.userId,data,update,extended,expectedService,expectedDue})).digest('hex');
 const owner=op.ownerId;
 const replay=async()=>{
  const saved=await first(`SELECT id,request_id,request_fingerprint,after_snapshot FROM equipment_changes
   WHERE equipment_id=? AND owner_id=? AND (request_id=? OR CASE WHEN json_valid(after_snapshot) THEN json_extract(after_snapshot,'$.maintenance_label.sha256') END=?)
   ORDER BY request_id=? DESC LIMIT 1`,equipment,owner,request,sha256,request);
  if(!saved)return;
  let label;
  try{label=JSON.parse(saved.after_snapshot)?.maintenance_label;}catch{throw new RequestError('Não foi possível verificar o registro anterior. Confira o histórico.',409);}
  if(!label||(saved.request_id===request?saved.request_fingerprint!==fingerprint:
      label.service_date!==service_date||label.due_date!==due_date||label.services!==services||label.technician!==technician))
   throw new RequestError('Esta foto ou este formulário já foi registrado com outros dados. Confira o histórico.',409);
  return {id:saved.id,alreadySaved:true,scheduleUpdated:!!label.scheduleUpdated,
   ...(label.scheduleNotice?{scheduleNotice:label.scheduleNotice}:{})};
 };
 const original=await first(`SELECT e.property_id,e.baseline_date,e.revision,p.revision property_revision,
   e.name,e.location,p.name property_name,s.equipment_id schedule_id,s.last_service_date,s.cycle_id,s.due_date,
   ${BASELINE_LABEL_DUE} label_due,
   (SELECT MAX(m.service_date) FROM maintenance m WHERE m.equipment_id=e.id AND m.owner_id=e.owner_id
    AND m.is_test=0 AND m.completion_status='completed' AND ${maintenanceEvidenceSql('m')}) last_confirmed
   ${activeEquipment}`,equipment,owner);
 if(!original)throw new RequestError('Equipamento ativo não encontrado.',404);
 const prior=await replay();if(prior)return prior;
 const conflict=()=>new RequestError('O equipamento ou a agenda mudou. Atualize a ficha e confira a etiqueta novamente.',409);
 if(original.revision!==expected||update&&((original.last_service_date??'')!==expectedService||(original.due_date??'')!==expectedDue))throw conflict();
 // A separate opt-in authorizes changing the cleaning cycle. A historical
 // reference never implies that a technician completed the current routine.
 let scheduleNotice='';
 if(update){
  if(!original.schedule_id)scheduleNotice='Etiqueta salva no histórico. A agenda está ausente e precisa de revisão.';
  else if(original.last_confirmed>=service_date||original.baseline_date>service_date||original.last_service_date>service_date)
   scheduleNotice='Etiqueta salva no histórico. A referência mais recente ou a limpeza confirmada foi mantida.';
  else if(original.baseline_date===service_date&&original.label_due&&original.label_due!==due_date)
   scheduleNotice='Etiqueta salva no histórico. Há outro vencimento para esse dia. Confira a agenda antes de alterar a referência.';
  else if((Date.parse(due_date)-Date.parse(service_date))/86400000>INTERVAL_DAYS&&!extended)
   throw new RequestError('Confirme o intervalo superior a 90 dias para mudar a programação ou guarde apenas no histórico.');
 }
 const scheduleUpdated=update&&!scheduleNotice;
 const result={scheduleUpdated,...(scheduleNotice?{scheduleNotice}:{})};
 const before={property_id:original.property_id,property_name:original.property_name,name:original.name,location:original.location,baseline_date:original.baseline_date};
 const after={...before,baseline_date:scheduleUpdated?service_date:before.baseline_date,
  maintenance_label:{...data,...result,update_requested:update,extended_confirmed:extended,previous_due_date:original.due_date}};
 const id=crypto.randomUUID(),key=photoKey(owner,equipment,id),now=new Date().toISOString(),auth=operatorGuard(op);
 const guard={sql:'EXISTS(SELECT 1 FROM equipment WHERE id=? AND owner_id=? AND last_change_id=?)',args:[equipment,owner,id]};
 const statements=[
  db().prepare(`UPDATE equipment SET baseline_date=?,revision=revision+1,last_change_id=?
   WHERE id=? AND owner_id=? AND revision=? AND archived_at IS NULL AND ${auth.sql}
   AND EXISTS(SELECT 1 ${activeEquipment} AND p.revision=? AND s.equipment_id IS ? AND s.cycle_id IS ? AND s.last_service_date IS ? AND s.due_date IS ?)
   AND NOT EXISTS(SELECT 1 FROM equipment_changes WHERE request_id=?)`)
   .bind(after.baseline_date,id,equipment,owner,expected,...auth.args,equipment,owner,original.property_revision,
    original.schedule_id,original.cycle_id,original.last_service_date,original.due_date,request),
  db().prepare(`INSERT INTO equipment_changes (id,owner_id,equipment_id,before_snapshot,after_snapshot,reason,
    actor_user_id,actor_name,revision,request_id,request_fingerprint,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard.sql}`)
   .bind(id,owner,equipment,JSON.stringify(before),JSON.stringify(after),'Registro de etiqueta de manutenção existente',
    op.actor.userId,op.actor.fullName||op.actor.displayName,expected+1,request,fingerprint,now,...guard.args)
 ];
 if(scheduleUpdated)statements.push(recomputeSchedule(owner,equipment,now,undefined,guard));
 await bucket().put(key,bytes,{httpMetadata:{contentType:file.type,cacheControl:'private, no-store'}});
 try{
  const results=await db().batch(statements);
  if(results[0].meta.changes)return {id,...result};
 }catch(error){
  // A timeout may happen after commit. Delete only this attempt's private
  // object and only when we can positively establish there was no commit.
  if(await first('SELECT 1 saved FROM equipment_changes WHERE id=? AND owner_id=? AND equipment_id=?',id,owner,equipment)){
   await recheckOperator(op);
   return {id,...result,alreadySaved:true};
  }
  await bucket().delete(key);
  throw error;
 }
 await bucket().delete(key);
 await recheckOperator(op);
 const same=await replay();if(same)return same;
 throw conflict();
}

export async function readMaintenanceLabelPhoto(op:Operator,equipment:string,id:string){
 requireLabelAccess(op);
 const missing=()=>new RequestError('Foto da etiqueta não encontrada.',404);
 if(!uuid.test(id))throw missing();
 const change=await first(`SELECT CASE WHEN json_valid(c.after_snapshot) THEN json_extract(c.after_snapshot,'$.maintenance_label.photo_type') END photo_type
  FROM equipment_changes c WHERE c.id=? AND c.equipment_id=? AND c.owner_id=?
  AND EXISTS(SELECT 1 ${activeEquipment})`,id,equipment,op.ownerId,equipment,op.ownerId);
 if(!photoTypes.includes(change?.photo_type))throw missing();
 const photo=await bucket().get(photoKey(op.ownerId,equipment,id));
 if(!photo)throw missing();
 const bytes=readServicePhoto(await photo.arrayBuffer(),change.photo_type);
 await recheckOperator(op);
 return new Response(bytes.buffer as ArrayBuffer,{headers:{...noCache,'Content-Type':change.photo_type,
  'Content-Disposition':'inline','Cross-Origin-Resource-Policy':'same-origin'}});
}
