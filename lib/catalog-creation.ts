import {createHash} from 'node:crypto';
import {operatorGuard,recheckOperator,type Operator} from './app-access';
import {RequestError} from './http-security';
import {bucket,db,first} from './maintenance';

type Creation = {
  operator:Operator;
  form:FormData;
  kind:'equipment'|'cleaning_location';
  property:{id:string;revision:number};
  values:Record<string,unknown>;
  photo?:{bytes:Uint8Array;type:string}|null;
};
type Guard = {sql:string;args:unknown[]};

const conflict = () => new RequestError('Este envio já foi usado com outros dados ou o cadastro mudou. Confira a lista antes de abrir um novo cadastro.',409);

// The existing event journal has a unique request_id. Only a successful, authorized
// insert writes its event, in the same batch as the record and any schedule.
export async function createCatalogEntry(
  {operator:op, form, kind, property, values, photo}:Creation,
  statements:(id:string, guard:Guard, photoKey:string|null)=>D1PreparedStatement[],
) {
  const keys = form.getAll('request_id');
  // Old clients did not send an id. Never merge independent, identical entries by name.
  const key = keys.length ? keys[0] : crypto.randomUUID();
  if (keys.length > 1 || typeof key !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)) {
    throw new RequestError('Identificação de envio inválida. Reabra o cadastro.');
  }
  const requestId = 'catalog:' + key.toLowerCase();
  const eventKind = kind + '_create';
  const table = kind === 'equipment' ? 'equipment' : 'cleaning_locations';
  const fingerprint = createHash('sha256').update(JSON.stringify({
    kind, property:property.id, values,
    photo:photo ? [photo.type, createHash('sha256').update(photo.bytes).digest('hex')] : null,
  })).digest('hex');
  const auth = operatorGuard(op);
  const permitted = {
    sql:auth.sql + ' AND EXISTS(SELECT 1 FROM properties WHERE id=? AND owner_id=? AND revision=? AND archived_at IS NULL)',
    args:[...auth.args,property.id,op.ownerId,property.revision],
  };

  async function replay() {
    // Read only the retry marker for this actor. Access to the actual resource is
    // checked again through the regional facade before returning any ID.
    const saved = await db().prepare(`SELECT kind,entity_id,request_fingerprint FROM operation_events
      WHERE request_id=? AND owner_id=? AND actor_user_id=?`)
      .bind(requestId,op.ownerId,op.actor.userId).first<{kind:string;entity_id:string;request_fingerprint:string}>();
    if (!saved) return null;
    if (saved.kind !== eventKind || saved.request_fingerprint !== fingerprint) throw conflict();
    const current = await first(`SELECT id FROM ${table} WHERE id=? AND owner_id=? AND property_id=?
      AND archived_at IS NULL AND ${permitted.sql}`,saved.entity_id,op.ownerId,property.id,...permitted.args);
    if (!current) throw conflict();
    return {id:saved.entity_id,alreadySaved:true};
  }

  const prior = await replay();
  if (prior) return prior;
  const id = crypto.randomUUID();
  const guard = {
    sql:permitted.sql + ' AND NOT EXISTS(SELECT 1 FROM operation_events WHERE request_id=?)',
    args:[...permitted.args,requestId],
  };
  const photoKey = photo ? `identification/${op.ownerId}/${id}/${crypto.randomUUID()}` : null;
  const writes = statements(id,guard,photoKey);
  writes.push(db().prepare(`INSERT INTO operation_events
    (id,owner_id,kind,entity_id,before_snapshot,after_snapshot,reason,actor_user_id,actor_name,request_id,request_fingerprint,created_at)
    SELECT ?,?,?,?,'null',?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ${table} WHERE id=? AND owner_id=?)`)
    .bind(crypto.randomUUID(),op.ownerId,eventKind,id,JSON.stringify({property_id:property.id}),'Cadastro',
      op.actor.userId,op.actor.fullName||op.actor.displayName,requestId,fingerprint,new Date().toISOString(),id,op.ownerId));

  if (photo && photoKey) await bucket().put(photoKey,photo.bytes,{httpMetadata:{contentType:photo.type,cacheControl:'private, no-store'}});
  const result = await db().batch(writes);
  if (result[0].meta.changes) return {id};
  // Only a definitive zero changes permits cleanup. A lost commit response
  // must not delete the uploaded photo that may already back the saved record.
  if (photoKey) await bucket().delete(photoKey);
  await recheckOperator(op);
  const concurrent = await replay();
  if (concurrent) return concurrent;
  throw conflict();
}
