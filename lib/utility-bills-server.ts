import {canAdminister, getAdministrator, operatorGuard, recheckOperator, type Operator} from './app-access';
import {boundedJson, requireSameOrigin, RequestError} from './http-security';
import {db, noCache, validDate} from './maintenance';
import {requireGlobalCatalog} from './regional-access';
import {UTILITY_LABELS, utilityAmountCents, utilityIdentity, validCompetence, validInstallation, type UtilityBill, type UtilityList} from './utility-bills';

const PAGE_SIZE = 50;
const fields = `b.id,b.utility,b.provider,b.installation,b.competence,b.due_on,b.amount_cents,
  p.name property_name,p.control_number,c.name cost_center_name`;
const sources = `FROM utility_bills b
  JOIN properties p ON p.id=b.property_id AND p.owner_id=b.owner_id
  JOIN cost_centers c ON c.id=b.cost_center_id AND c.owner_id=b.owner_id`;

function assertAdministrator(op: Operator | null): asserts op is Operator {
  if (!op || !canAdminister(op)) throw new RequestError('Acesse com uma conta de administrador.', 403);
  requireGlobalCatalog();
}

export async function listUtilityBills(op: Operator, params: URLSearchParams): Promise<UtilityList> {
  assertAdministrator(op);
  const cursor = params.get('cursor') ?? '';
  if (params.size > 1 || (params.size && !params.has('cursor'))) throw new RequestError('Atualize a consulta.');
  const [competence, dueOn, id, extra] = cursor.split('|');
  if (cursor && (extra !== undefined || !validCompetence(competence) || !validDate(dueOn) ||
      !/^[a-f0-9-]{36}$/.test(id))) throw new RequestError('Atualize a consulta.');
  const scope = cursor ? ' AND (b.competence,b.due_on,b.id)<(?,?,?)' : '';
  const connection = db();
  const [records, properties, centers] = await Promise.all([
    connection.prepare(`SELECT ${fields} ${sources} WHERE b.owner_id=?${scope}
      ORDER BY b.competence DESC,b.due_on DESC,b.id DESC LIMIT ?`)
      .bind(op.ownerId, ...(cursor ? [competence, dueOn, id] : []), PAGE_SIZE + 1).all<UtilityBill>(),
    connection.prepare(`SELECT id,name,control_number FROM properties WHERE owner_id=? AND archived_at IS NULL
      ORDER BY control_number IS NULL,control_number,name,id`).bind(op.ownerId).all<UtilityList['properties'][number]>(),
    connection.prepare(`SELECT c.id,c.name,p.name client_name FROM cost_centers c
      JOIN clients p ON p.id=c.client_id AND p.owner_id=c.owner_id AND p.archived_at IS NULL
      WHERE c.owner_id=? AND c.archived_at IS NULL ORDER BY p.name,c.name,c.id`).bind(op.ownerId).all<UtilityList['cost_centers'][number]>(),
  ]);
  await recheckOperator(op);
  const last = records.results.length > PAGE_SIZE ? records.results[PAGE_SIZE - 1] : null;
  return {
    records: records.results.slice(0, PAGE_SIZE),
    next_cursor: last ? [last.competence, last.due_on, last.id].join('|') : null,
    properties: properties.results,
    cost_centers: centers.results,
  };
}

function readText(body: Record<string, unknown>, key: string, limit: number) {
  const value = body[key];
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) return '';
  const trimmed = value.trim();
  return trimmed.length <= limit ? trimmed : '';
}

function readBill(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RequestError('Conta inválida.');
  const body = value as Record<string, unknown>;
  const utility = readText(body, 'utility', 20), provider = readText(body, 'provider', 140);
  const installation = readText(body, 'installation', 60), competence = readText(body, 'competence', 7);
  const dueOn = readText(body, 'dueOn', 10), amount = utilityAmountCents(readText(body, 'amount', 26));
  const propertyId = readText(body, 'propertyId', 120), costCenterId = readText(body, 'costCenterId', 120);
  const providerKey = utilityIdentity(provider), installationKey = utilityIdentity(installation);
  if (!Object.hasOwn(UTILITY_LABELS, utility) || !providerKey || !/\p{L}/u.test(provider) || !validInstallation(installation) ||
      !validCompetence(competence) || !validDate(dueOn) || amount === null || !propertyId || !costCenterId) {
    throw new RequestError('Confira o tipo, a concessionária, a instalação, a competência, o vencimento, o valor e os vínculos da conta.');
  }
  if (body.reviewed !== true) throw new RequestError('Confirme a revisão da conta antes de registrar.');
  return {utility, provider, providerKey, installation, installationKey, competence, dueOn, amount, propertyId, costCenterId};
}

