import {canAdminister,getOperator,operatorGuard,recheckOperator,type Operator} from './app-access';
import {boundedJson,RequestError,requireSameOrigin} from './http-security';
import {getLodgingClientAccess,lodgingClientGuard} from './lodging-client-access';
import {findPinnedInventoryRule,pinnedInventoryRuleGuard} from './lodging-inventory';
import {all,db,first,noCache,validDate} from './maintenance';
import type {PropertyLevel} from './property-capacity';
import {workOrderScope} from './work-order-scope';

type Property={id:string;owner_id:string;name:string;address:string;revision:number;archived_at:string|null;state_code:string|null;worksite_id:string|null;scope_version:number;property_level:PropertyLevel|null};
type Room={id:string;name:string;capacity:number|null;capacity_confirmed:number;revision:number};
type Incident={id:string;room_id:string;work_order_id:string;revision:number;reviewed_at:string|null;needs_client_acceptance:number;client_accepted_at:string|null};
type WorkOrder={id:string;version:number;status:string;description:string;opened_on:string};
type Replay={id:string;incident_id:string;revision:number;request_fingerprint:string;property_id:string;scope_version:number};
type Guard={sql:string;args:unknown[]};
type Actor=Operator['actor'];
type Row=Record<string,unknown>;
const uuidFormat=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const conflict='O imóvel, a ocorrência ou a ordem de serviço foi atualizada. Recarregue antes de confirmar.';
const propertySql='SELECT p.id,p.owner_id,p.name,p.address,p.revision,p.archived_at,p.state_code,p.worksite_id,p.property_level,COALESCE(s.version,0) scope_version FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:noCache});
function uuid(value:unknown){
  if(typeof value!=='string'||!uuidFormat.test(value))throw new RequestError('Identificação inválida.');
  return value;
}
function revision(value:unknown){
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1)throw new RequestError('Confira a versão desta ocorrência.');
  return value;
}
function text(value:unknown,length:number){
  if(typeof value!=='string')throw new RequestError('Confira os campos obrigatórios da ocorrência.');
  const result=value.trim().normalize('NFC');
  if(!result||result.length>length||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(result))throw new RequestError('Confira os campos obrigatórios da ocorrência.');
  return result;
}
function slots(value:unknown){
  if(value===null)return null;
  if(!Array.isArray(value)||!value.length||value.length>200||value.some(slot=>typeof slot!=='number'||!Number.isInteger(slot)||slot<1||slot>200)||new Set(value).size!==value.length){
    throw new RequestError('Selecione os leitos do quarto ou indique o quarto inteiro.');
  }
  return [...value as number[]].sort((a,b)=>a-b);
}
function date(value:unknown){
  if(typeof value!=='string'||!validDate(value))throw new RequestError('Informe um prazo válido para a ocorrência.');
  return value;
}
function activeScope(p:Property):Guard{
  return {
    sql:`EXISTS(SELECT 1 FROM properties p WHERE p.id=? AND p.owner_id=? AND p.revision=? AND p.archived_at IS NULL
      AND p.state_code IS ? AND p.worksite_id IS ? AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=?)`,
    args:[p.id,p.owner_id,p.revision,p.state_code,p.worksite_id,p.scope_version],
  };
}
function sameScope(p:Property){
  return [p.owner_id,p.id,p.scope_version,p.state_code,p.worksite_id];
}
const incidentScope='owner_id=? AND property_id=? AND scope_version=? AND state_code IS ? AND worksite_id IS ?';
async function propertyFor(propertyId:string,op:Operator):Promise<Property>{
  const p:Property|null=await first(propertySql+' WHERE p.id=? AND p.owner_id=?',propertyId,op.ownerId);
  if(!p)throw new RequestError('Imóvel não encontrado.',404);
  return p;
}
async function allowed(op:Operator){
  await recheckOperator(op);
  const guard=operatorGuard(op);
  if(!await first('SELECT 1 allowed WHERE '+guard.sql,...guard.args))throw new RequestError('O acesso mudou. Atualize a página.',403);
  return guard;
}
async function currentRoom(roomId:string,p:Property):Promise<Room>{
  const row:Room|null=await first('SELECT id,name,capacity,capacity_confirmed,revision FROM occupancy_rooms WHERE id=? AND '+incidentScope,roomId,...sameScope(p));
  if(!row)throw new RequestError('Quarto não encontrado neste imóvel.',404);
  return row;
}
async function currentIncident(id:string,p:Property):Promise<Incident>{
  const row=await db().prepare('SELECT id,room_id,work_order_id,revision,reviewed_at,needs_client_acceptance,client_accepted_at FROM lodging_incidents WHERE id=? AND '+incidentScope).bind(id,...sameScope(p)).first<Incident>();
  if(!row)throw new RequestError('Ocorrência não encontrada neste imóvel.',404);
  return row;
}
async function approvedProperty(p:Property,op:Operator){
  const current=await propertyFor(p.id,op);
  if(current.revision!==p.revision||current.archived_at!==p.archived_at||current.scope_version!==p.scope_version||current.state_code!==p.state_code||current.worksite_id!==p.worksite_id)throw new RequestError(conflict,409);
  await allowed(op);
}
async function fingerprint(value:unknown){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
function actorName(actor:Actor){
  return actor.fullName||actor.displayName;
}
async function priorEvent(owner:string,requestId:string){
  return db().prepare('SELECT e.id,e.incident_id,e.revision,e.request_fingerprint,i.property_id,i.scope_version FROM lodging_incident_events e JOIN lodging_incidents i ON i.id=e.incident_id AND i.owner_id=e.owner_id WHERE e.owner_id=? AND e.request_id=?').bind(owner,requestId).first<Replay>();
}
async function replay(p:Property,requestId:string,hash:string){
  const saved=await priorEvent(p.owner_id,requestId);
  if(!saved)return null;
  if(saved.property_id!==p.id||saved.request_fingerprint!==hash)throw new RequestError('Este formulário já foi salvo com outros dados. Abra uma nova atualização.',409);
  if(saved.scope_version!==p.scope_version)throw new RequestError('Ocorrência não encontrada no escopo atual.',404);
  return {id:saved.incident_id,event_id:saved.id,revision:saved.revision,alreadySaved:true};
}
function eventStatement(input:{id:string;property:Property;incidentId:string;action:string;revision:number;requestId:string;hash:string;actor:Actor;stamp:string}){
  const {id,property,incidentId,action,revision,requestId,hash,actor,stamp}=input;
  return db().prepare('INSERT INTO lodging_incident_events (id,owner_id,incident_id,action,revision,request_id,request_fingerprint,actor_user_id,actor_name,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM lodging_incidents WHERE id=? AND owner_id=? AND last_event_id=?)').bind(id,property.owner_id,incidentId,action,revision,requestId,hash,actor.userId,actorName(actor),stamp,incidentId,property.owner_id,id);
}
function assertWritable(p:Property){
  if(p.archived_at)throw new RequestError('Imóvel arquivado. A ocorrência está disponível para consulta.',409);
}
const noReplay='NOT EXISTS(SELECT 1 FROM lodging_incident_events WHERE owner_id=? AND request_id=?)';

export async function getLodgingIncidents(request:Request){
  try{
    const op=await getOperator();
    if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);
    await allowed(op);
    const q=new URL(request.url).searchParams;
    if([...q.keys()].length!==1)throw new RequestError('Informe somente o imóvel da consulta.');
    const p=await propertyFor(uuid(q.get('property_id')),op);
    const [incidents,orders,pin]=await Promise.all([
      db().prepare(`SELECT i.id,i.room_id,r.name room_name,i.slot_numbers,i.reason,i.responsible,i.due_on,
        i.work_order_id,w.status work_order_status,i.rule_id,i.ruleset_id,i.rule_version,i.impedes,i.needs_client_acceptance,
        i.before_photo_id,i.after_photo_id,i.test_result,i.reviewed_at,i.reviewed_by_name,i.client_evidence_allowed,
        i.client_accepted_at,i.client_accepted_by_name,i.revision,i.created_at,
        (i.impedes=1 AND i.reviewed_at IS NULL AND (EXISTS(
          SELECT 1 FROM occupancy_stays s WHERE s.owner_id=i.owner_id AND s.property_id=i.property_id AND s.room_id=i.room_id
          AND s.scope_version=i.scope_version AND s.state_code IS i.state_code AND s.worksite_id IS i.worksite_id AND s.exit_on IS NULL
          AND (i.slot_numbers IS NULL OR s.slot_number IN (SELECT value FROM json_each(i.slot_numbers)))
        ) OR EXISTS(
          SELECT 1 FROM lodging_reservations b WHERE b.owner_id=i.owner_id AND b.property_id=i.property_id AND b.room_id=i.room_id
          AND b.scope_version=i.scope_version AND b.state_code IS i.state_code AND b.worksite_id IS i.worksite_id AND b.status='reserved'
          AND (i.slot_numbers IS NULL OR b.slot_number IN (SELECT value FROM json_each(i.slot_numbers)))
        ))) needs_relocation
        FROM lodging_incidents i JOIN occupancy_rooms r ON r.id=i.room_id AND r.owner_id=i.owner_id AND r.property_id=i.property_id
        LEFT JOIN work_orders w ON w.id=i.work_order_id AND w.owner_id=i.owner_id AND w.property_id=i.property_id
        WHERE i.owner_id=? AND i.property_id=? AND i.scope_version=? AND i.state_code IS ? AND i.worksite_id IS ?
        ORDER BY (i.reviewed_at IS NULL) DESC,i.created_at DESC,i.id LIMIT 101`).bind(...sameScope(p)).all<Row>(),
      p.archived_at?[]:all(`SELECT id,description,status,opened_on FROM work_orders w WHERE owner_id=? AND property_id=?
        ORDER BY opened_on DESC,created_at DESC,id LIMIT 100`,p.owner_id,p.id),
      p.worksite_id&&p.property_level?findPinnedInventoryRule(db(),p.owner_id,p.worksite_id,p.property_level):null,
    ]);
    const rows=incidents.results.slice(0,100);
    const history=rows.length?await db().prepare(`SELECT e.incident_id,e.action,e.actor_name,e.created_at,i.work_order_id,
      CASE e.action WHEN 'create' THEN i.reason WHEN 'review' THEN i.test_result
        ELSE 'Aceite da conferência vinculada à OS.' END AS reason
      FROM lodging_incident_events e JOIN lodging_incidents i ON i.id=e.incident_id AND i.owner_id=e.owner_id
      WHERE e.owner_id=? AND e.incident_id IN (SELECT value FROM json_each(?)) ORDER BY e.created_at,e.id`)
      .bind(p.owner_id,JSON.stringify(rows.map(row=>row.id))).all<Row>():{results:[]};
    await approvedProperty(p,op);
    return reply({property_id:p.id,can_review:canAdminister(op)&&!p.archived_at,incidents:rows.map(i=>({...i,slot_numbers:i.slot_numbers===null?null:JSON.parse(String(i.slot_numbers)),impedes:i.impedes===1,needs_relocation:i.needs_relocation===1,needs_client_acceptance:i.needs_client_acceptance===1,client_evidence_allowed:i.client_evidence_allowed===1})),
      truncated:incidents.results.length>100,orders,rules:pin?.rules.map(({id,label,blocking})=>({id,label,blocking}))??[],history:history.results});
  }catch(error){return incidentError(error,false);}
}

