import {getOperator,operatorGuard,recheckOperator,type Operator} from '../../../../lib/app-access';
import {db,first,bucket} from '../../../../lib/maintenance';
import {boundedForm,RequestError,requireSameOrigin} from '../../../../lib/http-security';
import {sanitizePhoto} from '../../../../lib/photo-privacy';
import {FRONT_PHOTO_FORM_LIMIT,PRIVATE_FRONT_PHOTO_HEADERS,PropertyFrontPhotoError,readPropertyFrontPhoto} from '../../../../lib/property-front-photo';
import {roomPhotoScope,roomPhotoUpdate} from '../../../../lib/occupancy-room-photo';

export const dynamic='force-dynamic';
const headers=PRIVATE_FRONT_PHOTO_HEADERS;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=(v:unknown)=>{if(typeof v!=='string'||!uuid.test(v))throw new RequestError('Identificação inválida.');return v;};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
const failure=(e:unknown)=>reply({error:e instanceof RequestError||e instanceof PropertyFrontPhotoError?e.message.replace('da frente do imóvel','do quarto'):'Não foi possível confirmar a foto. Atualize o quarto antes de tentar novamente.'},e instanceof RequestError?e.status:e instanceof PropertyFrontPhotoError?400:503);
async function current(op:Operator,roomId:string){
  await recheckOperator(op);
  const guard=operatorGuard(op);
  return first(`SELECT r.id,r.property_id,r.revision,p.revision property_revision,r.state_code,r.worksite_id,r.scope_version,a.asset_id,a.object_key,a.content_type ${roomPhotoScope} WHERE r.id=? AND r.owner_id=? AND ${guard.sql}`,roomId,op.ownerId,...guard.args);
}
export async function GET(request:Request){
  try{
    const op=await getOperator();if(!op||op.integrationId)return reply({error:'Acesso restrito.'},401);
    const q=new URL(request.url).searchParams,room=id(q.get('room_id')),asset=id(q.get('asset_id'));
    const row=await current(op,room);
    if(!row||row.asset_id!==asset)return reply({error:'Foto não encontrada.'},404);
    const object=await bucket().get(row.object_key);
    if(!object)return reply({error:'Foto não encontrada.'},404);
    const bytes=sanitizePhoto(await object.arrayBuffer(),row.content_type);
    const valid=await current(op,room);
    if(!valid||valid.asset_id!==asset||valid.object_key!==row.object_key)return reply({error:'Foto não encontrada.'},404);
    return new Response(bytes.buffer as ArrayBuffer,{headers:{...headers,'Content-Type':row.content_type}});
  }catch(e){return failure(e);}
}
export async function POST(request:Request){
  try{
    const op=await getOperator();if(!op||op.integrationId)return reply({error:'Acesso restrito.'},401);
    requireSameOrigin(request);
    const form=await boundedForm(request,FRONT_PHOTO_FORM_LIMIT);
    for(const k of form.keys())if(!['room_id','property_id','room_revision','asset_id','front_photo'].includes(k)||form.getAll(k).length!==1)throw new RequestError('Formulário inválido.');
    const roomId=id(form.get('room_id')),propertyId=id(form.get('property_id')),previous=form.get('asset_id')?id(form.get('asset_id')):null;
    const roomRevision=String(form.get('room_revision')??'');
    if(!/^\d+$/.test(roomRevision)||!Number.isSafeInteger(Number(roomRevision)))throw new RequestError('Revisão inválida.');
    const row=await current(op,roomId);
    if(!row||row.property_id!==propertyId)throw new RequestError('Quarto não encontrado neste imóvel.',404);
    if(row.revision!==Number(roomRevision)||(row.asset_id??null)!==previous)throw new RequestError('O quarto mudou. Atualize antes de salvar a foto.',409);
    const photo=await readPropertyFrontPhoto(form,sanitizePhoto);
    const asset=crypto.randomUUID(),key='occupancy-room-photos/'+roomId+'/'+asset;
    await bucket().put(key,photo.bytes,{httpMetadata:{contentType:photo.contentType}});
    await recheckOperator(op);
    const guard=operatorGuard(op);
    const written=await db().prepare(roomPhotoUpdate(guard.sql)).bind(asset,key,photo.contentType,new Date().toISOString(),op.actor.userId,roomId,propertyId,op.ownerId,row.revision,row.property_revision,previous,...guard.args).run();
    if(!written.meta.changes){
      await bucket().delete(key).catch(()=>{});
      throw new RequestError('O quarto ou o acesso mudou. Atualize antes de salvar a foto.',409);
    }
    if(row.object_key&&row.asset_id===previous)await bucket().delete(row.object_key).catch(()=>{});
    return reply({asset_id:asset});
  }catch(e){return failure(e);}
}
