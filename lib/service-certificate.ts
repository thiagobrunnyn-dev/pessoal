// Leitura de certificados de serviço (dedetização e caixa d'água) a partir do texto de um PDF.
//
// Funções puras: recebem as linhas de texto já extraídas do documento e devolvem os dados
// encontrados. Não acessam rede, banco nem arquivos, e nunca calculam prazo: o vencimento
// só é preenchido quando está escrito no documento, e continua dependendo da conferência
// de quem registra.

export type CertificateServiceKind = 'pest_control' | 'water_tank';

export type CertificateReading = {
  /** Verdadeiro quando o texto tem pelo menos data do serviço, vencimento ou número do documento. */
  recognized: boolean;
  serviceKind: CertificateServiceKind | null;
  performedOn: string | null;
  /** Vencimento mais próximo entre os que o documento informa. */
  dueOn: string | null;
  dueDates: string[];
  certificateNumber: string;
  providerName: string;
  providerLegalName: string;
  providerTaxId: string;
  technicalResponsible: string;
  technicalRegistration: string;
  clientName: string;
  clientTaxId: string;
  address: string;
  services: string[];
  area: string;
  warnings: string[];
};

export type CertificateFormValues = {
  service_kind: CertificateServiceKind | '';
  performed_on: string;
  due_on: string;
  responsible: string;
  certificate_number: string;
  area: string;
  notes: string;
};

export type CertificateProperty = { id: string; name: string; address: string; archived_at?: string | null };
export type CertificatePropertyMatch = { id: string; score: number };
export type CertificatePropertyResult = {
  best: CertificatePropertyMatch | null;
  /** Verdadeiro só quando um único cadastro ativo corresponde ao endereço. */
  confident: boolean;
  candidates: CertificatePropertyMatch[];
};

function foldChar(ch: string): string {
  if (ch === 'º' || ch === '°') return 'o';
  if (ch === 'ª') return 'a';
  const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const single = base.length === 1 ? base : base.charAt(0) || ' ';
  const lower = single.toLowerCase();
  return lower.length === 1 ? lower : single;
}

/** Minúsculas e sem acentos, mantendo a mesma quantidade de caracteres do texto normalizado. */
export function foldText(value: string): string {
  const text = value.normalize('NFC');
  let out = '';
  for (let i = 0; i < text.length; i++) out += foldChar(text[i]);
  return out;
}