async function createRecord(body:Row,p:Property,op:Operator,auth:Guard,requestId:string){
  const roomId=uuid(body.room_id);
  const selected=slots(body.slot_numbers);
  const values={room_id:roomId,slot_numbers:selected,reason:text(body.reason,2000),responsible:text(body.responsible,120),due_on:date(body.due_on),rule_id:body.rule_id==null||body.rule_id===''?null:text(body.rule_id,80),work_order_id:body.work_order_id==null||body.work_order_id===''?null:uuid(body.work_order_id)};
  const hash=await fingerprint({action:'create',property_id:p.id,actor:op.actor.userId,...values});
  const previous=await replay(p,requestId,hash);
  if(previous)return previous;
  assertWritable(p);
  const room=await currentRoom(roomId,p);
  if(selected&&(room.capacity_confirmed!==1||room.capacity===null||selected.some(n=>n>room.capacity!)))throw new RequestError('Confira a capacidade do quarto e o número de cada leito.',409);
  const pin=p.worksite_id&&p.property_level?await findPinnedInventoryRule(db(),p.owner_id,p.worksite_id,p.property_level,values.rule_id):null;
  if(values.rule_id&&!pin?.rule)throw new RequestError('A regra selecionada não pertence à versão vigente da obra e da categoria.',409);
  const impedes=pin?.rule?.blocking===true;
  const stamp=new Date().toISOString();
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
  if(values.due_on<today)throw new RequestError('O prazo deve ser hoje ou uma data futura.');
  const propertyGuard=activeScope(p);
  const ruleGuard:Guard=pin?pinnedInventoryRuleGuard(pin,impedes):p.worksite_id&&p.property_level
    ?{sql:'NOT EXISTS(SELECT 1 FROM lodging_inventory_rule_pins WHERE owner_id=? AND worksite_id=? AND category=?)',args:[p.owner_id,p.worksite_id,p.property_level]}
    :{sql:'1',args:[]};
  const createGuard=`${auth.sql} AND ${propertyGuard.sql} AND ${ruleGuard.sql} AND ${noReplay}
    AND EXISTS(SELECT 1 FROM occupancy_rooms WHERE id=? AND ${incidentScope} AND revision=?)`;
  const createArgs=[...auth.args,...propertyGuard.args,...ruleGuard.args,p.owner_id,requestId,room.id,...sameScope(p),room.revision];
  const incidentId=crypto.randomUUID(),eventId=crypto.randomUUID(),orderId=values.work_order_id??crypto.randomUUID();
  const statements:D1PreparedStatement[]=[];
  let orderGuard:Guard;
  if(values.work_order_id){
    const order:WorkOrder|null=await first('SELECT id,version,status,description,opened_on FROM work_orders WHERE id=? AND owner_id=? AND property_id=?',orderId,p.owner_id,p.id);
    if(!order)throw new RequestError('A ordem de serviço precisa pertencer a este imóvel.',404);
    orderGuard={sql:'EXISTS(SELECT 1 FROM work_orders WHERE id=? AND owner_id=? AND property_id=? AND version=?)',args:[orderId,p.owner_id,p.id,order.version]};
  }else{
    const form=new FormData();
    form.set('property_id',p.id);form.set('description',values.reason);form.set('origin','Controle de vagas');form.set('opened_on',today);
    const center:{id:string;client_id:string}|null=p.worksite_id?await first('SELECT c.id,c.client_id FROM cost_centers c JOIN clients e ON e.id=c.client_id AND e.owner_id=c.owner_id WHERE c.id=? AND c.owner_id=?',p.worksite_id,p.owner_id):null;
    if(center){form.set('client_id',center.client_id);form.set('cost_center_id',center.id);}
    const orderScope=await workOrderScope(form,p.owner_id);
    const orderEvent=crypto.randomUUID(),orderRequest=crypto.randomUUID(),priority=impedes?'high':'normal';
    const snapshot={...orderScope.data,responsible:values.responsible,priority,status:'open',closed_on:null,pending_note:'',version:1};
    statements.push(db().prepare(`INSERT INTO work_orders (id,owner_id,property_id,client_id,cost_center_id,property_name,address,client_name,cost_center_name,description,origin,responsible,priority,status,opened_on,version,last_event_id,created_by,created_at,updated_by,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${createGuard}${orderScope.sql}`)
      .bind(orderId,p.owner_id,p.id,snapshot.client_id,snapshot.cost_center_id,snapshot.property_name,snapshot.address,snapshot.client_name,snapshot.cost_center_name,snapshot.description,snapshot.origin,snapshot.responsible,priority,snapshot.status,today,1,orderEvent,op.actor.userId,stamp,op.actor.userId,stamp,...createArgs,...orderScope.args));
    orderGuard={sql:'EXISTS(SELECT 1 FROM work_orders WHERE id=? AND owner_id=? AND property_id=? AND last_event_id=?)',args:[orderId,p.owner_id,p.id,orderEvent]};
    statements.push(db().prepare(`INSERT INTO work_order_events (id,owner_id,work_order_id,action,snapshot,note,actor_user_id,actor_name,photo_count,request_fingerprint,request_id,created_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ${orderGuard.sql}`)
      .bind(orderEvent,p.owner_id,orderId,'create',JSON.stringify(snapshot),'Aberta no Controle de vagas.',op.actor.userId,actorName(op.actor),0,hash,orderRequest,stamp,...orderGuard.args));
  }
  const position=statements.length;
  statements.push(db().prepare(`INSERT INTO lodging_incidents
    (id,owner_id,property_id,room_id,state_code,worksite_id,scope_version,slot_numbers,reason,responsible,due_on,work_order_id,rule_id,ruleset_id,rule_version,impedes,needs_client_acceptance,revision,last_event_id,created_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${createGuard} AND ${orderGuard.sql} AND NOT EXISTS(SELECT 1 FROM lodging_incidents WHERE work_order_id=?)`)
    .bind(incidentId,p.owner_id,p.id,roomId,p.state_code,p.worksite_id,p.scope_version,selected?JSON.stringify(selected):null,values.reason,values.responsible,values.due_on,orderId,values.rule_id,pin?.rulesetId??null,pin?.version??null,Number(impedes),Number(pin?.requiresClientAcceptance??false),1,eventId,stamp,...createArgs,...orderGuard.args,orderId));
  statements.push(eventStatement({id:eventId,property:p,incidentId,action:'create',revision:1,requestId,hash,actor:op.actor,stamp}));
  const results=await db().batch(statements);
  if(!results[position]?.meta.changes){
    await allowed(op);
    const saved=await replay(p,requestId,hash);
    if(saved)return saved;
    throw new RequestError('Confira o imóvel, o quarto e a versão da regra. Cada OS pode atender uma ocorrência.',409);
  }
  return {id:incidentId,event_id:eventId,revision:1,work_order_id:orderId,alreadySaved:false};
}

