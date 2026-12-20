import {env} from 'cloudflare:workers';
import {requireAdministrator} from '../../lib/app-access';
import {passwordMemberAdminReady} from '../../lib/supabase-auth';
import MemberAccess from '../member-access';
export const dynamic='force-dynamic';
export default async function Page(){
  await requireAdministrator('/equipe');
  const passwordAuth = env.MOBILIZA_SUPABASE_AUTH === '1';
  const passwordAdminReady = passwordAuth && await passwordMemberAdminReady(env);
  return <MemberAccess owner passwordAuth={passwordAuth} passwordAdminReady={passwordAdminReady}/>;
}
