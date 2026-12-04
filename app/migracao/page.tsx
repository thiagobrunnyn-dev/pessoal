import {requireOwnerUser} from '../../lib/owner-access';
import {EXPORT_EXPIRES_AT} from '../../lib/migration-export';
export const dynamic='force-dynamic';
export default async function MigrationPage(){
  await requireOwnerUser('/migracao');
  return <main style={{maxWidth:720,margin:'64px auto',padding:24,fontFamily:'sans-serif',color:'#203c4d'}}>
    <a href="/">← Voltar ao painel</a><h1>Recuperação para o painel oficial</h1>
    <p>Exportação dos cadastros, históricos e arquivos vinculados aos registros da Mobiliza. O download preserva os dados do sistema anterior.</p>
    <p>Este recurso é exclusivo do proprietário. Sessões de login, chaves de integração e permissões de usuários ficam fora da exportação.</p>
    {Date.now()<=EXPORT_EXPIRES_AT?<a href="/api/migration-export" download="mobiliza-migracao.tar" style={{display:'inline-block',padding:'14px 20px',borderRadius:8,background:'#e87525',color:'white',fontWeight:700}}>Baixar dados e arquivos para migração</a>:<p>O período desta exportação foi encerrado.</p>}
  </main>;
}