async function reviewRecord(body:Row,p:Property,op:Operator,auth:Guard,requestId:string){
  if(!canAdminister(op))throw new RequestError('Somente a gestão administradora pode conferir e liberar a vaga.',403);
  const incidentId=uuid(body.incident_id),expected=revision(body.expected_revision);
  const beforePhoto=uuid(body.before_photo_id),afterPhoto=uuid(body.after_photo_id);
  if(beforePhoto===afterPhoto)throw new RequestError('Escolha fotos distintas para antes e depois.');
  if(body.test_passed!==true)throw new RequestError('Confirme o teste aprovado para registrar a conferência.');
  if(body.client_evidence_allowed!==undefined&&typeof body.client_evidence_allowed!=='boolean')throw new RequestError('Confira a autorização das imagens.');
  const testResult=text(body.test_result,2000),clientEvidenceAllowed=body.client_evidence_allowed===true;
  const hash=await fingerprint({action:'review',property_id:p.id,incident_id:incidentId,expected_revision:expected,before_photo_id:beforePhoto,after_photo_id:afterPhoto,test_result:testResult,client_evidence_allowed:clientEvidenceAllowed,actor:op.actor.userId});
  const previous=await replay(p,requestId,hash);
  if(previous)return previous;
  assertWritable(p);
  const incident=await currentIncident(incidentId,p);
  await currentRoom(incident.room_id,p);
  if(incident.reviewed_at||incident.revision!==expected)throw new RequestError(conflict,409);
  const stamp=new Date().toISOString(),eventId=crypto.randomUUID(),propertyGuard=activeScope(p);
  const evidenceGuard=`EXISTS(
    SELECT 1 FROM work_orders w
    JOIN work_order_photos b ON b.id=? AND b.work_order_id=w.id AND b.owner_id=w.owner_id
    JOIN work_order_photos a ON a.id=? AND a.work_order_id=w.id AND a.owner_id=w.owner_id
    WHERE w.id=? AND w.owner_id=? AND w.property_id=? AND w.status='completed'
  )`;
  const evidenceArgs=[beforePhoto,afterPhoto,incident.work_order_id,p.owner_id,p.id];
  if(!await first('SELECT 1 valid WHERE '+evidenceGuard,...evidenceArgs))throw new RequestError('Conclua a ordem de serviço e escolha as fotos de antes e depois vinculadas à mesma OS.',409);
  const update=db().prepare(`UPDATE lodging_incidents SET before_photo_id=?,after_photo_id=?,test_result=?,reviewed_at=?,reviewed_by=?,reviewed_by_name=?,client_evidence_allowed=?,revision=revision+1,last_event_id=?
    WHERE id=? AND ${incidentScope} AND revision=? AND reviewed_at IS NULL AND ${auth.sql} AND ${propertyGuard.sql} AND ${evidenceGuard} AND ${noReplay}`)
    .bind(beforePhoto,afterPhoto,testResult,stamp,op.actor.userId,actorName(op.actor),Number(clientEvidenceAllowed),eventId,incidentId,...sameScope(p),expected,...auth.args,...propertyGuard.args,...evidenceArgs,p.owner_id,requestId);
  const [result]=await db().batch([update,eventStatement({id:eventId,property:p,incidentId,action:'review',revision:expected+1,requestId,hash,actor:op.actor,stamp})]);
  if(!result.meta.changes){
    await allowed(op);
    const saved=await replay(p,requestId,hash);
    if(saved)return saved;
    throw new RequestError(conflict,409);
  }
  return {id:incidentId,event_id:eventId,revision:expected+1,alreadySaved:false};
}

