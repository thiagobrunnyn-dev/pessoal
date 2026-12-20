import {getOperator} from '../../../lib/app-access';
import {ksiList,saveKsi} from '../../../lib/ksi-visits';
import {boundedJson,requireSameOrigin,RequestError} from '../../../lib/http-security';
import {noCache} from '../../../lib/maintenance';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:noCache});
export async function GET(request:Request){try{const op=await getOperator();if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);const q=new URL(request.url).searchParams;return reply(await ksiList(op,q.get('q')||'',q.get('state')||'',q.get('status')||''));}catch(e){return reply({error:e instanceof RequestError?e.message:'Área KSI indisponível. Nenhuma ficha foi alterada.'},e instanceof RequestError?e.status:503);}}
export async function POST(request:Request){try{requireSameOrigin(request);const op=await getOperator();if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);return reply(await saveKsi(op,await boundedJson(request,24000)));}catch(e){return reply({error:e instanceof RequestError?e.message:'Não foi possível confirmar o salvamento. Atualize a lista antes de reenviar.'},e instanceof RequestError?e.status:503);}}
