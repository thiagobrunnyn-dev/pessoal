import {all, first} from './maintenance';
import {memberTitle, type Operator} from './app-access';
import {boundedJson, RequestError, requireSameOrigin} from './http-security';
import {uniformesMemberSubject} from './uniformes-access';

export async function uniformesVehicles(operator: Operator) {
  return await all(`SELECT id,plate,brand,model FROM vehicles
    WHERE owner_id=? AND archived_at IS NULL ORDER BY plate`, operator.ownerId);
}

export async function uniformesPointCatalog(operator: Operator) {
  const [properties, members] = await Promise.all([
    all(`SELECT p.id,p.name,p.address,p.control_number,c.id costCenterId,c.name costCenter
      FROM properties p JOIN cost_centers c ON c.id=p.worksite_id AND c.owner_id=p.owner_id
      WHERE p.owner_id=? AND p.archived_at IS NULL AND c.archived_at IS NULL AND trim(p.address)<>''
      ORDER BY p.name`, operator.ownerId),
    all(`SELECT user_id,email,display_name,role FROM app_members WHERE status='active'
      ORDER BY display_name`),
  ]);
  return {properties, members: members.flatMap(row => {
    const subject = uniformesMemberSubject(row.user_id);
    const permitted = memberTitle({userId:row.user_id, email:row.email, role:row.role});
    return subject && permitted ? [{subject,name:row.display_name}] : [];
  })};
}

export async function uniformesOfficeRequest(request: Request, path: string, operator: Operator) {
  if (request.method !== 'POST' || !['api/collection-admin','api/trips'].includes(path)) return request;
  requireSameOrigin(request);
  const input = await boundedJson(request, 20_000);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestError('Solicitação inválida.');
  if (path === 'api/trips' && input.vehicleId != null && input.vehicleId !== '') {
    const vehicle = typeof input.vehicleId === 'string' && await first(
      'SELECT id FROM vehicles WHERE owner_id=? AND id=? AND archived_at IS NULL',operator.ownerId,input.vehicleId,
    );
    if (!vehicle) throw new RequestError('Selecione um veículo ativo do Mobíliza.');
  }
  if (path === 'api/collection-admin' && input.type === 'point') {
    const property = typeof input.propertyId === 'string' && await first(`SELECT p.address,c.id costCenterId
      FROM properties p JOIN cost_centers c ON c.id=p.worksite_id AND c.owner_id=p.owner_id
      WHERE p.owner_id=? AND p.id=? AND p.archived_at IS NULL AND c.archived_at IS NULL AND trim(p.address)<>''`,
    operator.ownerId,input.propertyId);
    if (!property || input.costCenterId !== property.costCenterId) {
      throw new RequestError('Selecione o imóvel cadastrado e o centro de custo vinculado a ele.');
    }
    input.address = property.address;
  }
  if (path === 'api/collection-admin' && input.type === 'membership' && input.enabled === true) {
    const {members} = await uniformesPointCatalog(operator);
    if (!members.some(member => member.subject === input.subject)) throw new RequestError('Selecione uma conta ativa do Mobíliza.');
  }
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  return new Request(request.url,{method:'POST',headers,body:JSON.stringify(input)});
}