async function clientAccept(body:Row,propertyId:string,requestId:string){
  const denied=()=>new RequestError('Ocorrência não encontrada para este acesso.',404);
  const p=await db().prepare(propertySql+' WHERE p.id=?').bind(propertyId).first<Property>();
  if(!p?.worksite_id)throw denied();
  const access=await getLodgingClientAccess(p.worksite_id);
  if(!access||access.ownerId!==p.owner_id)throw denied();
  const auth=lodgingClientGuard(access);
  const assertAccess=async()=>{
    if(!await db().prepare('SELECT 1 allowed WHERE '+auth.sql).bind(...auth.args).first())throw denied();
  };
  await assertAccess();
  assertWritable(p);
  const incidentId=uuid(body.incident_id),expected=revision(body.expected_revision);
  const hash=await fingerprint({action:'client_accept',property_id:p.id,incident_id:incidentId,expected_revision:expected,actor:access.actor.userId});
  const previous=await replay(p,requestId,hash);
  if(previous)return previous;
  const incident=await currentIncident(incidentId,p);
  if(incident.revision!==expected||incident.needs_client_acceptance!==1||!incident.reviewed_at||incident.client_accepted_at){
    throw new RequestError('O aceite depende da conferência da Mobíliza e da exigência registrada para a obra.',409);
  }
  const stamp=new Date().toISOString(),eventId=crypto.randomUUID(),propertyGuard=activeScope(p);
  const update=db().prepare(`UPDATE lodging_incidents SET client_accepted_at=?,client_accepted_by=?,client_accepted_by_name=?,revision=revision+1,last_event_id=?
    WHERE id=? AND ${incidentScope} AND revision=? AND reviewed_at IS NOT NULL AND needs_client_acceptance=1 AND client_accepted_at IS NULL
    AND ${auth.sql} AND ${propertyGuard.sql} AND ${noReplay}`)
    .bind(stamp,access.actor.userId,actorName(access.actor),eventId,incidentId,...sameScope(p),expected,...auth.args,...propertyGuard.args,p.owner_id,requestId);
  const [result]=await db().batch([update,eventStatement({id:eventId,property:p,incidentId,action:'client_accept',revision:expected+1,requestId,hash,actor:access.actor,stamp})]);
  if(!result.meta.changes){
    await assertAccess();
    const saved=await replay(p,requestId,hash);
    if(saved)return saved;
    throw new RequestError(conflict,409);
  }
  return {id:incidentId,event_id:eventId,revision:expected+1,alreadySaved:false};
}

export async function postLodgingIncident(request:Request){
  try{
    requireSameOrigin(request);
    const body:Row=await boundedJson(request,8192);
    if(!body||typeof body!=='object'||Array.isArray(body)||body.confirmed!==true)throw new RequestError('Confira os dados e confirme o registro.');
    const propertyId=uuid(body.property_id),requestId=uuid(body.request_id);
    if(body.action==='client_accept')return reply(await clientAccept(body,propertyId,requestId));
    if(body.action!=='create'&&body.action!=='review')throw new RequestError('Ação de ocorrência inválida.');
    const op=await getOperator();
    if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);
    const auth=await allowed(op),p=await propertyFor(propertyId,op);
    return reply(await (body.action==='create'?createRecord:reviewRecord)(body,p,op,auth,requestId));
  }catch(error){return incidentError(error,true);}
}

function incidentError(error:unknown,write:boolean){
  if(error instanceof RequestError)return reply({error:error.message},error.status);
  return reply({error:write?'Não foi possível confirmar a ocorrência. Confira o registro antes de tentar novamente.':'Não foi possível carregar as ocorrências.'},503);
}
