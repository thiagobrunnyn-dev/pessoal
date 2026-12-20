import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';

type JsonObject = Record<string, unknown>;
export type LegacyRpc = (name: string, payload: JsonObject) => Promise<unknown>;
export type LaundryDelivery = {
  event_id: string; chatId: string; kind: 'rol' | 'pickup'; text: string;
  file: {mimetype: 'application/pdf'; filename: string; data: string};
};
export type LegacyQueueDependencies = {
  ownerId: string; rpc: LegacyRpc; ready: () => Promise<void>;
  deliver: (payload: LaundryDelivery) => Promise<{provider_id: string}>;
  measure?: <T>(stage:'readiness'|'receipt'|'claim'|'render_pdf'|'bridge'|'settle',fn:()=>Promise<T>)=>Promise<T>;
};

export class LegacyQueueError extends Error {
  constructor(message: string, public status = 400) {super(message); this.name = 'LegacyQueueError';}
}

const methods: Record<string, readonly string[]> = {
  'geral/empresas': ['ListarEmpresas'], 'geral/clientes': ['ListarClientes'],
  'geral/produtos': ['ListarProdutos'], 'estoque/consulta': ['ListarPosEstoque'],
  'geral/categorias': ['ListarCategorias'], 'geral/departamentos': ['ListarDepartamentos'],
  'geral/parcelas': ['ListarParcelas'], 'produtos/pedidocompra': ['IncluirPedCompra', 'ConsultarPedCompra'],
  'financas/mf': ['ListarMovimentos'],
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const secretKey = /^(?:app_key|app_secret|authorization|password|access_token|refresh_token|api_key)$/i;
function object(value: unknown, message = 'Objeto inválido'): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LegacyQueueError(message);
  return value as JsonObject;
}
function exact(value: JsonObject, keys: string[]) {
  if (Object.keys(value).some(key => !keys.includes(key))) throw new LegacyQueueError('Campo não permitido');
}
function text(value: unknown, max: number, label: string, empty = false) {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) throw new LegacyQueueError(label + ' inválido');
  return value;
}
function boundedJson(value: unknown, maxBytes: number) {
  let encoded: string;
  try {encoded = JSON.stringify(value);} catch {throw new LegacyQueueError('JSON inválido');}
  if (!encoded || new TextEncoder().encode(encoded).length > maxBytes) throw new LegacyQueueError('Conteúdo excede o limite', 413);
  return value;
}
function hasSecret(value: unknown, depth = 0): boolean {
  if (depth > 15) return true;
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, child]) => secretKey.test(key) || hasSecret(child, depth + 1));
}
export function validateOmieJob(value: unknown) {
  const job = object(value, 'Tarefa Omie inválida');
  const id = text(job.id, 160, 'Tarefa'), lease = text(job.lease, 160, 'Reserva');
  const path = text(job.path, 80, 'Serviço'), call = text(job.call, 80, 'Método');
  if (!Object.hasOwn(methods, path) || !methods[path].includes(call) || !Array.isArray(job.param) || job.param.length !== 1) throw new LegacyQueueError('Tarefa Omie fora do contrato', 502);
  const param = object(job.param[0]);
  boundedJson(param, 500_000);
  if (hasSecret(param)) throw new LegacyQueueError('Tarefa contém configuração de credencial', 502);
  if (path === 'financas/mf' && (!['CP', 'CCS'].includes(String(param.cTpLancamento)) || param.cNatureza !== 'P' || param.cExibirDepartamentos !== 'S' || param.nRegPorPagina !== 50 || !Number.isInteger(param.nPagina) || Number(param.nPagina) < 1 || Number(param.nPagina) > 200)) throw new LegacyQueueError('Consulta financeira fora do contrato', 502);
  return {id, lease, path, call, param: [param]};
}

type LaundryItem = {
  id: string; kind: 'rol' | 'pickup'; whatsapp: string; protocol: string; week_start: string;
  snapshot: JsonObject; items: unknown; pickup_secret?: string | null;
};
function laundryItem(value: unknown): LaundryItem {
  const item = object(value, 'Comprovante inválido');
  const id = text(item.id, 36, 'Evento');
  if (!uuid.test(id) || !['rol', 'pickup'].includes(String(item.kind))) throw new LegacyQueueError('Comprovante fora do contrato', 502);
  const whatsapp = text(item.whatsapp, 30, 'Destino').replace(/\D/g, '');
  if (!/^\d{10,15}$/.test(whatsapp)) throw new LegacyQueueError('Destino inválido', 502);
  const snapshot = object(item.snapshot, 'Dados do comprovante ausentes');
  boundedJson(item, 250_000);
  return {id, kind: item.kind as 'rol' | 'pickup', whatsapp, protocol: text(item.protocol, 160, 'Protocolo'), week_start: text(item.week_start, 40, 'Semana'), snapshot, items: item.items, pickup_secret: item.pickup_secret == null ? null : text(item.pickup_secret, 160, 'Código')};
}

