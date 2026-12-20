import {getOperator} from '../../../lib/app-access';
import {pdfImportList,savePdfImport,originalPdf} from '../../../lib/inspection-pdf-imports';
import {boundedForm,requireSameOrigin,RequestError} from '../../../lib/http-security';
import {noCache} from '../../../lib/maintenance';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:noCache});
export async function GET(request:Request){try{const op=await getOperator();if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);const q=new URL(request.url).searchParams;return q.has('file')?await originalPdf(op,q.get('file')!):reply(await pdfImportList(op,q.get('property_id')||''));}catch(e){return reply({error:e instanceof RequestError?e.message:'Não foi possível consultar os PDFs.'},e instanceof RequestError?e.status:503);}}
export async function POST(request:Request){try{requireSameOrigin(request);const op=await getOperator();if(!op)return reply({error:'Acesso restrito à gestão autorizada.'},401);return reply(await savePdfImport(op,await boundedForm(request,12*1024*1024+150000)));}catch(e){return reply({error:e instanceof RequestError?e.message:'Não foi possível confirmar o resultado. Atualize a lista antes de reenviar.'},e instanceof RequestError?e.status:503);}}
