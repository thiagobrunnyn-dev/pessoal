import {env} from 'cloudflare:workers';
import {getAdministrator} from '../../../../lib/app-access';
import {boundedJson, RequestError, requireSameOrigin} from '../../../../lib/http-security';
import {noCache} from '../../../../lib/maintenance';
import {isMemberRole} from '../../../../lib/member-roles';
import {linkExistingPasswordMember} from '../../../../lib/supabase-auth';

const fields = new Set(['provider_user_id', 'name', 'email', 'role', 'confirmed']);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export async function POST(request: Request) {
  try {
    if (env.MOBILIZA_SUPABASE_AUTH !== '1') throw new RequestError('Vínculo indisponível.', 404);
    requireSameOrigin(request);
    const admin = await getAdministrator();
    if (!admin) throw new RequestError('Apenas o administrador pode vincular usuários.', 403);
    const body = await boundedJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !fields.has(key))) {
      throw new RequestError('Envie somente os dados do vínculo.');
    }
    const providerUserId = typeof body.provider_user_id === 'string' ? body.provider_user_id.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const role = body.role;
    if (!uuid.test(providerUserId) || !name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !isMemberRole(role) || body.confirmed !== true) {
      throw new RequestError('Informe UID, nome, e-mail e função, e confirme o vínculo.');
    }
    const member = await linkExistingPasswordMember(env, {providerUserId, name, email, role}, admin);
    return Response.json({ok: true, ...member}, {status: member.alreadyLinked ? 200 : 201, headers: noCache});
  } catch (error) {
    return Response.json({error: error instanceof RequestError ? error.message : 'Não foi possível confirmar o vínculo. Confira a área Equipe antes de repetir.'}, {
      status: error instanceof RequestError ? error.status : 503, headers: noCache,
    });
  }
}
