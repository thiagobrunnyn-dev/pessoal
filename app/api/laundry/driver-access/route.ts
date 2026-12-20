import {env} from 'cloudflare:workers';
import {getAdministrator, memberTitle, recheckOperator} from '../../../../lib/app-access';
import {boundedJson, RequestError, requireSameOrigin} from '../../../../lib/http-security';
import {first, noCache} from '../../../../lib/maintenance';
import {SITE_OWNER_ID} from '../../../../lib/owner-access';
import {uniformesMemberSubject, type UniformesAccess} from '../../../../lib/uniformes-access';
import {forwardUniformes, uniformesBridgeOptions} from '../../../../lib/uniformes-bridge';

export const dynamic = 'force-dynamic';

const managementAccess: UniformesAccess = {role: 'owner', actor: 'mobiliza-uniformes-bridge'};
const unavailable = 'Não foi possível atualizar os vínculos de motorista. Tente novamente.';
const reply = (body: unknown, status = 200) => Response.json(body, {status, headers: noCache});

async function administrator() {
  const actor = await getAdministrator();
  if (!actor) throw new RequestError('Acesso exclusivo da administração.', 403);
  return actor;
}

function managementRequest(request: Request, payload?: {subject: string; name: string; enabled: boolean}) {
  const url = new URL(request.url);
  return forwardUniformes(new Request(url.origin + url.pathname, payload ? {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Origin: url.origin},
    body: JSON.stringify(payload),
  } : undefined), 'api/driver-members', {
    ...uniformesBridgeOptions(env, managementAccess), driverManagement: true,
  });
}

function portalMemberId(subject: unknown) {
  if (typeof subject !== 'string') return null;
  const prefix = subject.startsWith('mobiliza:sites:') ? 'mobiliza:sites:' : 'mobiliza:';
  if (!subject.startsWith(prefix)) return null;
  const id = subject.slice(prefix.length);
  return uniformesMemberSubject(id) === subject && id !== SITE_OWNER_ID ? id : null;
}

function failure(error: unknown) {
  return error instanceof RequestError ? reply({error: error.message}, error.status) : reply({error: unavailable}, 503);
}

export async function GET(request: Request) {
  try {
    await recheckOperator(await administrator());
    const result = await managementRequest(request);
    if (!result.ok) return result;
    const data = await result.json() as {members?: unknown} | null;
    if (!Array.isArray(data?.members)) throw new RequestError(unavailable, 503);

    const members = data.members.flatMap((member: {subject?: unknown; enabled?: unknown} | null) => {
      const id = portalMemberId(member?.subject);
      return id && typeof member?.enabled === 'boolean' ? [{user_id: id, enabled: member.enabled}] : [];
    });
    return reply({members});
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await administrator();
    const body = await boundedJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 3 ||
        typeof body.user_id !== 'string' || typeof body.enabled !== 'boolean' || body.confirmed !== true) {
      throw new RequestError('Confirme o vínculo da conta selecionada.');
    }

    const subject = uniformesMemberSubject(body.user_id);
    if (!subject || body.user_id === SITE_OWNER_ID) throw new RequestError('Conta inválida.');
    await recheckOperator(actor);
    const member = await first('SELECT user_id,display_name,email,role,status FROM app_members WHERE user_id=?', body.user_id);
    if (!member || !memberTitle({userId: member.user_id, email: member.email, role: member.role})) {
      throw new RequestError('Conta do portal não localizada.', 404);
    }
    if (body.enabled && member.status !== 'active') throw new RequestError('A conta precisa estar ativa para o vínculo.', 409);

    const name = member.display_name.trim();
    if (!name || name.length > 120 || /[\u0000-\u001f]/.test(name)) throw new RequestError('Revise o nome cadastrado da conta.');
    const result = await managementRequest(request, {subject, name, enabled: body.enabled});
    if (!result.ok) return result;
    const saved = await result.json() as {subject?: unknown; enabled?: unknown} | null;
    if (saved?.subject !== subject || saved.enabled !== body.enabled) throw new RequestError(unavailable, 503);
    return reply({user_id: member.user_id, enabled: body.enabled});
  } catch (error) {
    return failure(error);
  }
}
