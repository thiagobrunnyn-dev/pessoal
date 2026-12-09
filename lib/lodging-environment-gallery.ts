import type {Operator} from './app-access';
import {boundedForm, RequestError, requireSameOrigin} from './http-security';
import type {MobilizationDependencies} from './mobilization-api';
import {assertStaticPhoto, sha256} from './mobilizations';
import {sanitizePhoto} from './photo-privacy';
import {FRONT_PHOTO_FORM_LIMIT, FRONT_PHOTO_LIMIT, PRIVATE_FRONT_PHOTO_HEADERS} from './property-front-photo';

type Dependencies = Pick<MobilizationDependencies,
  'getOperator' | 'operatorGuard' | 'recheckOperator' | 'first' | 'all' | 'db' | 'bucket' | 'isRegionalRequest' | 'noCache'>;
type Property = {id: string; scope_version: number; archived_at: string | null};
type PhotoRow = {id: string; environment: string; environment_key: string; created_at: string};
type PrivatePhoto = PhotoRow & {object_key: string; content_type: string; size: number};
export type LodgingGalleryPhoto = PhotoRow & {path: string};
export type LodgingGalleryPage = {
  property_id: string;
  scope_version: number;
  can_upload: boolean;
  photos: LodgingGalleryPhoto[];
  next: string | null;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const fields = new Set(['property_id', 'expected_scope', 'request_id', 'environment', 'photo']);
const pageSize = 36;
const propertyMissing = () => new RequestError('Imóvel não encontrado.', 404);
const photoMissing = () => new RequestError('Foto não encontrada.', 404);
const scopeChanged = () => new RequestError('O imóvel ou o escopo de acesso mudou. Recarregue a ficha.', 409);
const photoSql = `FROM lodging_environment_photos a JOIN properties p ON p.id=a.property_id AND p.owner_id=a.owner_id
  LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id
  WHERE a.owner_id=? AND a.state_code IS p.state_code AND a.worksite_id IS p.worksite_id AND a.scope_version=COALESCE(s.version,0)`;

function photoDto({id, environment, environment_key, created_at}: PhotoRow): LodgingGalleryPhoto {
  return {id, environment, environment_key, created_at, path: '/api/lodging/gallery/' + id};
}

function cursor(value: string | null) {
  if (!value) return null;
  const [date, id, extra] = value.split('/');
  if (extra !== undefined || !timestamp.test(date) || !Number.isFinite(Date.parse(date)) || !uuid.test(id ?? '')) {
    throw new RequestError('Atualize a galeria para continuar consultando as fotos.');
  }
  return {date, id};
}

function formInput(form: FormData) {
  for (const key of form.keys()) {
    if (!fields.has(key) || form.getAll(key).length !== 1) throw new RequestError('Confira os dados da foto.');
  }
  const propertyId = form.get('property_id'), scope = form.get('expected_scope'), requestId = form.get('request_id');
  if (typeof propertyId !== 'string' || !uuid.test(propertyId)) throw propertyMissing();
  if (typeof requestId !== 'string' || !uuid.test(requestId) || typeof scope !== 'string' ||
      !/^\d+$/.test(scope) || !Number.isSafeInteger(Number(scope))) throw scopeChanged();
  const raw = form.get('environment'), file = form.get('photo');
  if (typeof raw !== 'string' || /[\p{Cc}\p{Cf}]/u.test(raw)) throw new RequestError('Informe o ambiente da foto.');
  const environment = raw.normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (!environment || environment.length > 100) throw new RequestError('Informe o ambiente, com até 100 caracteres.');
  const environmentKey = environment.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
  if (!environmentKey.trim()) throw new RequestError('Informe o ambiente da foto.');
  if (!(file instanceof File) || !file.size || file.size > FRONT_PHOTO_LIMIT || !photoTypes.has(file.type)) {
    throw new RequestError('Escolha uma foto JPG, PNG ou WebP de até 4 MB.');
  }
  return {propertyId, expected: Number(scope), requestId, environment, environmentKey, file};
}

export function createLodgingGalleryApi(d: Dependencies) {
  const reply = (data: unknown, status = 200) => Response.json(data, {status, headers: d.noCache});
  const property = (id: string, op: Operator) => d.first<Property>(
    `SELECT p.id,p.archived_at,COALESCE(s.version,0) scope_version
      FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id WHERE p.id=? AND p.owner_id=?`,
    id, op.ownerId);

  async function operator() {
    const op = await d.getOperator();
    if (!op || op.integrationId) throw new RequestError('Acesso restrito à gestão autorizada.', 401);
    return op;
  }

  async function guardScope(op: Operator) {
    await d.recheckOperator(op);
    const guard = d.operatorGuard(op);
    if (!await d.first('SELECT 1 allowed WHERE ' + guard.sql, ...guard.args)) throw scopeChanged();
  }

  function errorReply(cause: unknown, fallback: string) {
    return cause instanceof RequestError ? reply({error: cause.message}, cause.status) : reply({error: fallback}, 503);
  }

  async function GET(request: Request) {
    try {
      const op = await operator(), query = new URL(request.url).searchParams;
      const id = query.get('property_id') ?? '';
      if (!uuid.test(id)) throw propertyMissing();
      const current = await property(id, op);
      if (!current) throw propertyMissing();
      const before = cursor(query.get('before'));
      const rows = await d.all<PhotoRow>(`SELECT a.id,a.environment,a.environment_key,a.created_at ${photoSql}
        AND a.property_id=? AND a.scope_version=? ${before ? 'AND (a.created_at,a.id)<(?,?)' : ''}
        ORDER BY a.created_at DESC,a.id DESC LIMIT ?`,
        op.ownerId, id, current.scope_version, ...(before ? [before.date, before.id] : []), pageSize + 1);
      await guardScope(op);
      const latest = await property(id, op);
      if (!latest || latest.scope_version !== current.scope_version) throw scopeChanged();
      const photos = rows.slice(0, pageSize).map(photoDto), last = photos.at(-1);
      return reply({
        property_id: id,
        scope_version: current.scope_version,
        can_upload: latest.archived_at === null,
        photos,
        next: last && rows.length > pageSize ? last.created_at + '/' + last.id : null,
      } satisfies LodgingGalleryPage);
    } catch (cause) {
      return errorReply(cause, 'Não foi possível consultar as fotos do alojamento.');
    }
  }

  async function POST(request: Request) {
    try {
      const op = await operator();
      requireSameOrigin(request);
      const {propertyId, expected, requestId, environment, environmentKey, file} = formInput(await boundedForm(request, FRONT_PHOTO_FORM_LIMIT));
      const current = await property(propertyId, op);
      if (!current) throw propertyMissing();
      if (current.scope_version !== expected) throw scopeChanged();
      let bytes: Uint8Array;
      try {
        bytes = sanitizePhoto(await file.arrayBuffer(), file.type);
        assertStaticPhoto(bytes, file.type);
      } catch {
        throw new RequestError('Escolha uma foto estática JPG, PNG ou WebP válida.');
      }
      if (!bytes.length || bytes.length > FRONT_PHOTO_LIMIT) throw new RequestError('A foto preparada ultrapassou o limite.');
      const hash = await sha256(bytes);
      const fingerprint = await sha256(JSON.stringify([op.actor.userId, propertyId, expected, environment, file.type, hash]));

      async function replay() {
        await guardScope(op);
        const earlier = await d.first<PhotoRow & {request_fingerprint: string}>(
          `SELECT a.id,a.environment,a.environment_key,a.created_at,a.request_fingerprint ${photoSql}
            AND a.property_id=? AND a.request_id=?`, op.ownerId, propertyId, requestId);
        if (earlier && earlier.request_fingerprint !== fingerprint) throw new RequestError('Este formulário já foi usado. Abra um novo envio.', 409);
        return earlier ? reply({property_id: propertyId, photo: photoDto(earlier), alreadySaved: true}) : null;
      }

      const earlier = await replay();
      if (earlier) return earlier;
      if (current.archived_at) throw new RequestError('Imóvel arquivado. Restaure a ficha para adicionar fotos.', 409);

      const id = crypto.randomUUID(), created_at = new Date().toISOString();
      const objectKey = `lodging-gallery/${op.ownerId}/${propertyId}/${id}`;
      let keepObject = false;
      try {
        await d.bucket().put(objectKey, bytes, {httpMetadata: {contentType: file.type, cacheControl: 'private, no-store'}});
        await d.recheckOperator(op);
        const guard = d.operatorGuard(op);
        const insert = d.db().prepare(`INSERT INTO lodging_environment_photos
          (id,owner_id,property_id,scope_version,state_code,worksite_id,environment,environment_key,object_key,content_type,size,
            sha256,created_at,uploaded_by,request_id,request_fingerprint)
          SELECT ?,p.owner_id,p.id,COALESCE(s.version,0),p.state_code,p.worksite_id,?,?,?,?,?,?,?,?,?,?
          FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id
          WHERE p.id=? AND p.owner_id=? AND COALESCE(s.version,0)=? AND p.archived_at IS NULL
            ${d.isRegionalRequest() ? "AND p.state_code='PA'" : ''} AND ${guard.sql}
          ON CONFLICT(owner_id,request_id) DO NOTHING RETURNING id`).bind(
          id, environment, environmentKey, objectKey, file.type, bytes.length, hash, created_at, op.actor.userId, requestId, fingerprint,
          propertyId, op.ownerId, expected, ...guard.args);

        // A lost database response can hide a commit. Retain this object until reconciliation.
        keepObject = true;
        const inserted = await insert.first();
        if (!inserted) {
          keepObject = false;
          const raced = await replay();
          if (raced) return raced;
          throw scopeChanged();
        }
        await guardScope(op);
        const latest = await property(propertyId, op);
        if (!latest || latest.scope_version !== expected) throw scopeChanged();
        return reply({property_id: propertyId, photo: photoDto({id, environment, environment_key: environmentKey, created_at})}, 201);
      } finally {
        if (!keepObject) {
          try { await d.bucket().delete(objectKey); }
          catch { console.error('Limpeza de foto temporária da hospedagem pendente.'); }
        }
      }
    } catch (cause) {
      return errorReply(cause, 'Não foi possível confirmar o salvamento. Mantenha a foto selecionada e tente novamente.');
    }
  }

  async function PHOTO(_: Request, {params}: {params: Promise<{id: string}>}) {
    try {
      const op = await operator(), {id} = await params;
      if (!uuid.test(id)) throw photoMissing();
      const read = () => d.first<PrivatePhoto>(`SELECT a.object_key,a.content_type,a.size ${photoSql} AND a.id=?`, op.ownerId, id);
      const photo = await read();
      if (!photo || !photoTypes.has(photo.content_type) || photo.size < 1 || photo.size > FRONT_PHOTO_LIMIT) throw photoMissing();
      const object = await d.bucket().get(photo.object_key);
      if (!object || object.size !== photo.size) throw photoMissing();
      const input = await object.arrayBuffer();
      if (input.byteLength !== photo.size) throw photoMissing();
      const bytes = sanitizePhoto(input, photo.content_type);
      await guardScope(op);
      if ((await read())?.object_key !== photo.object_key) throw photoMissing();
      return new Response(new Uint8Array(bytes).buffer, {headers: {...PRIVATE_FRONT_PHOTO_HEADERS, 'Content-Type': photo.content_type}});
    } catch (cause) {
      return new Response(cause instanceof RequestError ? cause.message : 'Foto temporariamente indisponível.', {
        status: cause instanceof RequestError ? cause.status : 503,
        headers: {...PRIVATE_FRONT_PHOTO_HEADERS, 'Content-Type': 'text/plain; charset=utf-8'},
      });
    }
  }

  return {GET, POST, PHOTO};
}
