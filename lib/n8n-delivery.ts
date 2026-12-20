import {RequestError} from './http-security';
import {boundedResponse, objectBody} from './n8n-service';
import {WHATSAPP_GROUP_JID} from './whatsapp';
import type {IntegrationDeliveryHealth} from './integration-health-model';

type DeliveryConfig = {url?: string; token?: string; session?: string};
export type DeliveryPayload = {event_id: string; chatId: string; text: string;
  file?: {mimetype: 'application/pdf'; filename: string; data: string}};
export function createN8nDelivery(config: () => DeliveryConfig, transport: typeof fetch = fetch, now:()=>Date=()=>new Date()) {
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
  /** A fixed dry-run probe. No event id, destination, text or file can enter this call. */
  const inspect = async ():Promise<IntegrationDeliveryHealth> => {
    const checked_at=now().toISOString();
    const report=(n8n:IntegrationDeliveryHealth['n8n'],whatsapp:IntegrationDeliveryHealth['whatsapp'],session_status:string|null,message:string|null):IntegrationDeliveryHealth=>({checked_at,n8n,whatsapp,session_status,message});
    let c:DeliveryConfig;
    try {
      c=config();
      if (!c.url || !/^https:\/\/n8n\.example\.invalid\/webhook\/mobiliza-api-delivery$/.test(c.url) || !c.token || !/^[a-f0-9]{64}$/.test(c.token) || !c.session || !/^[A-Za-z0-9._:-]{1,80}$/.test(c.session)) return report('not_configured','unknown',null,'A consulta de entrega ainda não está configurada.');
    } catch {return report('not_configured','unknown',null,'A consulta de entrega ainda não está configurada.');}
    let response:Response;
    try {response=await transport(c.url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(12_000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+c.token},body:JSON.stringify({dry_run:true,session:c.session})});}
    catch {return report('unreachable','unknown',null,'Não foi possível alcançar a ponte de entrega.');}
    if(!response.ok){try{await response.body?.cancel();}catch{}return report('unknown','unknown',null,'A ponte não confirmou a consulta de saúde.');}
    let value:Record<string,unknown>;
    try {value=objectBody(await boundedResponse(response,4096));}
    catch {return report('unknown','unknown',null,'A ponte respondeu sem um resultado de saúde válido.');}
    if(typeof value.ready!=='boolean'||value.messages_sent!==0||typeof value.session_status!=='string')return report('unknown','unknown',null,'A ponte respondeu sem um resultado de saúde válido.');
    const known=['WORKING','FAILED','STOPPED','STARTING','SCAN_QR_CODE','UNKNOWN'];
    const status=known.includes(value.session_status)?value.session_status:'UNKNOWN';
    if(value.ready===true&&status==='WORKING')return report('reachable','connected',status,null);
    if(value.ready===false&&['FAILED','STOPPED','STARTING','SCAN_QR_CODE'].includes(status))return report('reachable','disconnected',status,'A sessão WhatsApp não está pronta para entregas.');
    return report('reachable','unknown',status,'A ponte respondeu, mas não confirmou a sessão e a conta esperadas.');
  };
  return {ready, deliver, inspect};
}