async function registerUtilityBill(op: Operator, value: unknown) {
  const bill = readBill(value);
  const id = crypto.randomUUID(), guard = operatorGuard(op), connection = db();
  const {meta} = await connection.prepare(`INSERT INTO utility_bills
    (id,owner_id,utility,provider,provider_key,installation,installation_key,competence,due_on,amount_cents,property_id,cost_center_id,created_by,created_at)
    SELECT ?,p.owner_id,?,?,?,?,?,?,?,?,p.id,c.id,?,? FROM properties p
    JOIN cost_centers c ON c.id=? AND c.owner_id=p.owner_id AND c.archived_at IS NULL
    JOIN clients cli ON cli.id=c.client_id AND cli.owner_id=c.owner_id AND cli.archived_at IS NULL
    WHERE p.id=? AND p.owner_id=? AND p.archived_at IS NULL AND ${guard.sql}
    ON CONFLICT (owner_id,utility,provider_key,installation_key,competence) DO NOTHING`)
    .bind(id, bill.utility, bill.provider, bill.providerKey, bill.installation, bill.installationKey, bill.competence, bill.dueOn,
      bill.amount, op.actor.userId, new Date().toISOString(), bill.costCenterId, bill.propertyId, op.ownerId, ...guard.args).run();
  if (meta.changes) return {id, status: 201};

  await recheckOperator(op);
  const existing = await connection.prepare(`SELECT b.id,b.due_on,b.amount_cents,b.property_id,b.cost_center_id
    FROM properties p JOIN cost_centers c ON c.id=? AND c.owner_id=p.owner_id AND c.archived_at IS NULL
    JOIN clients cli ON cli.id=c.client_id AND cli.owner_id=c.owner_id AND cli.archived_at IS NULL
    LEFT JOIN utility_bills b ON b.owner_id=p.owner_id AND b.utility=? AND b.provider_key=? AND b.installation_key=? AND b.competence=?
    WHERE p.id=? AND p.owner_id=? AND p.archived_at IS NULL`)
    .bind(bill.costCenterId, bill.utility, bill.providerKey, bill.installationKey, bill.competence, bill.propertyId, op.ownerId)
    .first<{id: string | null; due_on: string; amount_cents: number; property_id: string; cost_center_id: string}>();
  await recheckOperator(op);
  if (!existing) throw new RequestError('Selecione um imóvel e um centro de custo ativos do Mobiliza.');
  if (!existing.id) throw new RequestError('O acesso ou os vínculos mudaram. Atualize a página antes de repetir.', 409);
  if (existing.due_on !== bill.dueOn || existing.amount_cents !== bill.amount ||
      existing.property_id !== bill.propertyId || existing.cost_center_id !== bill.costCenterId) {
    throw new RequestError('Já existe uma conta desta concessionária para a instalação e competência. Confira o registro na lista.', 409);
  }
  return {id: existing.id, status: 200};
}

function reply(data: unknown, status = 200) {
  return Response.json(data, {status, headers: noCache});
}

export async function utilityBillsGet(request: Request) {
  try {
    const operator = await getAdministrator();
    assertAdministrator(operator);
    return reply(await listUtilityBills(operator, new URL(request.url).searchParams));
  } catch (error) {
    return error instanceof RequestError ? reply({error: error.message}, error.status) :
      reply({error: 'Não foi possível consultar as contas.'}, 503);
  }
}

export async function utilityBillsPost(request: Request) {
  try {
    requireSameOrigin(request);
    const operator = await getAdministrator();
    assertAdministrator(operator);
    const {id, status} = await registerUtilityBill(operator, await boundedJson(request, 4096));
    return reply({id, already_registered: status === 200}, status);
  } catch (error) {
    return error instanceof RequestError ? reply({error: error.message}, error.status) :
      reply({error: 'Não foi possível confirmar o registro. Atualize a lista antes de tentar novamente.'}, 503);
  }
}
