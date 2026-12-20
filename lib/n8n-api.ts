import {boundedJson, RequestError} from './http-security';
import {authorizeN8n, n8nError, n8nReply, objectBody, onlyFields} from './n8n-service';
import {createN8nWhatsappEvents, type N8nWhatsappIngestBody} from './n8n-whatsapp-events';
import {createN8nMessageAutomation} from './n8n-message-automation';
import {createN8nHealthEvents} from './n8n-health-events';
import {createLegacyQueues, LegacyQueueError, type LegacyRpc} from './n8n-legacy-queues';
import type {DeliveryPayload} from './n8n-delivery';
import {recordIntegrationCycle,recordIntegrationCycleBestEffort} from './integration-health-cycles';
import {timed,timedSync,traceRoute,noteOutcome} from './operation-timing';

export type N8nRoute = 'events' | 'groups' | 'requests' | 'health' | 'omie' | 'laundry';
type Dependencies = {
  db: () => D1Database; ownerId: string; now?: () => Date;
  waitUntil?: (pending: Promise<unknown>) => void;
  config: () => {token?: string; session?: string; legacyOwnerId?: string};
  ingest: (body: N8nWhatsappIngestBody) => Promise<Response>;
  rpc: LegacyRpc; ready: () => Promise<void>;
  deliver: (payload: DeliveryPayload) => Promise<{provider_id: string}>;
};

/** The six legacy URLs are adapters; they never accept a visitor identity or an owner id. */
export function createN8nApi(d: Dependencies) {
  function route(kind: N8nRoute) {
    async function handle(request: Request): Promise<Response> {
      let attemptedAt:Date|undefined;
      const process=async():Promise<Response>=>{
      try {
        const config = d.config();
        timedSync('authenticate',()=>authorizeN8n(request, config.token));
        if (!d.ownerId || d.ownerId.length > 160) throw new RequestError('Proprietário da integração indisponível.', 503);
        if (request.method==='POST') attemptedAt=d.now?.()??new Date();
        if (request.method === 'GET') {
          // Readiness never claims, sends, retries or inserts an event.
          await timed('lookup',()=>d.db().prepare('SELECT id FROM n8n_health_events WHERE 0').first());
          if (['omie', 'laundry'].includes(kind) && !config.legacyOwnerId) throw new RequestError('Vínculo das filas históricas não configurado.', 503);
          if(kind==='laundry')noteOutcome('ready');
          return n8nReply({ready: true, route: kind, contract_version: 1});
        }
        if (request.method !== 'POST') return n8nReply({error: 'Use GET ou POST.'}, 405);
        if (new URL(request.url).search) throw new RequestError('Esta operação não aceita parâmetros na URL.');
        if (kind === 'events') return createN8nWhatsappEvents({session: config.session || '', now: d.now, ingest: d.ingest}).POST(request);
        const body = objectBody(await timed('body',()=>boundedJson(request, kind === 'omie' ? 2 * 1024 * 1024 : 8192)));
        if (kind === 'health') return n8nReply(await createN8nHealthEvents(d)(body));
        if (kind === 'requests' || kind === 'groups') {
          const queue = createN8nMessageAutomation({...d, send: message => d.deliver({event_id: message.event_id, chatId: message.chat_jid, text: message.body})});
          if (body.action === 'dispatch') {
            onlyFields(body, ['action']);
            const result = await queue.dispatch(kind);
            return n8nReply(result, result.failed ? 502 : 200);
          }
          if (kind === 'requests' && body.action === 'receipt') {
            onlyFields(body, ['action', 'event_id', 'provider_id']);
            try { return n8nReply(await queue.receipt(body.event_id, body.provider_id)); }
            catch (error) {
              // Historical invitation/PDF events retain their original identifiers and owner.
              // A D1 conflict is never bypassed by searching a second database.
              if (!(error instanceof RequestError) || error.status !== 404 || !config.legacyOwnerId ||
                  typeof body.event_id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.event_id) ||
                  typeof body.provider_id !== 'string' || !/^[A-Za-z0-9@._:-]{1,200}$/.test(body.provider_id)) throw error;
              const result = objectBody(await d.rpc('mobiliza_request_receipt', {
                p_owner_id: config.legacyOwnerId, p_event_id: body.event_id, p_provider_id: body.provider_id,
              }));
              if (result.found !== true) throw error;
              if (result.status !== 'sent') throw new RequestError('Confirmação histórica divergente.', 409);
              return n8nReply({id: body.event_id, status: 'sent', replayed: result.duplicate === true});
            }
          }
          throw new RequestError('Ação de fila inválida.');
        }
        if (!config.legacyOwnerId) throw new RequestError('Vínculo das filas históricas não configurado.', 503);
        const legacy = createLegacyQueues({ownerId: config.legacyOwnerId, rpc: d.rpc, ready: d.ready, deliver: d.deliver,
          measure:kind==='laundry'?timed:undefined});
        const result = await (kind === 'omie' ? legacy.omie(body) : legacy.laundry(body));
        const outcome = objectBody(result);
        const status = kind === 'laundry' && body.action === 'receipt'
          ? outcome.status === 'sent' ? 200 : outcome.status === 'uncertain' ? 502 : 409
          : kind === 'laundry' && (Number(outcome.uncertain) > 0 || Number(outcome.failed) > 0) || outcome.status === 'uncertain'
            ? 502 : outcome.status === 'error' ? 422 : kind === 'omie' && body.action === 'complete' && outcome.status !== 'done' ? 409 : 200;
        if(kind==='laundry') noteOutcome(status!==200
          ? Number(outcome.uncertain)>0||outcome.status==='uncertain'?'uncertain':'failed'
          : body.action==='receipt'?'receipt_recorded':Number(outcome.sent)>0?'provider_recorded':'empty');
        return timedSync('serialize',()=>n8nReply(result, status));
      } catch (error) {
        return n8nError(error instanceof LegacyQueueError ? new RequestError(error.message, error.status) : error);
      }
      };
      const response=await process();
      if(attemptedAt)await timed('health_wait',()=>recordIntegrationCycleBestEffort(()=>recordIntegrationCycle(d.db(),d.ownerId,kind,attemptedAt!,d.now?.()??new Date(),response.status),d.waitUntil));
      return response;
    }
    const run=kind==='laundry'?(request:Request)=>traceRoute('laundry/automation',request,()=>handle(request)):handle;
    return {GET: run, POST: run};
  }
  return {route};
}
