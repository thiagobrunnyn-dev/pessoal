import {env} from 'cloudflare:workers';
import {getOperator} from '../../../lib/app-access';
import {guestWhatsappSuggestion} from '../../../lib/guest-whatsapp-suggestion';
import {RequestError} from '../../../lib/http-security';
import {db,noCache} from '../../../lib/maintenance';
import {isRegionalRequest} from '../../../lib/regional-access';
import {serviceReadGuard} from '../../../lib/service-providers';

export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{...noCache,'Referrer-Policy':'no-referrer'}});

export async function GET(request:Request){
 try{
  const op=await getOperator();
  if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);
  if(op.integrationId||isRegionalRequest())return reply({error:'Dados disponíveis apenas na triagem da gestão global.'},403);
  const id=new URL(request.url).searchParams.get('id')||'';
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))return reply({suggestion:null});
  await serviceReadGuard(op);
  const suggestion=await guestWhatsappSuggestion(db(),{ownerId:op.ownerId,id,
   identityKey:env.MOBILIZA_WHATSAPP_REQUEST_IDENTITY_KEY,session:env.MOBILIZA_WHATSAPP_REQUEST_SESSION});
  await serviceReadGuard(op);
  return reply({suggestion});
 }catch(error){
  return reply({error:error instanceof RequestError?error.message:'Não foi possível conferir a sugestão de imóvel.'},error instanceof RequestError?error.status:503);
 }
}