const fieldLabels: Record<string, string> = {name: 'Nome', registration: 'Matrícula', company: 'Empresa', job: 'Função', room: 'Quarto', republic: 'República', point_name: 'Ponto de coleta', address: 'Endereço', city: 'Cidade', destination: 'Destino', center: 'Centro de custo'};
function itemLines(value: unknown, prefix = '', depth = 0): string[] {
  if (depth > 8) throw new LegacyQueueError('Lista de peças inválida', 502);
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap((child, index) => itemLines(child, prefix ? prefix + ' / ' + (index + 1) : String(index + 1), depth + 1));
  if (typeof value === 'object') return Object.entries(value).flatMap(([key, child]) => itemLines(child, prefix ? prefix + ' / ' + key : key, depth + 1));
  if (!['string', 'number', 'boolean'].includes(typeof value)) throw new LegacyQueueError('Lista de peças inválida', 502);
  return [prefix + ': ' + String(value)];
}
export async function renderLaundryPdf(item: LaundryItem) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const lines = ['MOBILIZA | LAVANDERIA', item.kind === 'pickup' ? 'Comprovante de retirada' : 'Comprovante de ROL', 'Protocolo: ' + item.protocol, 'Semana: ' + item.week_start, ''];
  for (const [key, label] of Object.entries(fieldLabels)) if (item.snapshot[key] !== undefined && item.snapshot[key] !== null && String(item.snapshot[key]).trim()) lines.push(label + ': ' + String(item.snapshot[key]));
  lines.push('', 'Peças registradas', ...itemLines(item.items));
  if (item.kind === 'pickup' && item.pickup_secret) lines.push('', 'Código de retirada: ' + item.pickup_secret);
  if (lines.length > 1500 || lines.join('\n').length > 60_000) throw new LegacyQueueError('Comprovante excede o limite', 413);
  let page = doc.addPage([595.28, 841.89]), y = 795;
  const supported = (input: string) => [...input.replace(/[\r\n\t]/g, ' ')].map(char => {try {font.encodeText(char); return char;} catch {return '[U+' + char.codePointAt(0)!.toString(16).toUpperCase() + ']';}}).join('');
  for (let i = 0; i < lines.length; i++) {
    const source = supported(lines[i]);
    // Wrap every character, including long identifiers, without dropping any piece.
    let remaining = source || ' ';
    while (remaining.length) {
      let size = Math.min(remaining.length, 120);
      while (size > 1 && font.widthOfTextAtSize(remaining.slice(0, size), 10) > 495) size--;
      if (y < 45) {page = doc.addPage([595.28, 841.89]); y = 795;}
      page.drawText(remaining.slice(0, size), {x: 50, y, size: i === 0 ? 14 : 10, font: i < 2 ? bold : font, color: rgb(0.08, 0.15, 0.2)});
      remaining = remaining.slice(size); y -= i === 0 ? 25 : 15;
    }
  }
  const bytes = await doc.save();
  if (bytes.length > 1_450_000) throw new LegacyQueueError('PDF excede o limite de envio', 413);
  // Buffer is supported by the existing Sites nodejs_compat runtime.
  return Buffer.from(bytes).toString('base64');
}

