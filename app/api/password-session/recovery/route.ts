import {env, waitUntil} from 'cloudflare:workers';
import {boundedJson, RequestError, requireSameOrigin} from '../../../../lib/http-security';
import {noCache} from '../../../../lib/maintenance';
import {finishPasswordRecovery, limitRecoveryRequest, requestPasswordLink} from '../../../../lib/supabase-auth';

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const body = await boundedJson(request, 4096);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const finish = body?.action === 'finish';
    const keys = finish ? ['action', 'email', 'code', 'password'] : ['action', 'email'];
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        (!finish && body?.action !== 'request') || Object.keys(body!).some(k => !keys.includes(k))) {
      throw new RequestError('Informe seu e-mail de acesso.');
    }
    await limitRecoveryRequest(env, request, finish);
    if (finish) {
      if (typeof body?.code !== 'string' || typeof body?.password !== 'string') throw new RequestError('Confira os dados informados.');
      await finishPasswordRecovery(env, email, body.code, body.password);
    } else {
      // Same status and response time regardless of account, mailbox or send result.
      waitUntil(requestPasswordLink(env, email).catch(() => undefined));
    }
    return Response.json({ok: true}, {headers: noCache});
  } catch (error) {
    return Response.json({error: error instanceof RequestError ? error.message : 'Recuperação temporariamente indisponível.'}, {
      status: error instanceof RequestError ? error.status : 503, headers: noCache,
    });
  }
}
