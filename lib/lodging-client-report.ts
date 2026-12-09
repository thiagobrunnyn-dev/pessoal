import {getChatGPTUser} from '../app/chatgpt-auth';
import {getAdministrator,operatorGuard,type Operator} from './app-access';
import {RequestError} from './http-security';
import {getLodgingClientAccess,listLodgingClientWorksites,lodgingClientGuard} from './lodging-client-access';
import {bucket,db,noCache} from './maintenance';
import type {OccupancyRoom} from './occupancy';
import {blockedVacancyClaims,buildVacancyOverview,type VacancyClaim,type VacancyOverview} from './occupancy-vacancies';
import {sanitizePhoto} from './photo-privacy';

type Guard={sql:string;args:unknown[]};
type Scope={ownerId:string;worksiteId:string;permission:Guard;canAccept:boolean};
type Property={id:string;name:string};
type Room=Pick<OccupancyRoom,'id'|'property_id'|'name'|'capacity'|'revision'>&{capacity_confirmed:number};
type Block={room_id:string;slot_numbers:string|null};
type RawIncident={
  id:string;property_id:string;room_name:string;slot_numbers:string|null;
  work_order_id:string|null;work_order_status:string|null;impedes:number;
  reviewed_at:string|null;reviewed_by_name:string|null;needs_client_acceptance:number;
  client_accepted_at:string|null;client_accepted_by_name:string|null;revision:number;
  before_photo_id:string|null;after_photo_id:string|null;
};
type Photo={object_key:string;content_type:string};
type ClientIncident=Omit<RawIncident,'slot_numbers'|'impedes'|'needs_client_acceptance'|'before_photo_id'|'after_photo_id'>&{
  slot_numbers:number[]|null;impedes:boolean;needs_client_acceptance:boolean;before_photo_id?:string;after_photo_id?:string;
};
export type LodgingClientReport={properties:(Property&{vacancies:VacancyOverview})[];incidents:ClientIncident[];can_accept:boolean};

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const inaccessible=()=>new RequestError('Obra ou evidência indisponível para este acesso.',404);
const response=(data:unknown,status=200)=>Response.json(data,{status,headers:noCache});

function selectWorksites(admin:Operator){
  const auth=operatorGuard(admin);
  return db().prepare(`SELECT id,name FROM cost_centers WHERE owner_id=? AND archived_at IS NULL AND (${auth.sql}) ORDER BY name,id`)
    .bind(admin.ownerId,...auth.args).all<Property>();
}

async function worksiteScope(worksiteId:string,admin:Operator|null):Promise<Scope>{
  if(admin)return {ownerId:admin.ownerId,worksiteId,permission:operatorGuard(admin),canAccept:false};
  const allowed=await getLodgingClientAccess(worksiteId);
  if(!allowed)throw inaccessible();
  return {ownerId:allowed.ownerId,worksiteId,permission:lodgingClientGuard(allowed),canAccept:true};
}

function worksiteGuard(scope:Scope):Guard{
  return {
    sql:`EXISTS(SELECT 1 FROM cost_centers WHERE id=? AND owner_id=? AND archived_at IS NULL) AND (${scope.permission.sql})`,
    args:[scope.worksiteId,scope.ownerId,...scope.permission.args],
  };
}

async function assertWorksite(scope:Scope){
  const guard=worksiteGuard(scope);
  if(!await db().prepare('SELECT 1 allowed WHERE '+guard.sql).bind(...guard.args).first())throw inaccessible();
}

