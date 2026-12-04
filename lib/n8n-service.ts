import {createHash, timingSafeEqual} from 'node:crypto';
import {RequestError} from './http-security';

export const n8nHeaders = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

/** Machine credentials are separate from visitor sessions and the private request agent. */
export function authorizeN8n(request: Request, token: string | undefined) {
  if (request.headers.has('origin') || request.headers.has('cookie')) {
    throw new RequestError('Rota exclusiva da integração n8n.', 403);
  }
  const supplied = request.headers.get('authorization');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new RequestError('Integração n8n não configurada.', 503);
  if (!supplied || !/^Bearer [a-f0-9]{64}$/.test(supplied) ||
      !timingSafeEqual(createHash('sha256').update(token).digest(), createHash('sha256').update(supplied.slice(7)).digest())) {
    throw new RequestError('Credencial n8n inválida.', 401);
  }
}

export const n8nReply = (body: unknown, status = 200) => Response.json(body, {status, headers: n8nHeaders});
export function n8nError(error: unknown) {
  const known = error instanceof RequestError;
  // Never return an upstream body, URL, credentials, message text or financial record.
  return n8nReply({error: known ? error.message : 'Não foi possível processar a integração.', retryable: false}, known ? error.status : 503);
}

export function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RequestError('Objeto JSON inválido.');
  return value as Record<string, unknown>;
}
export function onlyFields(body: Record<string, unknown>, fields: string[]) {
  if (Object.keys(body).some(key => !fields.includes(key))) throw new RequestError('Campos não permitidos nesta operação.');
}

export async function boundedResponse(response: Response, max = 2 * 1024 * 1024): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new RequestError('Resposta vazia da integração.', 502);
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new RequestError('Resposta da integração acima do limite.', 502); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new RequestError('Resposta inválida da integração.', 502); }
}
