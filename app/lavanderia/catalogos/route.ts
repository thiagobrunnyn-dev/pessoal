import {getChatGPTUser} from '../../chatgpt-auth';
import {canAdminister,operatorFor} from '../../../lib/app-access';
import {uniformesAccess} from '../../../lib/uniformes-access';
import {uniformesPointCatalog,uniformesVehicles} from '../../../lib/uniformes-catalog';
import {uniformesResponseError} from '../../../lib/uniformes-bridge';
import {noCache} from '../../../lib/maintenance';

export const dynamic='force-dynamic';

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  const operator = await operatorFor(user);
  const search = new URL(request.url).search;
  if (!operator) return uniformesResponseError('Entre no Mobíliza para consultar os cadastros.',403);
  if (search==='?tipo=veiculos' && await uniformesAccess(user)) {
    return Response.json({vehicles:await uniformesVehicles(operator)},{headers:noCache});
  }
  if (search==='?tipo=pontos' && canAdminister(operator)) {
    return Response.json(await uniformesPointCatalog(operator),{headers:noCache});
  }
  return uniformesResponseError('Acesso restrito aos cadastros autorizados.',403);
}
