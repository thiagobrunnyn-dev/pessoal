// Adapter for the authenticated n8n WAHA webhook. Storage stays in the Central's
// existing ingest action: its owner scope, monitoring cutoff, retention and unique
// message index must also apply to webhook deliveries and provider retries.
import {boundedJson, RequestError} from './http-security';
import {cleanText, readMessage, WHATSAPP_GROUP_JID, WHATSAPP_RETENTION_DAYS, type MessageKind} from './whatsapp';

type Json = Record<string, unknown>;
export type N8nWhatsappIngestMessage = {
  chat_jid: string;
  chat_name: string;
  wa_message_id: string;
  timestamp: string;
  from_me: boolean;
  sender_jid: string | null;
  sender_name: string | null;
  kind: MessageKind;
  body: string;
  has_media: boolean;
};
export type N8nWhatsappIngestBody = {action: 'ingest'; messages: N8nWhatsappIngestMessage[]};
export type N8nWhatsappEventOptions = {session: string; now?: () => Date};
export type N8nWhatsappEventsDependencies = N8nWhatsappEventOptions & {
  // The caller authenticates first and supplies an owner-scoped Central handler.
  // This callback may only execute the supplied ingest action, never raw input.
  ingest: (body: N8nWhatsappIngestBody) => Promise<Response>;
};
export type N8nWhatsappEventNormalization = {messages: N8nWhatsappIngestMessage[]; ignored: number};

export const N8N_WHATSAPP_EVENT_MAX_BODY = 300 * 1024;
const SESSION = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const MESSAGE_ID = /^[\w@.:-]{1,200}$/;
const SENDER_JID = /^[\w.-]{1,80}@(?:c\.us|s\.whatsapp\.net|lid)$/;
const MESSAGE_EVENTS = new Set(['message', 'message.any']);
const NON_MESSAGE_TYPES = new Set(['reaction', 'revoked', 'protocol', 'notification', 'e2e_notification', 'gp2']);
const KINDS: Record<string, MessageKind> = {
  chat: 'text', text: 'text', image: 'image', audio: 'audio', ptt: 'audio', video: 'video',
  document: 'document', sticker: 'sticker', location: 'location', vcard: 'contact',
  multi_vcard: 'contact', contact: 'contact', poll: 'poll', poll_creation: 'poll',
};
const HEADERS = {'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff'};
const object = (value: unknown): Json | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : null;
const ignored = (): N8nWhatsappEventNormalization => ({messages: [], ignored: 1});
const invalid = () => new RequestError('Evento WhatsApp inválido.');

function messageKind(payload: Json, data: Json): MessageKind {
  const type = typeof payload.type === 'string' ? payload.type : typeof data.type === 'string' ? data.type : '';
  if (Object.hasOwn(KINDS, type)) return KINDS[type];
  if (payload.hasMedia === true) {
    const mime = object(payload.media)?.mimetype;
    if (typeof mime === 'string') {
      if (mime.startsWith('image/')) return 'image';
      if (mime.startsWith('audio/')) return 'audio';
      if (mime.startsWith('video/')) return 'video';
    }
    return 'document';
  }
  return 'text';
}

/**
 * WAHA message/message.any envelope -> the Central's existing ingest format.
 * Only the fields already retained by the Central are copied. Engine internals,
 * quoted messages, media URLs/data and webhook metadata never reach storage.
 * The input is never modified; the message ID is kept intact for polling/webhook
 * deduplication. Envelope id/timestamp identify delivery, not the message.
 */
