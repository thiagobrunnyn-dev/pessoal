import {getOwnerUser} from '../../../lib/owner-access';
import {db,bucket} from '../../../lib/maintenance';
import {EXPORT_EXPIRES_AT,EXPORT_HEADERS,migrationSnapshot,migrationArchive} from '../../../lib/migration-export';
export const dynamic='force-dynamic';
export async function GET(request:Request) {
  if(!await getOwnerUser())return new Response('Acesso exclusivo do proprietário.',{status:403,headers:EXPORT_HEADERS});
  if(Date.now()>EXPORT_EXPIRES_AT)return new Response('Exportação de migração encerrada.',{status:410,headers:EXPORT_HEADERS});
  if(request.headers.get('Sec-Fetch-Site')==='cross-site')return new Response('Abra a exportação dentro do painel.',{status:403,headers:EXPORT_HEADERS});
  try{
    const owner=await getOwnerUser();if(!owner)return new Response('Acesso restrito.',{status:403,headers:EXPORT_HEADERS});
    const snapshot=await migrationSnapshot(db(),owner.userId);
    return new Response(migrationArchive(snapshot,bucket()),{headers:{...EXPORT_HEADERS,'Content-Type':'application/x-tar','Content-Disposition':'attachment; filename="mobiliza-migracao.tar"'}});
  }catch{return new Response('Não foi possível preparar a exportação.',{status:503,headers:EXPORT_HEADERS});}
}
