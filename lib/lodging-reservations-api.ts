import type {Operator} from './app-access';
import type {OccupancyDependencies} from './occupancy-api';
import {boundedJson,requireSameOrigin,RequestError} from './http-security';
import type {LodgingReservation,LodgingReservationData,LodgingReception} from './lodging-reservations-model';

type Row=Record<string,any>;
type Guard={sql:string;args:unknown[]};
type Dependencies=OccupancyDependencies&{regional?:()=>boolean};
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const conflict='A reserva, a pessoa ou a disponibilidade mudou. Atualize antes de confirmar.';
function object(value:unknown):Row{if(!value||typeof value!=='object'||Array.isArray(value))throw new RequestError('Objeto inválido.');return value as Row;}
function exact(value:Row,keys:string[]){if(Object.keys(value).some(key=>!keys.includes(key)))throw new RequestError('Envie somente os campos desta ação.');}
function id(value:unknown){if(typeof value!=='string'||!UUID.test(value))throw new RequestError('Identificação inválida.');return value;}
function integer(value:unknown,min=0){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min)throw new RequestError('Revisão ou número inválido.');return value;}
function text(value:unknown,max:number,required=false){if(typeof value!=='string')throw new RequestError('Texto inválido.');const result=value.normalize('NFKC').trim().replace(/\s+/gu,' ');if(result.length>max||required&&!result||/[\u0000-\u001f\u007f]/u.test(result))throw new RequestError('Confira os textos e seus limites.');return result;}
function date(value:unknown){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T12:00:00Z'))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value)throw new RequestError('Informe uma data válida.');return value;}
function interval(value:Row){const starts_on=date(value.starts_on),ends_on=date(value.ends_on);if(starts_on>=ends_on)throw new RequestError('A saída prevista deve ser posterior à chegada prevista.');return {starts_on,ends_on};}
function receptionInput(value:unknown):Row|null{
 if(value===null)return null;const r=object(value);exact(r,['profile_id','name','role','contact','contact_is_corporate','duty']);
 if(typeof r.contact_is_corporate!=='boolean')throw new RequestError('Confirme se o contato informado é corporativo.');
 const contact=text(r.contact??'',200);if(contact&&!r.contact_is_corporate)throw new RequestError('Use somente um contato corporativo confirmado.');
 return {profile_id:r.profile_id===null||r.profile_id===undefined?null:id(r.profile_id),name:text(r.name??'',120),role:text(r.role??'',120),contact,contact_is_corporate:r.contact_is_corporate,duty:text(r.duty??'',200)};
}
function destination(value:unknown){const r=object(value);exact(r,['property_id','property_revision','room_id','room_revision','slot_number','starts_on','ends_on','reception']);const slot_number=integer(r.slot_number,1);if(slot_number>200)throw new RequestError('Leito inválido.');return {property_id:id(r.property_id),property_revision:integer(r.property_revision),room_id:id(r.room_id),room_revision:integer(r.room_revision,1),slot_number,...interval(r),...(Object.hasOwn(r,'reception')?{reception:receptionInput(r.reception)}:{})};}
function parse(value:unknown){
 const b=object(value),base=['action','request_id','confirmed'];if(b.confirmed!==true)throw new RequestError('Confira os dados antes de confirmar.');
 const request_id=id(b.request_id),action=b.action;
 if(action==='reserve'){
  exact(b,[...base,'person_profile_id','person_revision','property_id','property_revision','room_id','room_revision','slot_number','starts_on','ends_on','reception','notes']);
  return {action,request_id,person_profile_id:id(b.person_profile_id),person_revision:integer(b.person_revision),...destination(Object.fromEntries(['property_id','property_revision','room_id','room_revision','slot_number','starts_on','ends_on'].map(key=>[key,b[key]]))),reception:receptionInput(b.reception),notes:text(b.notes??'',1000)};
 }
 const common=[...base,'id','expected_revision','property_revision'],out={action,request_id,id:id(b.id),expected_revision:integer(b.expected_revision,1),property_revision:integer(b.property_revision)};
 if(action==='transfer'){exact(b,[...common,'destination','reason','transfer_on']);return {...out,destination:destination(b.destination),reason:text(b.reason,1000,true),...(b.transfer_on!==undefined?{transfer_on:date(b.transfer_on)}:{})};}
 if(action==='check_in'){exact(b,[...common,'person_revision','entry_on','shift']);return {...out,person_revision:integer(b.person_revision),entry_on:date(b.entry_on),shift:text(b.shift??'',100)};}
 if(action==='cancel'){exact(b,[...common,'reason']);return {...out,reason:text(b.reason,1000,true)};}
 if(action==='confirm_orientation'){exact(b,[...common,'allocation_version']);return {...out,allocation_version:integer(b.allocation_version,1)};}
 if(action==='update_reception'){exact(b,[...common,'reception']);return {...out,reception:receptionInput(b.reception)};}
 throw new RequestError('Ação inválida.');
}
async function digest(value:unknown){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function childId(parent:string,part:string){const h=await digest([parent,part]);return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
const propertySql='SELECT p.id,p.name,p.address,p.control_number,p.revision,p.state_code,p.worksite_id,p.archived_at,COALESCE(s.version,0) scope_version FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id WHERE p.id=? AND p.owner_id=?';

export function createLodgingReservationsApi(d:Dependencies){
 const reply=(value:unknown,status=200)=>Response.json(value,{status,headers:d.noCache});
 const now=()=>d.now?.()??new Date(),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
 const statement=(sql:string,...args:unknown[])=>d.db().prepare(sql).bind(...args);
 const rawFirst=async(sql:string,...args:unknown[])=>statement(sql,...args).first<Row>();
 const rawAll=async(sql:string,...args:unknown[])=>((await statement(sql,...args).all<Row>()).results);
 async function auth(){const op=await d.getOperator();if(!op)throw new RequestError('Acesso restrito à gestão autorizada.',401);await assertAuth(op);return op;}
 async function assertAuth(op:Operator){await d.recheckOperator(op);const g=d.operatorGuard(op);if(!await d.first('SELECT 1 allowed WHERE '+g.sql,...g.args))throw new RequestError('O acesso mudou.',409);}
 async function property(propertyId:string,op:Operator){const p=await d.first<Row>(propertySql,propertyId,op.ownerId);if(!p)throw new RequestError('Imóvel não encontrado.',404);return p;}
 function changed(r:Row,p:Row){return r.scope_version!==p.scope_version||r.state_code!==p.state_code||r.worksite_id!==p.worksite_id;}
 function scope(p:Row,op:Operator):Guard{const g=d.operatorGuard(op);return {sql:g.sql+' AND EXISTS(SELECT 1 FROM properties p WHERE p.id=? AND p.owner_id=? AND p.revision=? AND p.state_code IS ? AND p.worksite_id IS ? AND p.archived_at IS NULL AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=?)',args:[...g.args,p.id,op.ownerId,p.revision,p.state_code,p.worksite_id,p.scope_version]};}
 async function recheck(p:Row,op:Operator){const current=await property(p.id,op);if(current.revision!==p.revision||current.archived_at!==p.archived_at||changed(current,p))throw new RequestError(conflict,409);await assertAuth(op);}
 async function existing(reservationId:string,op:Operator){const r=await rawFirst('SELECT * FROM lodging_reservations WHERE id=? AND owner_id=?',reservationId,op.ownerId);if(!r)throw new RequestError('Reserva não encontrada.',404);const p=await property(r.property_id,op);if(d.regional?.()&&changed(r,p))throw new RequestError('Reserva não encontrada.',404);return {r,p};}
 async function resolveReception(input:Row|null,p:Row,op:Operator){
  if(input===null)return {value:null as LodgingReception|null,guard:{sql:'1',args:[] as unknown[]}};
  let value={...input} as LodgingReception;let guard:Guard={sql:'1',args:[]};
  if(input.profile_id){const person=await d.first<Row>("SELECT id,display_name,job_title,revision FROM person_profiles WHERE id=? AND owner_id=? AND directory<>'guest' AND status='active' AND state_code=?",input.profile_id,op.ownerId,p.state_code);if(!person)throw new RequestError('Recepcionista não disponível nesta UF.',404);value={...value,name:person.display_name,role:person.job_title};guard={sql:"EXISTS(SELECT 1 FROM person_profiles WHERE id=? AND owner_id=? AND revision=? AND directory<>'guest' AND status='active' AND state_code=?)",args:[person.id,op.ownerId,person.revision,p.state_code]};}
  return {value,guard};
 }
 async function target(input:Row,op:Operator){
  const p=await property(input.property_id,op);if(p.archived_at||!p.state_code||p.revision!==input.property_revision)throw new RequestError(conflict,409);
  const room=await d.first<Row>('SELECT id,name,capacity,capacity_confirmed,revision,state_code,worksite_id,scope_version FROM occupancy_rooms WHERE id=? AND property_id=? AND owner_id=?',input.room_id,p.id,op.ownerId);
  if(!room)throw new RequestError('Quarto não encontrado.',404);if(changed(room,p)||room.revision!==input.room_revision||room.capacity_confirmed!==1||room.capacity===null||input.slot_number>room.capacity)throw new RequestError('Confira o quarto, o leito e a capacidade confirmada.',409);
  return {p,room};
 }
 async function guest(personId:string,revision:number,p:Row,op:Operator){const person=await d.first<Row>("SELECT id,display_name,job_title,revision,client_id,cost_center_id FROM person_profiles WHERE id=? AND owner_id=? AND directory='guest' AND status='active' AND state_code=?",personId,op.ownerId,p.state_code);if(!person)throw new RequestError('Hóspede não disponível nesta UF.',404);if(person.revision!==revision)throw new RequestError(conflict,409);return person;}
 async function impeded(r:Row,op:Operator){return !!await rawFirst('SELECT 1 blocked FROM lodging_incidents i WHERE i.owner_id=? AND i.property_id=? AND i.room_id=? AND i.scope_version=? AND i.impedes=1 AND i.reviewed_at IS NULL AND (i.slot_numbers IS NULL OR EXISTS(SELECT 1 FROM json_each(i.slot_numbers) j WHERE j.value=?)) LIMIT 1',op.ownerId,r.property_id,r.room_id,r.scope_version,r.slot_number);}
 async function needsRelocation(r:Row,op:Operator){
  if(!['reserved','checked_in'].includes(r.status))return false;if(await impeded(r,op))return true;
  if(r.status!=='reserved')return false;
  return !!await rawFirst("SELECT 1 occupied FROM occupancy_stays s WHERE s.owner_id=? AND s.exit_on IS NULL AND (s.person_profile_id=? OR (s.room_id=? AND s.slot_number=?)) AND (?<=? OR s.planned_exit_on IS NULL OR ?<s.planned_exit_on) LIMIT 1",op.ownerId,r.person_profile_id,r.room_id,r.slot_number,r.starts_on,today(),r.starts_on);
 }
 async function dto(r:Row,p:Row,op:Operator):Promise<LodgingReservation>{
  const reception=r.reception_json?JSON.parse(r.reception_json) as LodgingReception:null,person=JSON.parse(r.person_json),propertySnapshot=JSON.parse(r.property_json),needs_relocation=await needsRelocation(r,op);
  const currentPerson=await d.first<Row>("SELECT revision FROM person_profiles WHERE id=? AND owner_id=? AND status='active' AND state_code=?",r.person_profile_id,op.ownerId,p.state_code),room=await d.first<Row>('SELECT revision FROM occupancy_rooms WHERE id=? AND property_id=? AND owner_id=?',r.room_id,p.id,op.ownerId);
  let receptionCurrent=true;if(reception?.profile_id)receptionCurrent=!!await d.first("SELECT id FROM person_profiles WHERE id=? AND owner_id=? AND directory<>'guest' AND status='active' AND state_code=? AND display_name=? AND job_title=?",reception.profile_id,op.ownerId,p.state_code,reception.name,reception.role);
  const orientation_ready=!changed(r,p)&&!p.archived_at&&!needs_relocation&&['reserved','checked_in'].includes(r.status)&&r.ends_on>today()&&receptionCurrent&&!!(reception?.name&&reception.role&&reception.contact&&reception.contact_is_corporate&&reception.duty);
  return {id:r.id,person_profile_id:r.person_profile_id,person,property_id:r.property_id,room_id:r.room_id,slot_number:r.slot_number,state_code:r.state_code,worksite_id:r.worksite_id,scope_version:r.scope_version,property:propertySnapshot,starts_on:r.starts_on,ends_on:r.ends_on,expected_arrival_on:r.starts_on,reception,notes:r.notes,status:r.status,stay_id:r.stay_id,revision:r.revision,allocation_version:r.allocation_version,property_revision:p.revision,person_revision:currentPerson?.revision??null,room_revision:room?.revision??null,needs_relocation,orientation_ready,orientation_confirmed_version:r.orientation_confirmed_version,orientation_confirmed_at:r.orientation_confirmed_at,created_at:r.created_at,updated_at:r.updated_at};
 }
 async function GET(request:Request){try{
  const op=await auth(),q=new URL(request.url).searchParams;for(const key of q.keys())if(!['property_id','id'].includes(key)||q.getAll(key).length!==1)throw new RequestError('Consulta inválida.');
  if(!q.has('property_id')&&!q.has('id'))throw new RequestError('Informe o imóvel ou a reserva.');
  let p:Row,rows:Row[];
  if(q.has('id')){const found=await existing(id(q.get('id')),op);p=found.p;if(q.has('property_id')&&id(q.get('property_id'))!==p.id)throw new RequestError('Reserva não encontrada.',404);rows=[found.r];}
  else{p=await property(id(q.get('property_id')),op);rows=await rawAll('SELECT * FROM lodging_reservations WHERE owner_id=? AND property_id=?'+(d.regional?.()?' AND state_code IS ? AND worksite_id IS ? AND scope_version=?':'')+' ORDER BY starts_on DESC,created_at DESC,id LIMIT 101',op.ownerId,p.id,...(d.regional?.()?[p.state_code,p.worksite_id,p.scope_version]:[]));if(rows.length>100)throw new RequestError('Há muitas reservas neste imóvel. Consulte uma reserva específica.',422);}
  const reservations=await Promise.all(rows.map(r=>dto(r,p,op))),events=[] as LodgingReservationData['events'];
  if(q.has('id')){const history=await rawAll('SELECT id,reservation_id,action,revision,before_snapshot,after_snapshot,reason,actor_name,created_at FROM lodging_reservation_events WHERE owner_id=? AND reservation_id=?'+(d.regional?.()?" AND state_code='PA' AND (json_type(before_snapshot)='null' OR json_extract(before_snapshot,'$.state_code')='PA') AND json_extract(after_snapshot,'$.state_code')='PA'":'')+' ORDER BY revision DESC LIMIT 501',op.ownerId,rows[0].id);if(history.length>500)throw new RequestError('O histórico excede o limite desta consulta.',422);for(const e of history)events.push({id:e.id,reservation_id:e.reservation_id,action:e.action,revision:e.revision,before:JSON.parse(e.before_snapshot),after:JSON.parse(e.after_snapshot),reason:e.reason,actor_name:e.actor_name,created_at:e.created_at});}
  const reception_options=await d.all<{id:string;display_name:string;job_title:string}>("SELECT id,display_name,job_title FROM person_profiles WHERE owner_id=? AND directory<>'guest' AND status='active' AND state_code=? ORDER BY display_name,id LIMIT 501",op.ownerId,p.state_code);if(reception_options.length>500)throw new RequestError('A lista de recepcionistas excede o limite desta consulta.',422);
  await recheck(p,op);return reply({reservations,events,reception_options,today:today()} satisfies LodgingReservationData);
 }catch(error){return failure(error);}}
 function failure(error:unknown){return reply({error:error instanceof RequestError?error.message:'A operação não foi confirmada. Confira a mesma solicitação antes de repetir.'},error instanceof RequestError?error.status:503);}
 const event=(requestId:string,op:Operator)=>rawFirst('SELECT reservation_id,revision,request_fingerprint FROM lodging_reservation_events WHERE owner_id=? AND request_id=?',op.ownerId,requestId);
 async function result(reservationId:string,op:Operator,alreadySaved=false){const {r,p}=await existing(reservationId,op);const reservation=await dto(r,p,op);await recheck(p,op);return reply({id:r.id,revision:r.revision,allocation_version:r.allocation_version,alreadySaved,reservation});}
 function assertStatement(sql:string,args:unknown[]){return statement(`SELECT CASE WHEN (${sql}) THEN 1 ELSE json('unconfirmed lodging mutation') END`,...args);}
 function metadata(op:Operator,input:Row,hash:string,eventId:string,action:string,stamp:string){return {last_action:action,last_reason:input.reason??'',last_event_id:eventId,request_id:input.request_id,request_fingerprint:hash,actor_user_id:op.actor.userId,actor_name:op.actor.fullName||op.actor.displayName||'Gestão autorizada',updated_at:stamp};}
 function insertReservation(row:Row,guard:Guard){const keys=Object.keys(row);return statement(`INSERT INTO lodging_reservations(${keys.join(',')}) SELECT ${keys.map(()=>'?').join(',')} WHERE ${guard.sql}`,...keys.map(key=>row[key]),...guard.args);}
 function updateReservation(r:Row,patch:Row,guard:Guard,expected=r.revision,status=r.status){const keys=Object.keys(patch);return statement(`UPDATE lodging_reservations SET ${keys.map(key=>key+'=?').join(',')} WHERE id=? AND owner_id=? AND revision=? AND status=? AND ${guard.sql}`,...keys.map(key=>patch[key]),r.id,r.owner_id,expected,status,...guard.args);}
 function targetGuard(p:Row,room:Row,person:Row,op:Operator,recep:Guard={sql:'1',args:[]}){const s=scope(p,op);return {sql:s.sql+" AND EXISTS(SELECT 1 FROM occupancy_rooms WHERE id=? AND owner_id=? AND property_id=? AND revision=?) AND EXISTS(SELECT 1 FROM person_profiles WHERE id=? AND owner_id=? AND revision=? AND directory='guest' AND status='active' AND state_code=?) AND "+recep.sql,args:[...s.args,room.id,op.ownerId,p.id,room.revision,person.id,op.ownerId,person.revision,p.state_code,...recep.args]};}
 function stayInsert(row:Row,guard:Guard,requiredReservationId:string,reservationRevision:number,allocationVersion:number){
  const keys=Object.keys(row);return statement(`INSERT INTO occupancy_stays(${keys.join(',')},client_id,client_name,cost_center_id,cost_center_name,assignment_captured_at) SELECT ${keys.map(()=>'?').join(',')},pp.client_id,c.name,pp.cost_center_id,cc.name,? FROM person_profiles pp LEFT JOIN clients c ON c.id=pp.client_id AND c.owner_id=pp.owner_id LEFT JOIN cost_centers cc ON cc.id=pp.cost_center_id AND cc.owner_id=pp.owner_id AND cc.client_id=pp.client_id WHERE pp.id=? AND pp.owner_id=? AND ${guard.sql} AND EXISTS(SELECT 1 FROM lodging_reservations r WHERE r.id=? AND r.owner_id=? AND r.status='reserved' AND r.room_id=? AND r.slot_number=? AND r.person_profile_id=? AND r.revision=? AND r.allocation_version=?)`,...keys.map(key=>row[key]),row.updated_at,row.person_profile_id,row.owner_id,...guard.args,requiredReservationId,row.owner_id,row.room_id,row.slot_number,row.person_profile_id,reservationRevision,allocationVersion);
 }
 async function POST(request:Request){try{
  const op=await auth();if(op.integrationId)throw new RequestError('Use a sessão da equipe para gerir reservas.',403);requireSameOrigin(request);
  const input=parse(await boundedJson(request,16384)) as Row,hash=await digest({actor:op.actor.userId,input});
  const prior=await event(input.request_id,op);if(prior){if(prior.request_fingerprint!==hash)throw new RequestError('Solicitação já utilizada com outros dados.',409);return result(prior.reservation_id,op,true);}
  const stamp=now().toISOString(),eventId=crypto.randomUUID();let reservationId:string;const statements:D1PreparedStatement[]=[];let finalEventId=eventId;let source:Row|undefined,dest:Row|undefined;
  if(input.action==='reserve'){
   if(input.starts_on<today())throw new RequestError('A chegada prevista deve ser hoje ou depois.');
   const {p,room}=await target(input,op),person=await guest(input.person_profile_id,input.person_revision,p,op),recep=await resolveReception(input.reception,p,op);source=p;
   reservationId=crypto.randomUUID();const row={id:reservationId,owner_id:op.ownerId,person_profile_id:person.id,property_id:p.id,room_id:room.id,slot_number:input.slot_number,state_code:p.state_code,worksite_id:p.worksite_id,scope_version:p.scope_version,starts_on:input.starts_on,ends_on:input.ends_on,reception_json:recep.value?JSON.stringify(recep.value):null,property_json:JSON.stringify({id:p.id,name:p.name,address:p.address,control_number:p.control_number,room_name:room.name}),person_json:JSON.stringify({id:person.id,display_name:person.display_name,job_title:person.job_title}),notes:input.notes,status:'reserved',stay_id:null,revision:1,allocation_version:1,orientation_confirmed_version:null,orientation_confirmed_at:null,...metadata(op,input,hash,eventId,'reserve',stamp),created_at:stamp};
   statements.push(insertReservation(row,targetGuard(p,room,person,op,recep.guard)));
  }else{
   const found=await existing(input.id,op),r=found.r,p=found.p;source=p;reservationId=r.id;
   if(changed(r,p)||p.archived_at||p.revision!==input.property_revision||r.revision!==input.expected_revision)throw new RequestError(conflict,409);
   if(input.action==='cancel'){
    if(r.status!=='reserved')throw new RequestError('Apenas uma reserva ainda não hospedada pode ser cancelada.',409);
    statements.push(updateReservation(r,{status:'cancelled',revision:r.revision+1,...metadata(op,input,hash,eventId,'cancel',stamp)},scope(p,op)));
   }else if(input.action==='confirm_orientation'){
    const view=await dto(r,p,op);if(!view.orientation_ready||input.allocation_version!==r.allocation_version)throw new RequestError('Complete a recepção e confira a versão atual antes de confirmar orientações.',409);
    if(r.orientation_confirmed_version===r.allocation_version)return result(r.id,op,true);
    const recep=await resolveReception(r.reception_json?JSON.parse(r.reception_json):null,p,op),g=scope(p,op);
    statements.push(updateReservation(r,{orientation_confirmed_version:r.allocation_version,orientation_confirmed_at:stamp,revision:r.revision+1,...metadata(op,input,hash,eventId,'confirm_orientation',stamp)},{sql:g.sql+' AND '+recep.guard.sql,args:[...g.args,...recep.guard.args]}));
   }else if(input.action==='update_reception'){
    if(!['reserved','checked_in'].includes(r.status))throw new RequestError('Esta reserva não aceita alteração de recepção.',409);
    const recep=await resolveReception(input.reception,p,op),g=scope(p,op);
    statements.push(updateReservation(r,{reception_json:recep.value?JSON.stringify(recep.value):null,orientation_confirmed_version:null,orientation_confirmed_at:null,allocation_version:r.allocation_version+1,revision:r.revision+1,...metadata(op,input,hash,eventId,'update_reception',stamp)},{sql:g.sql+' AND '+recep.guard.sql,args:[...g.args,...recep.guard.args]}));
   }else if(input.action==='check_in'){
    if(r.status!=='reserved'||today()<r.starts_on||today()>=r.ends_on||input.entry_on<r.starts_on||input.entry_on>=r.ends_on||input.entry_on>today())throw new RequestError('Confirme a chegada real somente dentro do período desta reserva.',409);
    if(await impeded(r,op))throw new RequestError('O leito está impedido. Realoque a reserva antes da chegada.',409);
    const {room}=await target({property_id:p.id,property_revision:p.revision,room_id:r.room_id,room_revision:(await d.first<Row>('SELECT revision FROM occupancy_rooms WHERE id=? AND owner_id=?',r.room_id,op.ownerId))?.revision,slot_number:r.slot_number},op),person=await guest(r.person_profile_id,input.person_revision,p,op),stayId=crypto.randomUUID();
    statements.push(stayInsert({id:stayId,owner_id:op.ownerId,property_id:p.id,room_id:r.room_id,state_code:p.state_code,worksite_id:p.worksite_id,scope_version:p.scope_version,room_name:room.name,slot_number:r.slot_number,person_profile_id:person.id,person_name:person.display_name,person_title:person.job_title,shift:input.shift,entry_on:input.entry_on,exit_on:null,planned_exit_on:r.ends_on,revision:1,last_event_id:eventId,request_id:input.request_id,request_fingerprint:hash,actor_user_id:op.actor.userId,actor_name:op.actor.fullName||op.actor.displayName||'Gestão autorizada',created_at:stamp,updated_at:stamp},targetGuard(p,room,person,op),r.id,r.revision,r.allocation_version));
   }else{
    if(!['reserved','checked_in'].includes(r.status))throw new RequestError('Esta reserva não aceita troca.',409);
    const targetInput=input.destination,{p:next,room}=await target(targetInput,op);dest=next;
    const person=await d.first<Row>("SELECT id,display_name,job_title,revision FROM person_profiles WHERE id=? AND owner_id=? AND directory='guest' AND status='active' AND state_code=?",r.person_profile_id,op.ownerId,next.state_code);if(!person)throw new RequestError('Hóspede não disponível na UF de destino.',409);
    if(targetInput.starts_on<today()&&r.status==='reserved')throw new RequestError('A nova chegada prevista deve ser hoje ou depois.');
    const recep=await resolveReception(Object.hasOwn(targetInput,'reception')?targetInput.reception:r.reception_json?JSON.parse(r.reception_json):null,next,op),targetProof=targetGuard(next,room,person,op,recep.guard),sourceProof=scope(p,op),guard={sql:targetProof.sql+' AND '+sourceProof.sql,args:[...targetProof.args,...sourceProof.args]};
    let expected=r.revision,status=r.status;
    if(r.status==='checked_in'){
     if(!input.transfer_on||input.transfer_on>today()||input.transfer_on<targetInput.starts_on||input.transfer_on>=targetInput.ends_on||today()<targetInput.starts_on||today()>=targetInput.ends_on)throw new RequestError('Informe a data real da troca dentro do período de destino.');
     const stay=await d.first<Row>('SELECT * FROM occupancy_stays WHERE id=? AND owner_id=? AND exit_on IS NULL',r.stay_id,op.ownerId);if(!stay||input.transfer_on<(stay.entry_on??new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem'}).format(new Date(stay.created_at))))throw new RequestError(conflict,409);
     const outId=await childId(input.request_id,'checkout'),outEvent=await childId(input.request_id,'checkout-event');
     statements.push(statement('UPDATE occupancy_stays SET exit_on=?,revision=revision+1,last_event_id=?,request_id=?,request_fingerprint=?,actor_user_id=?,actor_name=?,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND exit_on IS NULL AND '+guard.sql,input.transfer_on,outEvent,outId,await digest([hash,'checkout']),op.actor.userId,op.actor.fullName||op.actor.displayName||'Gestão autorizada',stamp,stay.id,op.ownerId,stay.revision,...guard.args));
     expected++;status='checked_out';
    }else if(input.transfer_on!==undefined)throw new RequestError('Uma reserva sem chegada não possui data real de troca.');
    const patch={property_id:next.id,room_id:room.id,slot_number:targetInput.slot_number,state_code:next.state_code,worksite_id:next.worksite_id,scope_version:next.scope_version,starts_on:targetInput.starts_on,ends_on:targetInput.ends_on,reception_json:recep.value?JSON.stringify(recep.value):null,property_json:JSON.stringify({id:next.id,name:next.name,address:next.address,control_number:next.control_number,room_name:room.name}),person_json:JSON.stringify({id:person.id,display_name:person.display_name,job_title:person.job_title}),status:'reserved',stay_id:null,orientation_confirmed_version:null,orientation_confirmed_at:null,allocation_version:r.allocation_version+1,revision:expected+1,...metadata(op,input,hash,eventId,'transfer',stamp)};
    statements.push(updateReservation(r,patch,guard,expected,status));
    if(r.status==='checked_in'){
     finalEventId=await childId(input.request_id,'checkin-event');const inId=await childId(input.request_id,'checkin');
     statements.push(stayInsert({id:crypto.randomUUID(),owner_id:op.ownerId,property_id:next.id,room_id:room.id,state_code:next.state_code,worksite_id:next.worksite_id,scope_version:next.scope_version,room_name:room.name,slot_number:targetInput.slot_number,person_profile_id:person.id,person_name:person.display_name,person_title:person.job_title,shift:'',entry_on:input.transfer_on,exit_on:null,planned_exit_on:targetInput.ends_on,revision:1,last_event_id:finalEventId,request_id:inId,request_fingerprint:await digest([hash,'checkin']),actor_user_id:op.actor.userId,actor_name:op.actor.fullName||op.actor.displayName||'Gestão autorizada',created_at:stamp,updated_at:stamp},targetProof,r.id,r.revision+2,r.allocation_version+1));
    }
   }
  }
  statements.push(assertStatement('EXISTS(SELECT 1 FROM lodging_reservations WHERE id=? AND owner_id=? AND last_event_id=?)',[reservationId!,op.ownerId,finalEventId]));
  await assertAuth(op);
  try{await d.db().batch(statements);}catch(error){const raced=await event(input.request_id,op);if(raced){if(raced.request_fingerprint!==hash)throw new RequestError('Solicitação já utilizada com outros dados.',409);return result(raced.reservation_id,op,true);}await assertAuth(op);if(/lodging_|occupancy_|constraint|UNIQUE|malformed JSON/i.test(error instanceof Error?error.message:''))throw new RequestError('A reserva não foi alterada. Confira leito, período, impedimentos e revisões.',409);throw error;}
  if(source)await recheck(source,op);if(dest)await recheck(dest,op);return result(reservationId!,op);
 }catch(error){return failure(error);}}
 return {GET,POST};
}
