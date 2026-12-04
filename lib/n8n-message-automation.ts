// Compatibility consumer for the current panel's queues. It shares queued -> sending
// transitions with the existing outbox_claim flow, so overlapping schedules cannot
// deliver a row twice. No new message or request is created by this consumer.
import {RequestError} from './http-security';
import {createRequestNotices} from './request-notices-api';
import {NOTICE_SENDER_NAME} from './request-notices';
import {requireUuid, WHATSAPP_RETENTION_DAYS, WHATSAPP_SEND_TIMEOUT_MINUTES} from './whatsapp';

export type MessageAutomationQueue = 'requests' | 'groups';
export type MessageAutomationSend = {event_id: string; chat_jid: string; body: string; queue: MessageAutomationQueue};
export type MessageAutomationDependencies = {
  db: () => D1Database;
  ownerId: string;
  now?: () => Date;
  /** Check transport configuration/availability before reserving any messages. */
  ready?: () => Promise<void>;
  send: (message: MessageAutomationSend) => Promise<{provider_id: string}>;
};
type QueueRow = {id: string; body: string; chat_jid: string; created_at: string};
type DeliveryRow = {status: string; wa_message_id: string | null; purged_at: string | null};
const TABLES = {requests: 'request_notices', groups: 'whatsapp_outbox'} as const;
const LIMIT = 3;
const GUARD = {sql: '1', args: []};
const changes = (result: D1Result) => Number(result.meta?.changes || 0);
const providerId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[\w@.:-]{1,200}$/.test(value)) throw new RequestError('Confirmação do provedor inválida.', 400);
  return value;
};