export function normalizeN8nWhatsappEvent(value: unknown, options: N8nWhatsappEventOptions): N8nWhatsappEventNormalization {
  if (typeof options.session !== 'string' || !SESSION.test(options.session)) {
    throw new RequestError('Sessão WhatsApp temporariamente indisponível.', 503);
  }
  const envelope = object(value);
  if (!envelope || typeof envelope.event !== 'string') throw invalid();
  if (envelope.session !== options.session) throw new RequestError('Sessão WhatsApp não autorizada.', 403);
  // ACKs, reactions and session updates are not new messages or send receipts.
  if (!MESSAGE_EVENTS.has(envelope.event)) return ignored();
  const payload = object(envelope.payload);
  if (!payload) throw invalid();
  const data = object(payload._data) || {};
  const type = typeof payload.type === 'string' ? payload.type : data.type;
  if (typeof type === 'string' && NON_MESSAGE_TYPES.has(type)) return ignored();

  const groups = [...new Set([payload.chatId, payload.from, payload.to]
    .filter((jid): jid is string => typeof jid === 'string' && WHATSAPP_GROUP_JID.test(jid)))];
  // Direct conversations, statuses and channels stay outside this group Central.
  if (!groups.length) return ignored();
  if (groups.length !== 1) throw invalid();
  const idObject = object(payload.id);
  const id = typeof payload.id === 'string' ? payload.id : idObject?._serialized;
  if (typeof id !== 'string' || !MESSAGE_ID.test(id) || typeof payload.fromMe !== 'boolean') throw invalid();
  // Conflicting direction indicators must never turn an own send into an
  // incoming request. Do not truncate or rewrite identity to make it pass.
  const serializedDirection = /^(true|false)_/.exec(id)?.[1];
  if ((serializedDirection && (serializedDirection === 'true') !== payload.fromMe) ||
      (typeof idObject?.fromMe === 'boolean' && idObject.fromMe !== payload.fromMe)) throw invalid();
  if (payload.body !== undefined && payload.body !== null && typeof payload.body !== 'string') throw invalid();
  const sender = [payload.participant, payload.author, data.author]
    .find((jid): jid is string => typeof jid === 'string' && SENDER_JID.test(jid));
  const info = object(data.Info);
  const senderName = [data.notifyName, data.pushName, info?.PushName, payload.pushName]
    .find(name => typeof name === 'string' && name.length > 0);
  const now = options.now ? options.now() : new Date();
  const message = readMessage({
    chat_jid: groups[0], chat_name: cleanText(payload.chatName, 150), wa_message_id: id,
    // Never substitute the delivery time for a missing/invalid message time:
    // that could bypass the existing monitored_changed_at privacy boundary.
    timestamp: payload.timestamp, from_me: payload.fromMe, sender_jid: sender || null,
    sender_name: senderName || null, kind: messageKind(payload, data),
    body: payload.body ?? '', has_media: payload.hasMedia === true,
  }, now);
  if (!message) throw invalid();
  if (Date.parse(message.sentAt) < now.getTime() - WHATSAPP_RETENTION_DAYS * 86_400_000) return ignored();
  return {ignored: 0, messages: [{
    chat_jid: message.chatJid, chat_name: message.chatName, wa_message_id: message.waMessageId,
    timestamp: message.sentAt, from_me: message.direction === 'out', sender_jid: message.senderJid,
    sender_name: message.senderName, kind: message.kind, body: message.body || '', has_media: message.hasMedia === 1,
  }]};
}

export function createN8nWhatsappEvents(dependencies: N8nWhatsappEventsDependencies) {
  const reply = (body: object, status = 200) => Response.json(body, {status, headers: HEADERS});
  async function POST(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, {status: 405, headers: {...HEADERS, Allow: 'POST'}});
    try {
      const result = normalizeN8nWhatsappEvent(await boundedJson(request, N8N_WHATSAPP_EVENT_MAX_BODY), dependencies);
      if (!result.messages.length) return reply({stored: 0, duplicates: 0, unmonitored: 0, ignored: result.ignored});
      // Await the actual D1 commit before acknowledging the provider. Persistent
      // duplicate detection remains the Central's owner/message unique index.
      return await dependencies.ingest({action: 'ingest', messages: result.messages});
    } catch (error) {
      return error instanceof RequestError
        ? reply({error: error.message}, error.status)
        : reply({error: 'Não foi possível registrar o evento WhatsApp.'}, 503);
    }
  }
  return {POST};
}
