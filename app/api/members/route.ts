import {env} from 'cloudflare:workers';
import {recoveryEnabled} from '../../../lib/supabase-auth';
import {getChatGPTUser} from '../../chatgpt-auth';
import {SITE_OWNER_ID} from '../../../lib/owner-access';
import {MEMBER_INVITATIONS,getAdministrator,invitationFor,memberTitle,operatorGuard,recheckOperator} from '../../../lib/app-access';
import {isMemberRole,isSupabaseMemberId,SUPABASE_MEMBER_SQL} from '../../../lib/member-roles';
import {all,first,db,clean,noCache} from '../../../lib/maintenance';
import {boundedJson,requireSameOrigin,RequestError} from '../../../lib/http-security';
export const dynamic='force-dynamic';const reply=(d:unknown,status=200)=>Response.json(d,{status,headers:noCache});
function canManageAccount(userId:string,actorId:string,status:string){
  const providerOwnerId=env.MOBILIZA_SUPABASE_OWNER_ID?.trim().toLowerCase();
  return status==='active' && isSupabaseMemberId(userId) && userId!==actorId &&
    userId!==SITE_OWNER_ID && userId!=='supabase:'+providerOwnerId;
}
export async function GET(request:Request){
  try{
    const user=await getChatGPTUser();
    if(!user)return reply({error:'Entre na sua conta para continuar.'},401);
    if(new URL(request.url).searchParams.get('self')==='1'){
      const eligible=user.userId!==SITE_OWNER_ID&&!!invitationFor(user.email);
      const record=await first('SELECT status,requested_at FROM app_members WHERE user_id=?',user.userId);
      return reply({email:user.email,eligible,status:record?.status||'not_requested',title:invitationFor(user.email)?.title,reference:user.userId});
    }
    const admin=await getAdministrator();
    if(!admin)return reply({error:'Acesso exclusivo de administradores.'},403);
    const members=await all('SELECT user_id,email,display_name,role,status,revision,requested_at,approved_at,revoked_at,uniformes_enabled FROM app_members WHERE email IN ('+MEMBER_INVITATIONS.map(()=>'?').join(',')+') OR ('+SUPABASE_MEMBER_SQL+') ORDER BY requested_at DESC',...MEMBER_INVITATIONS.map(x=>x.email));
    await recheckOperator(admin);
    return reply({invitations:MEMBER_INVITATIONS,actor_id:admin.actor.userId,members:members.map(member=>{
      const canManage=canManageAccount(member.user_id,admin.actor.userId,member.status);
      return {...member,can_change_role:canManage,can_manage_password:canManage&&env.MOBILIZA_SUPABASE_AUTH==='1',
        can_send_password_link:canManage&&recoveryEnabled(env,member.user_id,member.email)};
    })});
  }catch{return reply({error:'Não foi possível consultar os acessos.'},503);}
}
export async function POST(request:Request){try{requireSameOrigin(request);const user=await getChatGPTUser();if(!user)return reply({error:'Entre na sua conta para continuar.'},401);const body=await boundedJson(request),now=new Date().toISOString();
 if(!body||typeof body!=='object'||Array.isArray(body))throw new RequestError('Solicitação inválida.');
 if(body.action==='request'){const invitation=invitationFor(user.email);if(user.userId===SITE_OWNER_ID||!invitation)throw new RequestError('Esta conta não possui cadastro gerencial pendente.',403);await db().prepare("INSERT INTO app_members (user_id,email,display_name,role,status,requested_at) VALUES (?,?,?,?,'pending',?) ON CONFLICT(user_id) DO NOTHING").bind(user.userId,invitation.email,invitation.name,invitation.role,now).run();return reply({ok:true,status:(await first('SELECT status FROM app_members WHERE user_id=?',user.userId)).status});}
 const admin=await getAdministrator();if(!admin)throw new RequestError('Apenas administradores podem liberar ou encerrar acesso gerencial.',403);const auth=operatorGuard(admin);const id=clean(body.user_id,200);if(!id||id===SITE_OWNER_ID)throw new RequestError('Conta inválida.');const member=await first('SELECT user_id,status,email,role FROM app_members WHERE user_id=?',id);if(!member||!memberTitle({userId:id,email:member.email,role:member.role}))throw new RequestError('Solicitação não encontrada.',404);
 if(member.status==='provisioning')throw new RequestError('Conclua a verificação da conta pendente antes de alterar o acesso.',409);
 if(body.action==='set_role'){
  const role=body.role,revision=body.revision;
  if(body.confirmed!==true || !isMemberRole(role) || typeof revision!=='number' ||
    !Number.isSafeInteger(revision) || revision<0)throw new RequestError('Selecione e confirme um perfil de acesso válido.');
  if(!canManageAccount(id,admin.actor.userId,member.status))
    throw new RequestError('O perfil só pode ser alterado para outra conta ativa de e-mail e senha.',403);
  const latestExpiredClaim=Math.max(1,Math.floor(Date.now()/1000)-60);
  const result=await db().prepare(`UPDATE app_members SET role=?,revision=revision+(role<>?)
    WHERE user_id=? AND email=? AND role=? AND status='active' AND revision=?
      AND password_change_required BETWEEN 0 AND ? AND ${auth.sql}`)
    .bind(role,role,id,member.email,member.role,revision,latestExpiredClaim,...auth.args).run();
  if(!result.meta.changes){
    await recheckOperator(admin);
    throw new RequestError('O cadastro mudou ou a senha está sendo atualizada. Atualize a lista e tente novamente.',409);
  }
  return reply({ok:true,role});
 }
 if(body.action==='set_uniformes_access'){
  if(body.confirmed!==true||typeof body.enabled!=='boolean')throw new RequestError('Confirme a alteração do acesso a Uniformes.');
  if(member.status!=='active')throw new RequestError('A conta precisa estar ativa para alterar o acesso a Uniformes.',409);

  const result=await db().prepare(`UPDATE app_members SET uniformes_enabled=?
    WHERE user_id=? AND email=? AND role=? AND status='active' AND ${auth.sql}`)
    .bind(body.enabled?1:0,id,member.email,member.role,...auth.args).run();
  if(!result.meta.changes){
   await recheckOperator(admin);
   throw new RequestError('O cadastro da conta mudou. Atualize a lista e tente novamente.',409);
  }
  return reply({ok:true,uniformes_enabled:body.enabled});
 }
 if(body.action==='approve'){if(body.confirmed!==true)throw new RequestError('Confirme a identidade da pessoa antes de liberar.');const result=await db().prepare("UPDATE app_members SET status='active',revision=revision+1,approved_at=?,approved_by=?,revoked_at=NULL WHERE user_id=? AND email=? AND role=? AND NOT EXISTS(SELECT 1 FROM app_members WHERE email=? AND status='active' AND user_id<>?) AND "+auth.sql).bind(now,admin.actor.userId,id,member.email,member.role,member.email,id,...auth.args).run();if(!result.meta.changes){await recheckOperator(admin);throw new RequestError('Já existe outra conta liberada. Encerre esse acesso antes de trocar a conta.',409);}return reply({ok:true});}
 if(body.action==='revoke'){const result=await db().prepare("UPDATE app_members SET status='revoked',revision=revision+1,revoked_at=?,uniformes_enabled=0 WHERE user_id=? AND email=? AND "+auth.sql).bind(now,id,member.email,...auth.args).run();if(!result.meta.changes)await recheckOperator(admin);return reply({ok:true});}throw new RequestError('Ação inválida.');
 }catch(e){return reply({error:e instanceof RequestError?e.message:'Não foi possível atualizar o acesso.'},e instanceof RequestError?e.status:503);}}
