import {RequestError} from './http-security';
import {boundedResponse, objectBody} from './n8n-service';
import {WHATSAPP_GROUP_JID} from './whatsapp';

type DeliveryConfig = {url?: string; token?: string; session?: string};
export type DeliveryPayload = {event_id: string; chatId: string; text: string;
  file?: {mimetype: 'application/pdf'; filename: string; data: string}};
export function createN8nDelivery(config: () => DeliveryConfig, transport: typeof fetch = fetch) {
  const send = async (body: unknown) => {
    const c = config();
    if (!c.url || !/^https:\/\/n8n\.example\.invalid\/webhook\/mobiliza-api-delivery$/.test(c.url) ||
        !c.token || !/^[a-f0-9]{64}$/.test(c.token) || !c.session || !/^[A-Za-z0-9._:-]{1,80}$/.test(c.session)) {
      throw new RequestError('Entrega pelo n8n não configurada.', 503);
    }
    let response: Response;
    try { response = await transport(c.url, {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(12_000),
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + c.token}, body: JSON.stringify({...objectBody(body), session: c.session})}); }
    catch { throw new RequestError('Entrega sem confirmação. Confira o destino antes de reenviar.', 502); }
    if (!response.ok) throw new RequestError('O n8n não confirmou a entrega. Confira o destino antes de reenviar.', 502);
    return objectBody(await boundedResponse(response, 4096));
  };
  const ready = async () => {
    const response = await send({dry_run: true});
    if (response.ready !== true || response.session_status !== 'WORKING' || response.messages_sent !== 0) {
      throw new RequestError('WhatsApp desconectado. A fila foi preservada sem retirar envios.', 503);
    }
  };
  const deliver = async (payload: DeliveryPayload) => {
    if (!payload || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(payload.event_id) ||
        typeof payload.chatId !== 'string' || !(/^[1-9]\d{9,14}@c\.us$/.test(payload.chatId) || WHATSAPP_GROUP_JID.test(payload.chatId)) ||
        typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 4000) {
      throw new RequestError('Dados de entrega inválidos.');
    }
    if (payload.file !== undefined && (!payload.file || typeof payload.file !== 'object' || payload.file.mimetype !== 'application/pdf' ||
        !/^[A-Za-z0-9._-]{1,96}\.pdf$/i.test(payload.file.filename) || typeof payload.file.data !== 'string' ||
        payload.file.data.length > 3_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload.file.data) ||
        !Buffer.from(payload.file.data.slice(0,12), 'base64').subarray(0,5).equals(Buffer.from('%PDF-')))) {
      throw new RequestError('Comprovante PDF inválido.');
    }
    const response = await send(payload);
    if (typeof response.provider_id !== 'string' || !/^[A-Za-z0-9@._:-]{1,200}$/.test(response.provider_id) || response.event_id !== payload.event_id) {
      throw new RequestError('Confirmação de entrega inválida. Confira o destino antes de reenviar.', 502);
    }
    return {provider_id: response.provider_id};
  };
  return {ready, deliver};
}
