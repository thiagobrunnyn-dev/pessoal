import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../../chatgpt-auth';
import {uniformesAccess} from '../../../../lib/uniformes-access';
import {forwardUniformes, uniformesBridgeOptions, uniformesResponseError} from '../../../../lib/uniformes-bridge';
import {operatorFor} from '../../../../lib/app-access';
import {uniformesOfficeRequest} from '../../../../lib/uniformes-catalog';
import {RequestError} from '../../../../lib/http-security';

export const dynamic = 'force-dynamic';

async function handler(request: Request, {params}: {params: Promise<{modulePath: string[]}>}) {
  const {modulePath} = await params;
  const path = modulePath.join('/');
  const user = await getChatGPTUser();
  const access = await uniformesAccess(user, modulePath[0] === 'motorista' ? 'driver'
    : modulePath[0] === 'postagem' ? 'collaborator'
    : path === 'api/collection-admin' ? 'collection-admin' : 'office');
  if (!access) return uniformesResponseError('Acesso restrito à equipe autorizada da Lavanderia.', 403);
  if (request.method === 'POST' && ['api/collection-admin','api/trips'].includes(path)) {
    const operator = await operatorFor(user);
    if (!operator) return uniformesResponseError('Acesso operacional encerrado.', 403);
    try {
      request = await uniformesOfficeRequest(request,path,operator);
    } catch (error) {
      if (error instanceof RequestError) return uniformesResponseError(error.message,error.status);
      throw error;
    }
  }
  return forwardUniformes(request, path, uniformesBridgeOptions(env, access, user?.displayName));
}

export {handler as GET, handler as HEAD, handler as POST};
