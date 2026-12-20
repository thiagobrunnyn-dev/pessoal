import {env} from 'cloudflare:workers';
import {boundedJson, RequestError, requireSameOrigin} from '../../../lib/http-security';
import {noCache} from '../../../lib/maintenance';
import {isMemberRole, isSupabaseMemberId} from '../../../lib/member-roles';
import {getAdministrator} from '../../../lib/app-access';
import {createPasswordMember, resetPasswordMember, sendMemberPasswordLink} from '../../../lib/supabase-auth';

export async function POST(request: Request) {
  try {
    if (env.MOBILIZA_SUPABASE_AUTH !== '1') throw new RequestError('Cadastro indisponível.', 404);
    requireSameOrigin(request);
    const admin = await getAdministrator();
    if (!admin) throw new RequestError('Apenas administradores podem gerenciar usuários.', 403);
    const body = await boundedJson(request);
    if (body?.action === 'reset_password' || body?.action === 'send_password_link') {
      const {user_id: userId, revision, confirmed} = body;
      if (typeof userId !== 'string' || !isSupabaseMemberId(userId) || typeof revision !== 'number' ||
          !Number.isSafeInteger(revision) || revision < 0 || confirmed !== true ||
          Object.keys(body).some(key => !['action', 'user_id', 'revision', 'confirmed'].includes(key))) {
        throw new RequestError('Confirme a redefinição da senha de uma conta válida.');
      }
      if (body.action === 'send_password_link') {
        await sendMemberPasswordLink(env, {userId, revision}, admin);
        return Response.json({ok: true}, {headers: noCache});
      }
      const member = await resetPasswordMember(env, {userId, revision}, admin);
      return Response.json({ok: true, ...member}, {headers: noCache});
    }
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const role = body?.role;
    if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 || !isMemberRole(role)) {
      throw new RequestError('Informe o nome, um e-mail válido e o perfil de acesso.');
    }
    const member = await createPasswordMember(env, {name, email, role}, admin);
    return Response.json({ok: true, ...member}, {status: 201, headers: noCache});
  } catch (error) {
    return Response.json({error: error instanceof RequestError ? error.message : 'Não foi possível gerenciar a conta. Atualize a lista e tente novamente.'}, {
      status: error instanceof RequestError ? error.status : 503, headers: noCache,
    });
  }
}