/** Converte dd/mm/aaaa em aaaa-mm-dd; devolve null para data inexistente. */
export function brDateToIso(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const day = Number(m[1]), month = Number(m[2]), year = Number(m[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function isValidCnpj(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  const check = (size: number) => {
    let sum = 0, weight = size - 7;
    for (let i = 0; i < size; i++) { sum += Number(digits[i]) * weight; weight = weight === 2 ? 9 : weight - 1; }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(digits[12]) && check(13) === Number(digits[13]);
}

export function formatCnpj(value: string): string {
  const d = value.replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : value.trim();
}

export type PdfTextItem = { str?: string; transform?: readonly number[]; width?: number; height?: number };

/**
 * Junta os pedaços de texto de uma página de PDF em linhas, de cima para baixo e da esquerda
 * para a direita. Pedaços muito afastados na mesma linha (colunas de tabela ou de assinatura)
 * ficam separados por tabulação.
 */
export function pdfItemsToLines(items: readonly PdfTextItem[]): string[] {
  type Row = { y: number; height: number; parts: { x: number; width: number; text: string }[] };
  const rows: Row[] = [];
  for (const item of items) {
    const text = item.str, transform = item.transform;
    if (!text || !text.trim() || !transform || transform.length < 6) continue;
    const x = transform[4], y = transform[5], height = Math.abs(transform[3]) || item.height || 10;
    let row = rows.find(r => Math.abs(r.y - y) <= Math.max(2, Math.min(r.height, height) * 0.45));
    if (!row) { row = { y, height, parts: [] }; rows.push(row); }
    row.parts.push({ x, width: item.width || 0, text });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(row => {
    row.parts.sort((a, b) => a.x - b.x);
    let line = '', end: number | null = null;
    for (const part of row.parts) {
      const gap = end === null ? 0 : part.x - end;
      if (gap > row.height * 2.5) line = `${line.trimEnd()}\t`;
      else if (gap > 1.5 && !line.endsWith(' ') && !part.text.startsWith(' ')) line += ' ';
      line += line.endsWith('\t') ? part.text.trimStart() : part.text;
      end = part.x + part.width;
    }
    return line.replace(/[ \u00a0]+/g, ' ').replace(/ ?\t ?/g, '\t').trim();
  }).filter(Boolean);
}

const PEST_WORDS = /desinsetiza|desratiza|dedetiza|descupiniza/;
const WATER_WORDS = /caixas? d.?\s?agua|reservatorio|cisterna/;
const TITLE_LINE = /^(certificado|comprovante)\b/;
const SIGNATURE_LINE = /responsavel tecnico|responsavel legal|empresa registrada/;

function signatureColumn(rawLines: readonly string[], folded: readonly string[], label: string) {
  const at = folded.findIndex(line => line.includes(label));
  if (at < 0) return { name: '', detail: '' };
  const head = rawLines[at].split('\t').map(cell => cell.trim());
  const column = head.findIndex(cell => foldText(cell).includes(label));
  // Sem separação de colunas não há como saber onde termina um nome e começa o outro.
  if (head.length === 1 && foldText(head[0]).replace(label, '').trim()) return { name: '', detail: '' };
  const pick = (line: string | undefined) => {
    if (!line) return '';
    const cells = line.split('\t').map(cell => cell.trim());
    if (cells.length !== head.length) return '';
    const cell = cells[column] || '';
    return SIGNATURE_LINE.test(foldText(cell)) ? '' : cell;
  };
  const name = pick(rawLines[at + 1]);
  return { name, detail: name ? pick(rawLines[at + 2]) : '' };
}

/**
 * Lê os dados de um certificado. Aceita o texto inteiro ou as linhas; uma tabulação dentro
 * da linha indica colunas afastadas no documento (usada no bloco de assinaturas).
 */
export function parseServiceCertificate(input: string | readonly string[]): CertificateReading {
  const rawLines = (typeof input === 'string' ? input.split(/\r?\n/) : [...input])
    .map(line => line.normalize('NFC').replace(/[  ]+/g, ' ').replace(/ ?\t+ ?/g, '\t').trim())
    .filter(Boolean);
  const lines = rawLines.map(line => line.replace(/\t/g, ' '));
  const folded = lines.map(foldText);
  const text = folded.join('\n');
  const warnings: string[] = [];

  // O título separa o cabeçalho do prestador dos dados do cliente.
  let title = -1;
  for (let i = 0; i < Math.min(folded.length, 15); i++) if (TITLE_LINE.test(folded[i]) && folded[i].split(' ').length <= 6) title = i;
  const signature = folded.findIndex(line => SIGNATURE_LINE.test(line));
  const bodyStart = title + 1, bodyEnd = signature < 0 ? folded.length : signature;

  const providerName = title > 0 ? lines.slice(0, title).find((_, i) => !TITLE_LINE.test(folded[i])) || '' : '';

  let clientName = '', clientTaxId = '', address = '';
  if (title >= 0 && lines[bodyStart] && !lines[bodyStart].includes(':')) clientName = lines[bodyStart];
  for (let i = bodyStart; i < bodyEnd; i++) {
    if (!clientTaxId) {
      const tax = /\bcnpj\s*:?\s*([\d./-]{14,18})/.exec(folded[i]);
      if (tax && isValidCnpj(tax[1])) clientTaxId = formatCnpj(tax[1]);
    }
    if (!address) {
      const found = /^endereco\s*:\s*/.exec(folded[i]);
      if (found) address = lines[i].slice(found[0].length).trim();
    }
  }

  const performedMatch = /\bdata\s+d[aeo]s?\s+(?:servicos?|execucao|realizacao|aplicacao|atendimento)\s*:?\s*(\d{2}\/\d{2}\/\d{4})/.exec(text);
  const performedOn = performedMatch ? brDateToIso(performedMatch[1]) : null;
  if (!performedOn) warnings.push('Data da realização não encontrada no PDF.');

  const numberMatch = /\b(ordem\s+de\s+servicos?|o\.?\s?s\.?|certificado)\s*(?:numero|n[o.]?)\s*:?\s*(\d[\d./-]{0,19})/.exec(text);
  const certificateNumber = numberMatch
    ? `${numberMatch[1].startsWith('certificado') ? 'Certificado' : 'OS'} ${numberMatch[2].replace(/[./-]+$/, '')}`
    : '';

  const dueDates: string[] = [];
  const dueRe = /\b(?:vencimento|validade|valid[oa]s?\s+ate|garantia\s+ate)\s*:?\s*\(?\s*(\d{2}\/\d{2}\/\d{4})/g;
  const licence = /\b(?:licenc[ae]|alvara|registro sanitario|licenciamento)\b/;
  const serviceText = folded.slice(bodyStart, bodyEnd).map((line, index) => {
    const prior = folded[bodyStart + index - 1] || '';
    return licence.test(line) || licence.test(prior) && /^(?:validade|vencimento|valid[oa]s?\s+ate)\b/.test(line) ? ' ' : line;
  }).join('\n');
  for (let m = dueRe.exec(serviceText); m; m = dueRe.exec(serviceText)) {
    const iso = brDateToIso(m[1]);
    if (iso && !dueDates.includes(iso)) dueDates.push(iso);
  }
  dueDates.sort();
  let dueOn: string | null = dueDates[0] || null;
  if (!dueOn) warnings.push('Vencimento não encontrado no PDF.');
  else if (performedOn && dueOn < performedOn) {
    warnings.push('O vencimento lido é anterior à data do serviço. Confira no documento.');
    dueOn = null;
  } else if (dueDates.length > 1) {
    warnings.push(`O documento traz vencimentos diferentes (${dueDates.map(d => d.split('-').reverse().join('/')).join(', ')}). Foi sugerido o mais próximo.`);
  }

  // Cada serviço garantido aparece em uma linha que termina com o seu vencimento.
  const services: string[] = [];
  for (let i = bodyStart; i < bodyEnd; i++) {
    const at = folded[i].indexOf('vencimento');
    if (at <= 0) continue;
    const label = lines[i].slice(0, at).replace(/[\s\-–—:(]+$/, '').trim();
    if (label && !services.includes(label)) services.push(label);
  }

  const kindSource = services.length ? services.map(foldText).join('\n') : folded.slice(bodyStart, bodyEnd).join('\n');
  const pest = PEST_WORDS.test(kindSource), water = WATER_WORDS.test(kindSource);
  const serviceKind: CertificateServiceKind | null = pest && !water ? 'pest_control' : water && !pest ? 'water_tank' : null;
  if (pest && water) warnings.push('O documento cita dedetização e caixa d’água. Registre um serviço de cada vez.');
  else if (!serviceKind) warnings.push('Tipo de serviço não identificado no PDF.');

  let area = '';
  const areaAt = folded.findIndex(line => /^(?:locais|local|areas?)\s+tratad[oa]s?\b/.test(line));
  if (areaAt >= 0) {
    const parts: string[] = [];
    for (let i = areaAt + 1; i < folded.length && parts.length < 3; i++) {
      // The stamp directly below a completed sentence frequently becomes
      // a line of isolated letters, digits and punctuation in the camera OCR.
      if (SIGNATURE_LINE.test(folded[i]) || /^https?:/.test(folded[i])
          || parts.length && /[.!?]$/.test(parts[parts.length-1]) &&
            (/[,)]{2,}|\b\w\s+\)|^\d+\s+[a-z]+[,)]/i.test(folded[i]) || !/[a-z]{3}/.test(folded[i]))) break;
      parts.push(lines[i]);
    }
    area = parts.join(' ');
  }

  const technical = signatureColumn(rawLines, folded, 'responsavel tecnico');
  const legal = signatureColumn(rawLines, folded, 'responsavel legal');
  const providerTaxId = isValidCnpj(legal.detail) ? formatCnpj(legal.detail) : '';
  if (!address) warnings.push('Endereço do imóvel não encontrado no PDF.');

  return {
    recognized: !!(performedOn || dueDates.length || certificateNumber),
    serviceKind, performedOn, dueOn, dueDates, certificateNumber,
    providerName, providerLegalName: legal.name, providerTaxId,
    technicalResponsible: technical.name, technicalRegistration: technical.detail,
    clientName, clientTaxId, address, services, area, warnings,
  };
}

/** Valores prontos para o formulário de Serviços e laudos, já nos limites de tamanho do registro. */
export function certificateFormValues(reading: CertificateReading): CertificateFormValues {
  const notes: string[] = [];
  if (reading.services.length) notes.push(`Serviços: ${reading.services.join('; ')}.`);
  if (reading.technicalResponsible) notes.push(`Responsável técnico: ${reading.technicalResponsible}${reading.technicalRegistration ? ` (${reading.technicalRegistration})` : ''}.`);
  return {
    service_kind: reading.serviceKind || '',
    performed_on: reading.performedOn || '',
    due_on: reading.dueOn || '',
    responsible: (reading.providerName || reading.providerLegalName).slice(0, 180),
    certificate_number: reading.certificateNumber.slice(0, 100),
    area: reading.area.slice(0, 200),
    notes: notes.join(' ').slice(0, 3000),
  };
}

const ADDRESS_STOP_WORDS = new Set(['rua', 'avenida', 'travessa', 'alameda', 'rodovia', 'estrada', 'bairro', 'dos', 'das', 'cep', 'casa', 'lote', 'quadra', 'numero']);
const ADDRESS_MARKERS: [string, RegExp][] = [
  ['quadra', /\b(?:quadra|qd|q)\s*(\d+[a-z]?)\b/g],
  ['lote', /\b(?:lote|lt|l)\s*(\d+[a-z]?)\b/g],
  ['apartamento', /\b(?:apartamento|apto|apt|ap)\s*(\d+[a-z]?)\b/g],
  ['casa', /\bcasa\s+([a-z]|\d+[a-z]?)\b/g],
  ['bloco', /\b(?:bloco|bl)\s*([a-z]|\d+[a-z]?)\b/g],
  ['numero', /\b(?:numero|no|n)\s*(\d+[a-z]?)\b/g],
  ['numero', /\b(\d+[a-z]?)\b/g],
];

type AddressTokens = { words: Set<string>; markers: Map<string, Set<string>> };

/** Separa um endereço em palavras e em marcadores (quadra, lote, número, apartamento, casa, bloco). */
export function addressTokens(value: string): AddressTokens {
  let text = ` ${foldText(value).replace(/\bcep\s*:?\s*\d{5}\s*-?\s*\d{3}\b/g, ' ').replace(/\b\d{5}-\d{3}\b/g, ' ').replace(/[^a-z0-9]+/g, ' ')} `;
  const markers = new Map<string, Set<string>>();
  for (const [kind, pattern] of ADDRESS_MARKERS) {
    text = text.replace(pattern, (_, found: string) => {
      const values = markers.get(kind) || new Set<string>();
      values.add(found.replace(/^0+(?=.)/, ''));
      markers.set(kind, values);
      return ' ';
    });
  }
  const words = new Set(text.split(' ').filter(word => word.length >= 3 && !ADDRESS_STOP_WORDS.has(word)));
  return { words, markers };
}

function addressScore(target: AddressTokens, street: Set<string>, option: AddressTokens): number {
  let matched = 0;
  for (const [kind, values] of target.markers) {
    const other = option.markers.get(kind);
    if (!other) continue;
    // Quadra, lote, número ou apartamento diferente indica outro imóvel.
    if (![...values].some(v => other.has(v))) return 0;
    matched++;
  }
  if (!target.words.size) return 0;
  if (street.size && ![...street].every(word => option.words.has(word))) return 0;
  const words = [...target.words].filter(word => option.words.has(word)).length / target.words.size;
  return target.markers.size ? 0.6 * words + 0.4 * (matched / target.markers.size) : words;
}

// The search score deliberately discards short words. Do not use it alone to
// choose a property: street type, letters and the municipality can distinguish
// two addresses that otherwise have the very same score.
function streetKey(address: string): string {
  return foldText(address.split(',')[0]).trim()
    .replace(/^(?:av\.?|avenida)\s+/, 'avenida ')
    .replace(/^(?:r\.?|rua)\s+/, 'rua ')
    .replace(/\s+(?:n[º°.]|numero|n)\s*\d+[a-z]?\s*$/, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
function stateKey(address: string): string {
  return foldText(address).match(/(?:\/|-|,|\s)\s*([a-z]{2})\s*(?:$|[, -]*cep\b)/)?.[1] || '';
}

/**
 * Procura o imóvel do cadastro que corresponde ao endereço do certificado.
 * Só indica confiança quando há um único candidato com endereço suficiente; em caso de dúvida
 * (por exemplo, apartamentos do mesmo prédio) devolve os candidatos para a pessoa escolher.
 */
export function matchCertificateProperty(address: string, properties: readonly CertificateProperty[]): CertificatePropertyResult {
  const target = addressTokens(address);
  const street = addressTokens(address.split(',')[0]).words;
  const candidates = properties
    .filter(property => !property.archived_at)
    .map(property => ({ id: property.id, score: Math.round(addressScore(target, street, addressTokens(property.address || '')) * 100) / 100 }))
    .filter(candidate => candidate.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 5);
  const best = candidates[0] || null;
  const candidate = best && properties.find(property => property.id === best.id);
  const matchedAddress = candidate ? addressTokens(candidate.address || '') : null;
  const explicitMarkersMatch = matchedAddress && [...target.markers].every(([kind, values]) =>
    values.size === 1 && matchedAddress.markers.get(kind)?.size === 1 && [...values].every(value => matchedAddress.markers.get(kind)?.has(value)));
  const completeAddress = matchedAddress && (target.markers.size ? explicitMarkersMatch :
    !matchedAddress.markers.size && target.words.size === matchedAddress.words.size && [...target.words].every(word => matchedAddress.words.has(word)));
  const exactStreet = !!candidate?.address && !!streetKey(address) && streetKey(address) === streetKey(candidate.address);
  const sameState = !!candidate?.address && (!stateKey(address) || !stateKey(candidate.address) || stateKey(address) === stateKey(candidate.address));
  const locationMatches = matchedAddress && [...target.words].every(word => matchedAddress.words.has(word));
  const completeUnit = matchedAddress && ['apartamento','bloco','casa','quadra','lote'].every(key =>
    !matchedAddress.markers.has(key) || target.markers.has(key));
  const confident = !!best && best.score >= 0.7 && candidates.length === 1 && !!completeAddress
    && exactStreet && sameState && !!locationMatches && !!completeUnit;
  return { best, confident, candidates };
}
