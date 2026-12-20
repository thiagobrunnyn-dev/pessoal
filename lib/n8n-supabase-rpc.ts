import {RequestError} from './http-security';
import {boundedResponse} from './n8n-service';

const FUNCTIONS = ['mobiliza_omie_claim', 'mobiliza_omie_complete', 'mobiliza_laundry_claim',
  'mobiliza_laundry_settle', 'mobiliza_laundry_receipt', 'mobiliza_request_receipt', 'mobiliza_integration_health'];

/** Fixed RPCs only. No table proxy, caller-supplied URL, SQL, schema or service key. */
export function createN8nSupabaseRpc(config: () => {origin?: string; key?: string}, transport: typeof fetch = fetch) {
  return async (name: string, parameters: Record<string, unknown>): Promise<unknown> => {
    if (!FUNCTIONS.includes(name)) throw new RequestError('Operação de fila indisponível.', 400);
    const c = config(), origin = c.origin?.replace(/\/$/, '');
    if (!origin || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(origin) ||
        !c.key || !/^sb_secret_[A-Za-z0-9_-]{10,128}$/.test(c.key)) {
      throw new RequestError('Conexão das filas não configurada.', 503);
    }
    let response: Response;
    try { response = await transport(origin + '/rest/v1/rpc/' + name, {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8_000),
      headers: {apikey: c.key, 'Content-Type': 'application/json', 'Content-Profile': 'public'}, body: JSON.stringify(parameters)}); }
    catch { throw new RequestError('Fila sem confirmação. O envio não deve ser repetido automaticamente.', 503); }
    if (!response.ok) {
      // Invalid caller input is rejected before RPC. Database failures must never expose raw data.
      throw new RequestError('Não foi possível confirmar a operação da fila.', response.status === 409 ? 409 : 503);
    }
    return boundedResponse(response);
  };
}