export function createN8nMessageAutomation(d: MessageAutomationDependencies) {
  const clock = () => d.now ? d.now() : new Date();
  const stmt = (sql: string, ...args: unknown[]) => d.db().prepare(sql).bind(...args);
  const first = <T>(sql: string, ...args: unknown[]) => stmt(sql, ...args).first<T>();
  const notices = createRequestNotices({db: d.db, now: d.now});

  async function sweep(queue: MessageAutomationQueue, now: Date) {
    const nowIso = now.toISOString();
    const cutoff = new Date(now.getTime() - WHATSAPP_RETENTION_DAYS * 86_400_000).toISOString();
    if (queue === 'requests') {
      await d.db().batch([...notices.sweepStatements(d.ownerId, GUARD, now), notices.retentionStatement(d.ownerId, nowIso, cutoff)]);
      return;
    }
    const stale = new Date(now.getTime() - WHATSAPP_SEND_TIMEOUT_MINUTES * 60_000).toISOString();
    await d.db().batch([
      stmt("UPDATE whatsapp_outbox SET status='failed',error='Envio não confirmado. A mensagem pode ou não ter chegado; confira antes de reenviar.' WHERE owner_id=? AND status='sending' AND claimed_at<?", d.ownerId, stale),
      stmt("UPDATE whatsapp_outbox SET body='',purged_at=? WHERE id IN (SELECT id FROM whatsapp_outbox WHERE owner_id=? AND purged_at IS NULL AND status IN ('sent','failed','cancelled') AND created_at<? LIMIT 200)", nowIso, d.ownerId, cutoff),
    ]);
  }

  async function claim(queue: MessageAutomationQueue): Promise<QueueRow[]> {
    const now = clock(), nowIso = now.toISOString();
    await sweep(queue, now);
    const rows: QueueRow[] = queue === 'requests'
      ? await notices.claimable(d.ownerId, LIMIT)
      : (await stmt("SELECT o.id,o.body,c.chat_jid,o.created_at FROM whatsapp_outbox o JOIN whatsapp_chats c ON c.id=o.chat_id AND c.owner_id=o.owner_id WHERE o.owner_id=? AND o.status='queued' ORDER BY o.created_at,o.id LIMIT ?", d.ownerId, LIMIT).all<QueueRow>()).results;
    if (!rows.length) return [];
    const results = await d.db().batch(rows.map(row => queue === 'requests'
      ? notices.claimStatement(d.ownerId, row.id, GUARD, nowIso)
      : stmt("UPDATE whatsapp_outbox SET status='sending',claimed_at=? WHERE id=? AND owner_id=? AND status='queued'", nowIso, row.id, d.ownerId)));
    return rows.filter((_, index) => changes(results[index]) === 1);
  }

  /** Only an existing reserved event may be acknowledged; old PostgreSQL IDs are not remapped. */
  async function receipt(eventId: unknown, rawProviderId: unknown, queue: MessageAutomationQueue = 'requests') {
    const id = requireUuid(eventId, 'Envio não encontrado.'), waId = providerId(rawProviderId);
    const table = TABLES[queue];
    const row = await first<DeliveryRow>(`SELECT status,wa_message_id,purged_at FROM ${table} WHERE id=? AND owner_id=?`, id, d.ownerId);
    if (!row) throw new RequestError('Envio não encontrado.', 404);
    if (row.status === 'sent' && row.wa_message_id === waId && !row.purged_at) return {id, status: 'sent' as const, replayed: true};
    if (row.status !== 'sending') throw new RequestError('O envio não está aguardando esta confirmação.', 409);
    const nowIso = clock().toISOString();
    if (queue === 'requests') {
      const item = await first<{target: string; chat_id: string | null; body: string}>("SELECT target,chat_id,body FROM request_notices WHERE id=? AND owner_id=? AND status='sending'", id, d.ownerId);
      if (item) {
        const justSent = "EXISTS(SELECT 1 FROM request_notices WHERE id=? AND owner_id=? AND status='sent' AND sent_at=? AND wa_message_id=?)";
        const sentArgs = [id, d.ownerId, nowIso, waId];
        const results = await d.db().batch([
          stmt("UPDATE request_notices SET status='sent',sent_at=?,wa_message_id=?,error=NULL WHERE id=? AND owner_id=? AND status='sending'", nowIso, waId, id, d.ownerId),
          ...(item.target === 'group' && item.chat_id ? [
            stmt(`INSERT INTO whatsapp_messages (id,owner_id,chat_id,wa_message_id,direction,sender_name,kind,body,has_media,sent_at,received_at,analyzed_at)
              SELECT ?,?,?,?,'out',?,'text',?,0,?,?,? WHERE ${justSent}
              AND EXISTS(SELECT 1 FROM whatsapp_chats WHERE id=? AND owner_id=? AND monitored=1)
              ON CONFLICT(owner_id,wa_message_id) DO NOTHING`, crypto.randomUUID(), d.ownerId, item.chat_id, waId, NOTICE_SENDER_NAME, item.body, nowIso, nowIso, nowIso, ...sentArgs, item.chat_id, d.ownerId),
            stmt(`UPDATE whatsapp_chats SET last_message_at=?,updated_at=? WHERE id=? AND owner_id=? AND monitored=1 AND (last_message_at IS NULL OR last_message_at<?) AND ${justSent}`, nowIso, nowIso, item.chat_id, d.ownerId, nowIso, ...sentArgs),
          ] : []),
        ]);
        if (changes(results[0])) return {id, status: 'sent' as const, replayed: false};
      }
    } else {
      const item = await first<{chat_id: string; body: string; created_by_name: string}>("SELECT chat_id,body,created_by_name FROM whatsapp_outbox WHERE id=? AND owner_id=? AND status='sending'", id, d.ownerId);
      if (item) {
        const results = await d.db().batch([
          stmt("UPDATE whatsapp_outbox SET status='sent',sent_at=?,wa_message_id=?,error=NULL WHERE id=? AND owner_id=? AND status='sending'", nowIso, waId, id, d.ownerId),
          stmt(`INSERT INTO whatsapp_messages (id,owner_id,chat_id,wa_message_id,direction,sender_name,kind,body,has_media,sent_at,received_at,analyzed_at)
            SELECT ?,?,?,?,'out',?,'text',?,0,?,?,? WHERE EXISTS(SELECT 1 FROM whatsapp_outbox WHERE id=? AND owner_id=? AND status='sent' AND sent_at=? AND wa_message_id=?)
            AND EXISTS(SELECT 1 FROM whatsapp_chats WHERE id=? AND owner_id=? AND monitored=1)
            ON CONFLICT(owner_id,wa_message_id) DO NOTHING`, crypto.randomUUID(), d.ownerId, item.chat_id, waId, item.created_by_name, item.body, nowIso, nowIso, nowIso, id, d.ownerId, nowIso, waId, item.chat_id, d.ownerId),
          stmt("UPDATE whatsapp_chats SET last_message_at=?,updated_at=? WHERE id=? AND owner_id=? AND monitored=1 AND (last_message_at IS NULL OR last_message_at<?) AND EXISTS(SELECT 1 FROM whatsapp_outbox WHERE id=? AND owner_id=? AND status='sent' AND sent_at=? AND wa_message_id=?)", nowIso, nowIso, item.chat_id, d.ownerId, nowIso, id, d.ownerId, nowIso, waId),
        ]);
        if (changes(results[0])) return {id, status: 'sent' as const, replayed: false};
      }
    }
    const final = await first<DeliveryRow>(`SELECT status,wa_message_id,purged_at FROM ${table} WHERE id=? AND owner_id=?`, id, d.ownerId);
    if (final?.status === 'sent' && final.wa_message_id === waId && !final.purged_at) return {id, status: 'sent' as const, replayed: true};
    throw new RequestError('O envio não está aguardando esta confirmação.', 409);
  }

  async function dispatch(queue: MessageAutomationQueue) {
    await d.ready?.();
    const messages = await claim(queue);
    const summary = {claimed: messages.length, sent: 0, failed: 0};
    for (const message of messages) {
      try {
        const result = await d.send({event_id: message.id, chat_jid: message.chat_jid, body: message.body, queue});
        await receipt(message.id, result.provider_id, queue);
        summary.sent++;
      } catch {
        // A transport failure may occur after WhatsApp accepted the message. Never
        // return it to queued: an operator must verify delivery before another send.
        const changed = await stmt(`UPDATE ${TABLES[queue]} SET status='failed',error='Envio sem confirmação. A mensagem pode ou não ter chegado; confira antes de reenviar.' WHERE id=? AND owner_id=? AND status='sending'`, message.id, d.ownerId).run();
        if (!changes(changed)) {
          const row = await first<DeliveryRow>(`SELECT status,wa_message_id,purged_at FROM ${TABLES[queue]} WHERE id=? AND owner_id=?`, message.id, d.ownerId);
          if (row?.status === 'sent') {summary.sent++; continue;}
        }
        summary.failed++;
      }
    }
    return summary;
  }

  return {dispatch, receipt};
}
