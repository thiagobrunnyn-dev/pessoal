import {getAdministrator} from '../../../lib/app-access';
import {boundedJson, requireSameOrigin, RequestError} from '../../../lib/http-security';
import {noCache} from '../../../lib/maintenance';
import {listOperationalTests, updateOperationalTest} from '../../../lib/operational-test-trash';

export const dynamic='force-dynamic';
async function handle(request?:Request){
  try{
    const op=await getAdministrator();
    if(!op)throw new RequestError('Acesso restrito à administração geral.',403);
    if(request)requireSameOrigin(request);
    const result=request ? await updateOperationalTest(op,await boundedJson(request)) : await listOperationalTests(op);
    return Response.json(result,{headers:noCache});
  }catch(e){
    return Response.json({error:e instanceof RequestError?e.message:'Não foi possível consultar ou alterar os registros de teste.'},
      {headers:noCache,status:e instanceof RequestError?e.status:503});
  }
}
export async function GET(){return handle();}
export async function POST(request:Request){return handle(request);}