function currentWorksiteRows(scope:Scope){
  const guard=worksiteGuard(scope);
  return {
    sql:`WITH current_properties AS (
      SELECT p.id,p.name,p.owner_id,p.state_code,p.worksite_id,COALESCE(s.version,0) scope_version
      FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id
      WHERE p.owner_id=? AND p.worksite_id=? AND p.archived_at IS NULL AND ${guard.sql}
    ), current_rooms AS (
      SELECT r.id,r.property_id,r.owner_id,r.state_code,r.worksite_id,r.scope_version,r.name,r.capacity,r.capacity_confirmed,r.revision
      FROM occupancy_rooms r JOIN current_properties p ON p.id=r.property_id AND p.owner_id=r.owner_id
      AND p.state_code IS r.state_code AND p.worksite_id IS r.worksite_id AND p.scope_version=r.scope_version
    ), scoped_incidents AS (
      SELECT i.id,i.owner_id,i.property_id,i.worksite_id,i.room_id,r.name room_name,i.slot_numbers,i.work_order_id,
      i.impedes,i.reviewed_at,i.reviewed_by_name,i.needs_client_acceptance,i.client_accepted_at,i.client_accepted_by_name,
      i.revision,i.before_photo_id,i.after_photo_id,i.client_evidence_allowed,i.created_at
      FROM lodging_incidents i JOIN current_rooms r ON r.id=i.room_id AND r.property_id=i.property_id AND r.owner_id=i.owner_id
      AND r.state_code IS i.state_code AND r.worksite_id IS i.worksite_id AND r.scope_version=i.scope_version
    ) `,
    args:[scope.ownerId,scope.worksiteId,...guard.args],
  };
}

const belongsToRoom=(alias:string)=>`r.id=${alias}.room_id AND r.owner_id=${alias}.owner_id AND r.property_id=${alias}.property_id
  AND r.state_code IS ${alias}.state_code AND r.worksite_id IS ${alias}.worksite_id AND r.scope_version=${alias}.scope_version`;
const scopedOrder='w.id=i.work_order_id AND w.owner_id=i.owner_id AND w.property_id=i.property_id AND (w.cost_center_id IS NULL OR w.cost_center_id=i.worksite_id)';
const approvedEvidence='i.reviewed_at IS NOT NULL AND i.client_evidence_allowed=1';

/** Build a report using only column projections intended for the client. */
async function report(scope:Scope):Promise<LodgingClientReport>{
  const query=currentWorksiteRows(scope);
  const select=(sql:string,...args:unknown[])=>db().prepare(query.sql+sql).bind(...query.args,...args);
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  await assertWorksite(scope);
  const result=await db().batch([
    select('SELECT id,name FROM current_properties ORDER BY name,id LIMIT 1001'),
    select('SELECT id,property_id,name,capacity,capacity_confirmed,revision FROM current_rooms ORDER BY name,id LIMIT 4001'),
    select(`SELECT s.room_id,s.slot_number,'occupied' status FROM occupancy_stays s JOIN current_rooms r ON ${belongsToRoom('s')} WHERE s.exit_on IS NULL
      UNION ALL SELECT b.room_id,b.slot_number,'reserved' status FROM lodging_reservations b JOIN current_rooms r ON ${belongsToRoom('b')}
      WHERE b.status='reserved' AND b.starts_on<=? AND b.ends_on>? LIMIT 40001`,today,today),
    select('SELECT room_id,slot_numbers FROM scoped_incidents WHERE impedes=1 AND reviewed_at IS NULL LIMIT 4001'),
    select(`SELECT i.id,i.property_id,i.room_name,i.slot_numbers,w.id work_order_id,w.status work_order_status,i.impedes,
      i.reviewed_at,i.reviewed_by_name,i.needs_client_acceptance,i.client_accepted_at,i.client_accepted_by_name,i.revision,
      CASE WHEN ${approvedEvidence} THEN b.id END before_photo_id,
      CASE WHEN ${approvedEvidence} THEN a.id END after_photo_id
      FROM scoped_incidents i LEFT JOIN work_orders w ON ${scopedOrder}
      LEFT JOIN work_order_photos b ON b.id=i.before_photo_id AND b.owner_id=w.owner_id AND b.work_order_id=w.id
      LEFT JOIN work_order_photos a ON a.id=i.after_photo_id AND a.owner_id=w.owner_id AND a.work_order_id=w.id
      ORDER BY (i.reviewed_at IS NULL) DESC,i.created_at DESC,i.id LIMIT 4001`),
  ]);
  await assertWorksite(scope);
  const [properties,rooms,claims,blocks,incidents]=result.map(value=>value.results) as [Property[],Room[],VacancyClaim[],Block[],RawIncident[]];
  if(properties.length>1000||rooms.length>4000||claims.length>40000||blocks.length>4000||incidents.length>4000||
    rooms.reduce((sum,room)=>sum+(room.capacity_confirmed===1?room.capacity??0:0),0)>40000){
    throw new RequestError('Esta obra tem mais registros do que a consulta pode mostrar de uma só vez.',422);
  }
  const operationalRooms=rooms.map(room=>({...room,capacity_confirmed:room.capacity_confirmed===1,available_count:null,occupied_count:0,scope_changed:false}));
  const roomsByProperty=new Map<string,OccupancyRoom[]>();
  const claimsByRoom=new Map<string,VacancyClaim[]>();
  for(const room of operationalRooms){
    const group=roomsByProperty.get(room.property_id)??[];
    group.push(room);roomsByProperty.set(room.property_id,group);
  }
  for(const claim of [...claims,...blockedVacancyClaims(operationalRooms,blocks)]){
    const group=claimsByRoom.get(claim.room_id)??[];
    group.push(claim);claimsByRoom.set(claim.room_id,group);
  }
  return {
    properties:properties.map(property=>{
      const propertyRooms=roomsByProperty.get(property.id)??[];
      return {...property,vacancies:buildVacancyOverview(propertyRooms,propertyRooms.flatMap(room=>claimsByRoom.get(room.id)??[]))};
    }),
    incidents:incidents.map(({slot_numbers,impedes,needs_client_acceptance,before_photo_id,after_photo_id,...safe})=>({
      ...safe,slot_numbers:slot_numbers===null?null:JSON.parse(slot_numbers),impedes:impedes===1,needs_client_acceptance:needs_client_acceptance===1,
      ...(before_photo_id?{before_photo_id}:{}),...(after_photo_id?{after_photo_id}:{}),
    })),
    can_accept:scope.canAccept,
  };
}