export function createLegacyQueues(deps: LegacyQueueDependencies) {
  const measure:NonNullable<LegacyQueueDependencies['measure']> = deps.measure ?? ((_stage,fn)=>fn());
  const ownerId = text(deps.ownerId, 200, 'Proprietário da integração');
  const rpc = (name: string, values: JsonObject = {}) => deps.rpc(name, {p_owner_id: ownerId, ...values});
  return {
    async omie(input: unknown): Promise<unknown> {
      const body = object(input); boundedJson(body, 2_000_000);
      if (body.action === 'claim') {
        exact(body, ['action']);
        const result = object(boundedJson(await rpc('mobiliza_omie_claim'), 750_000), 'Resposta da fila inválida');
        if (result.error) throw new LegacyQueueError('Tarefa Omie inválida; revisão necessária antes de executar', 422);
        if (result.job == null) return {job: null};
        try {return {job: validateOmieJob(result.job)};} catch (error) {
          const job = object(result.job);
          if (typeof job.id === 'string' && typeof job.lease === 'string') await rpc('mobiliza_omie_complete', {p_job_id: job.id, p_lease: job.lease, p_http_status: 422, p_retry_after: 0, p_response: null});
          throw error;
        }
      }
      if (body.action !== 'complete') throw new LegacyQueueError('Ação inválida');
      exact(body, ['action', 'job_id', 'lease', 'http_status', 'retry_after', 'response']);
      const jobId = text(body.job_id, 160, 'Tarefa'), lease = text(body.lease, 160, 'Reserva');
      if (!Number.isInteger(body.http_status) || Number(body.http_status) < 0 || Number(body.http_status) > 599 || typeof body.retry_after !== 'number' || !Number.isFinite(body.retry_after) || body.retry_after < 0 || body.retry_after > 86400 || !(body.response === null || typeof body.response === 'object')) throw new LegacyQueueError('Confirmação inválida');
      if (hasSecret(body.response)) throw new LegacyQueueError('Resposta contém configuração de credencial');
      return rpc('mobiliza_omie_complete', {p_job_id: jobId, p_lease: lease, p_http_status: body.http_status, p_retry_after: Math.ceil(body.retry_after), p_response: body.response});
    },
    async laundry(input: unknown): Promise<unknown> {
      const body = object(input); boundedJson(body, 10_000);
      if (body.action === 'receipt') {
        exact(body, ['action', 'event_id', 'provider_id']);
        const eventId = text(body.event_id, 36, 'Evento'), providerId = text(body.provider_id, 300, 'Provedor', true);
        if (!uuid.test(eventId)) throw new LegacyQueueError('Evento inválido');
        return measure('receipt',()=>rpc('mobiliza_laundry_receipt', {p_event_id: eventId, p_provider_id: providerId}));
      }
      if (body.action !== 'dispatch') throw new LegacyQueueError('Ação inválida');
      exact(body, ['action']);
      const deadline = Date.now() + 50_000;
      await measure('readiness',()=>deps.ready()); // Verify before reserving an irreversible send.
      let sent = 0, uncertain = 0, failed = 0;
      for (let n = 0; n < 3; n++) {
        if (Date.now() > deadline - 28_000) break;
        const claimed = object(boundedJson(await measure('claim',()=>rpc('mobiliza_laundry_claim')), 300_000), 'Resposta da fila inválida');
        if (claimed.item == null) break;
        let item: LaundryItem, payload: LaundryDelivery;
        const eventId = text(object(claimed.item).id, 36, 'Evento');
        try {
          item = laundryItem(claimed.item);
          payload = {event_id: item.id, chatId: item.whatsapp + '@c.us', kind: item.kind, text: 'Mobiliza · ' + (item.kind === 'pickup' ? 'Comprovante de retirada ' : 'Comprovante de ROL ') + item.protocol, file: {mimetype: 'application/pdf', filename: ('Mobiliza-' + item.protocol).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 90) + '.pdf', data: await measure('render_pdf',()=>renderLaundryPdf(item))}};
        } catch {
          await measure('settle',()=>rpc('mobiliza_laundry_settle', {p_event_id: eventId, p_status: 'failed', p_provider_id: null, p_error: 'Comprovante inválido antes do envio'})); failed++; continue;
        }
        let providerId: string | null = null;
        try {providerId = text((await measure('bridge',()=>deps.deliver(payload))).provider_id, 300, 'Confirmação do provedor');} catch {
          // Once delivery has started, timeout/error cannot prove that nothing was sent.
          await measure('settle',()=>rpc('mobiliza_laundry_settle', {p_event_id: item.id, p_status: 'uncertain', p_provider_id: null, p_error: 'Resultado do envio não confirmado'})); uncertain++; continue;
        }
        // A failed persistence call must surface. A later authenticated receipt can reconcile it.
        const settled=await measure('settle',()=>rpc('mobiliza_laundry_settle', {p_event_id: item.id, p_status: 'sent', p_provider_id: providerId, p_error: null}));
        // A completed RPC may report a different queue state. Do not retry delivery or
        // count this as sent when the reservation has not been confirmed.
        if(!settled||typeof settled!=='object'||(settled as JsonObject).status!=='sent'){uncertain++;break;}
        sent++;
      }
      return {sent, uncertain, failed};
    },
  };
}
