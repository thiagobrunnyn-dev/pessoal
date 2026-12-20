'use client';
import MetricChart from './components/metric-chart';
import {useEffect,useState} from 'react';
import {ArrowLeft,UserRound,RefreshCw} from 'lucide-react';
import {isMemberRole,isSupabaseMemberId,MEMBER_ROLES} from '../lib/member-roles';
import CreatePasswordMember from './equipe/create-password-member';
import LinkPasswordMember from './equipe/link-password-member';
import ManagePasswordMember from './equipe/manage-password-member';
type Data=Record<string,any>;
type MemberAction='request'|'approve'|'revoke'|'set_uniformes_access';
type DriverAccessEntry={user_id:string;enabled:boolean};
const driverAccessUrl='/api/laundry/driver-access';
export default function MemberAccess({owner=false,passwordAuth=false,passwordAdminReady=false}:{owner?:boolean;passwordAuth?:boolean;passwordAdminReady?:boolean}){
 const [data,setData]=useState<Data|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [driverMembers,setDriverMembers]=useState<Record<string,boolean>|null>(null);
 const [driverError,setDriverError]=useState('');
 async function load(){setError('');try{const r=await fetch('/api/members'+(owner?'':'?self=1'),{cache:'no-store'}),d=await r.json() as Data;if(!r.ok)throw new Error(d.error);setData(d);}catch(e){setError((e as Error).message);}}
 async function loadDriverMembers(){
  setDriverError('');setDriverMembers(null);
  try{
   const r=await fetch(driverAccessUrl,{cache:'no-store'}),d=await r.json() as {members?:DriverAccessEntry[];error?:string};
   if(!r.ok||!Array.isArray(d.members))throw new Error(d.error||'Não foi possível carregar os vínculos de motorista.');
   setDriverMembers(Object.fromEntries(d.members.map(member=>[member.user_id,member.enabled])));
  }catch(e){setDriverError((e as Error).message);}
 }
 function refresh(){
  void load();
  if(owner)void loadDriverMembers();
 }
 useEffect(()=>{refresh();},[owner]);
 async function act(action:MemberAction,userId?:string,name?:string,enabled?:boolean){
  if(action==='approve'){
   const member=data?.members?.find((item:Data)=>item.user_id===userId);
   const scope=member?.role==='admin'?'acesso administrativo ao painel e à gestão de usuários':'acesso conforme o perfil';
   if(!confirm(`Confirme a identidade de ${name}. Esta conta terá ${scope}. Liberar?`))return;
  }
  if(action==='revoke'&&!confirm('Encerrar o acesso operacional desta conta? Os registros e fotos serão preservados.'))return;
  if(action==='set_uniformes_access'){
   const question=enabled?`Liberar o Controle de Uniformes para ${name}?`:`Remover o acesso de ${name} ao Controle de Uniformes?`;
   if(!confirm(question))return;
  }
  setBusy(true);setError('');
  try{
   const payload={action,user_id:userId,confirmed:action==='approve'||action==='set_uniformes_access',enabled};
   const r=await fetch('/api/members',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),d=await r.json() as Data;
   if(!r.ok)throw new Error(d.error);
   await load();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 function uniformesAction(member:Data){
  const enabled=member.uniformes_enabled===1;
  const label=enabled?'Remover acesso a Uniformes':'Liberar acesso a Uniformes';
  return <button type="button" className="button secondary" disabled={busy}
   aria-label={`${label} para ${member.display_name}`}
   onClick={()=>void act('set_uniformes_access',member.user_id,member.display_name,!enabled)}>{label}</button>;
 }
 async function setDriverAccess(member:Data,enabled:boolean){
  if(!confirm(enabled
   ? `Vincular ${member.display_name} como motorista? Esta conta poderá registrar horários das viagens que receber.`
   : `Revogar o vínculo de motorista de ${member.display_name}?`))return;
  setBusy(true);setDriverError('');
  try{
   const r=await fetch(driverAccessUrl,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({user_id:member.user_id,enabled,confirmed:true})});
   const d=await r.json() as DriverAccessEntry&{error?:string};
   if(!r.ok||d.user_id!==member.user_id||d.enabled!==enabled){
    throw new Error(d.error||'Não foi possível confirmar o vínculo de motorista.');
   }
   setDriverMembers(current=>({...current,[d.user_id]:d.enabled}));
  }catch(e){setDriverError((e as Error).message);}finally{setBusy(false);}
 }
 function driverAction(member:Data){
  if(!driverMembers)return null;
  const enabled=Object.hasOwn(driverMembers,member.user_id)&&driverMembers[member.user_id]===true;
  if(!enabled&&member.status!=='active')return null;
  const label=enabled?'Revogar vínculo de motorista':'Vincular como motorista';
  return <button type="button" className="button secondary" disabled={busy}
   aria-label={`${label} para ${member.display_name}`}
   onClick={()=>void setDriverAccess(member,!enabled)}>{label}</button>;
 }
 const passwordMembers:Data[]=owner&&passwordAuth&&data?data.members.filter((m:Data)=>isSupabaseMemberId(m.user_id)):[];
 return <><header className="topbar"><a href="/" className="brand"><img src="/mobiliza-logo-0cff20bedde7.jpeg" alt="Mobiliza"/><span>MOBILIZA GESTÃO<br/><strong>{owner?'Equipe':'Acesso da gestão'}</strong></span></a></header><main className="tech-shell"><a href="/" className="nav-back"><ArrowLeft size={19}/>Voltar ao painel</a><section className="panel"><div className="section-heading"><div><div className="eyebrow">EQUIPE MBL</div><h1>{owner?'Gestão operacional':'Vincular minha conta'}</h1></div><button className="button secondary" disabled={busy} onClick={refresh}><RefreshCw size={16}/>Atualizar</button></div>{!data?<p>Carregando…</p>:owner?<>
 {driverError?<p className="error" role="alert">{driverError}</p>:!driverMembers?<p className="muted" role="status">Carregando vínculos de motorista…</p>:null}
 <p className={passwordAdminReady?'visit-success':'muted'} role="status">{passwordAdminReady
  ? 'Supabase Auth conectado para criação de usuários e redefinição de senhas.'
  : passwordAuth
   ? 'A conexão administrativa com o Supabase Auth está indisponível. Atualize a página para verificar novamente.'
   : 'A gestão de senhas pelo Supabase Auth está desativada.'}</p>
 {passwordAuth?<>
  <p className="muted">Administradores gerenciam as contas da equipe. O acesso ao Controle de Uniformes é definido por conta.</p>
  {passwordAdminReady&&<>
   <CreatePasswordMember onCreated={()=>void load()}/>
   <LinkPasswordMember onLinked={()=>void load()}/>
  </>}
  <section className="clean-inset" aria-labelledby="password-members-title">
   <h2 id="password-members-title">Contas de e-mail e senha</h2>
   {!error&&passwordMembers.length>0&&<div className="op-chart-grid">
    <MetricChart title="Situação do acesso" caption="Contas da equipe com e-mail e senha" totalLabel="Contas" variant="ring" parts={[
     {label:'Acesso liberado',value:passwordMembers.filter(m=>m.status==='active').length,tone:'teal'},
     {label:'Verificação pendente',value:passwordMembers.filter(m=>m.status==='provisioning').length,tone:'orange'},
     {label:'Acesso encerrado',value:passwordMembers.filter(m=>m.status!=='active'&&m.status!=='provisioning').length,tone:'slate'},
    ]}/>
   </div>}
   {passwordMembers.map((m:Data)=><article className="history-item" key={m.user_id}>
    <h3>{m.display_name}</h3>
    <p>{m.email} · {isMemberRole(m.role)?MEMBER_ROLES[m.role]:''}</p>
    <p className="muted">{m.status==='active'?'Acesso liberado':m.status==='provisioning'?'Cadastro pendente de verificação':'Acesso encerrado'}</p>
    {m.status==='active'&&m.user_id!==data.actor_id&&isMemberRole(m.role)&&Number.isSafeInteger(m.revision)&&
     <ManagePasswordMember userId={m.user_id} email={m.email} role={m.role} revision={m.revision}
      canChangeRole={m.can_change_role===true} canResetPassword={passwordAdminReady&&m.can_manage_password===true}
      canSendLink={passwordAdminReady&&m.can_send_password_link===true}
      disabled={busy} onUpdated={load}/>}
    <div className="form-actions">{driverAction(m)}
     {m.status==='active'&&<>{uniformesAction(m)}<button type="button" className="button secondary" disabled={busy} onClick={()=>void act('revoke',m.user_id)}>Encerrar acesso</button></>}
     {m.status==='revoked'&&<button type="button" className="button secondary" disabled={busy} onClick={()=>void act('approve',m.user_id,m.display_name)}>Liberar acesso</button>}
    </div>
   </article>)}
   {!passwordMembers.length&&<p className="muted">As contas cadastradas aqui aparecem nesta lista.</p>}
  </section>
 </>:<p className="muted">Proprietário de exemplo é o sócio-administrador. Os integrantes abaixo gerenciam as áreas operacionais conforme o escopo indicado. Publicação, membros e códigos permanecem com Proprietário de exemplo. Gestores podem ativar e desativar o QR de consulta da Limpeza. O acesso ao Controle de Uniformes é definido por conta.</p>}
 {data.invitations.map((inv:Data)=>{const members=data.members.filter((m:Data)=>!isSupabaseMemberId(m.user_id)&&m.email===inv.email);return <section className="clean-inset" key={inv.email}><div className="form-equipment"><UserRound size={25}/><div><strong>{inv.name} · {inv.title}</strong><p>{inv.email}</p><small>{inv.email==='manutencao@example.invalid'?'Pará · todas as obras. Registros sem região confirmada ficam restritos.':'Acesso geral · todos os estados e obras.'}</small></div></div>{!members.length?<><h3>Aguardando o primeiro acesso</h3><p>A pessoa abre o painel com a própria conta e toca em “Solicitar vínculo”. Depois, confirme a conta apresentada abaixo e libere.</p></>:members.map((m:Data)=><article className="history-item" key={m.user_id}><p className="muted">{m.status==='active'?'Acesso operacional liberado':m.status==='pending'?'Aguardando confirmação da identidade':'Acesso encerrado'}</p><details><summary>Referência da conta para conferir com {inv.name}</summary><p style={{overflowWrap:'anywhere'}}>{m.user_id}</p></details><div className="form-actions">{driverAction(m)}{m.status!=='active'?<button className="button" disabled={busy} onClick={()=>act('approve',m.user_id,inv.name)}>Confirmar {inv.name} e liberar</button>:<>{uniformesAction(m)}<button className="button secondary" disabled={busy} onClick={()=>act('revoke',m.user_id)}>Encerrar acesso</button></>}</div></article>)}</section>;})}</>:<><p className="muted">Conta conectada: <strong>{data.email}</strong></p>{data.status==='active'?<><p className="visit-success">Acesso operacional liberado.</p><a className="button" href="/">Abrir MOBILIZA GESTÃO</a></>:data.status==='pending'?<p className="clean-inset">Solicitação registrada. Peça a Proprietário de exemplo para confirmar sua conta na área Equipe.</p>:data.status==='revoked'?<p className="clean-inset">Este acesso foi encerrado. Consulte Proprietário de exemplo.</p>:data.eligible?<><p className="clean-inset">Seu cadastro como {data.title} foi preparado. Confirme esta conta para que Proprietário de exemplo possa liberar a gestão operacional. Nenhum dado dos controles será exibido antes da aprovação.</p><button className="button" disabled={busy} onClick={()=>act('request')}>Solicitar vínculo desta conta</button></>:<p className="clean-inset">Esta conta não tem acesso operacional liberado. Consulte o sócio-administrador.</p>}<details className="clean-inset"><summary>Minha referência de conta</summary><p style={{overflowWrap:'anywhere'}}>{data.reference}</p></details><a className="text-button" href="/signout-with-chatgpt?return_to=/acesso" target="_top">Sair e trocar conta</a></>}{error&&<p className="error" role="alert">{error}</p>}</section></main></>;
}