async function clientPhoto(scope:Scope,photoId:string){
  const query=currentWorksiteRows(scope);
  const currentPhoto=()=>db().prepare(query.sql+`SELECT f.object_key,f.content_type
    FROM scoped_incidents i JOIN work_orders w ON ${scopedOrder}
    JOIN work_order_photos f ON f.work_order_id=w.id AND f.owner_id=w.owner_id AND (f.id=i.before_photo_id OR f.id=i.after_photo_id)
    WHERE f.id=? AND ${approvedEvidence}`).bind(...query.args,photoId).first<Photo>();
  const allowed=await currentPhoto();
  if(!allowed)throw inaccessible();
  const object=await bucket().get(allowed.object_key);
  if(!object)throw inaccessible();
  const image=sanitizePhoto(await object.arrayBuffer(),allowed.content_type);
  const current=await currentPhoto();
  if(!current||current.object_key!==allowed.object_key||current.content_type!==allowed.content_type)throw inaccessible();
  return new Response(image.buffer as ArrayBuffer,{headers:{...noCache,'Content-Type':allowed.content_type,'Content-Disposition':'inline'}});
}

export async function getLodgingClientReport(request:Request){
  try{
    const query=new URL(request.url).searchParams;
    for(const key of query.keys())if(!['worksite_id','photo_id'].includes(key)||query.getAll(key).length!==1)throw new RequestError('Consulta inválida.');
    const admin=await getAdministrator();
    if(!query.size){
      if(admin)return response({worksites:(await selectWorksites(admin)).results,can_manage:true});
      const actor=await getChatGPTUser();
      if(!actor)return response({error:'Entre para consultar as obras autorizadas.'},401);
      const worksites=await listLodgingClientWorksites(actor);
      return response({worksites:worksites.map(({id,name})=>({id,name})),can_manage:false});
    }
    const worksiteId=query.get('worksite_id'),photoId=query.get('photo_id');
    if(!worksiteId||!uuid.test(worksiteId)||photoId!==null&&!uuid.test(photoId))throw new RequestError('Identificação inválida.');
    const scope=await worksiteScope(worksiteId,admin);
    return photoId?await clientPhoto(scope,photoId):response(await report(scope));
  }catch(error){
    if(error instanceof RequestError)return response({error:error.message},error.status);
    return response({error:'Não foi possível carregar a consulta da obra.'},503);
  }
}
