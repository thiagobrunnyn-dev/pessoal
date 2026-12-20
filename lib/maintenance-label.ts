// Suggestions from a maintenance sticker, never evidence that a checklist was completed.
type Field = 'performedOn' | 'nextOn' | 'services' | 'technician' | 'equipmentCode';
export type MaintenanceLabel = Partial<Record<Field, string>> & {conflicts: string[]};

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const task = /(?:limpeza|higienizacao|manutencao|manut\.?|revisao|preventiva|visita|servico)(?: preventiva| corretiva)?/.source;
const done = /(?:realizad[oa]|executad[oa]|efetuad[oa]|concluid[oa])/.source;
const fields = {
  nextOn: String.raw`(?:data d[ae] )?(?:prox(?:ima|imo|\.)?(?: ${task})?|retorno)(?: previst[oa])?(?: em| para)?`,
  performedOn: String.raw`(?:(?:data d[aeo] )?(?:ult(?:im[oa]|\.)? ${task}|(?:realizacao|execucao)(?: do servico)?)|data (?:d[aeo] )?${task}|${task} ${done}(?! por)|${task} em|${done} em|(?:ultima|ultimo|${done})(?=\s*[:=-]))(?: em)?`,
  activityDate: /(?:limpeza|manutencao|higienizacao)(?=\s*[:=-]\s*[\doil])/.source,
  technician: /(?:tecnico(?: responsavel)?|responsavel(?: tecnico| pelo servico)?|resp\.?|prestador(?:a)?(?: de servicos?)?|empresa (?:executora|prestadora)|executad[oa] por|realizad[oa] por)/.source,
  equipmentCode: /(?:patrimonio|patr\.?|tag|(?:id|codigo|cod\.?) (?:do )?(?:aparelho|equipamento|ativo)|id)/.source,
  services: /(?:servicos?|procedimentos?|atividades?)(?: (?:executad[oa]s?|realizad[oa]s?|efetuad[oa]s?|prestad[oa]s?))?/.source,
  date: 'data',
  // Bound values even when OCR puts adjacent columns on a single line.
  stop: /(?:hora(?:rio)?|assinatura|endereco|cliente|marca|modelo|serie|local|fone|telefone|contato|cnpj|validade|emissao|instalacao|garantia|obs\.?|observacoes|checklist)/.source,
};
type Tag = keyof typeof fields;
const tags = Object.keys(fields) as Tag[];
const labelPattern = new RegExp(String.raw`\b(?:${tags.map(k => '(' + fields[k] + ')').join('|')})(?=$|[\s:;|=#.,-])`, 'g');
const clean = (s: string) => s.replace(/^[\s:;.|=#•-]+|[\s;|,•-]+$/g, '');
const empty = /^(?:nao informad[oa]|nao consta|n\/a|sem registro|nenhum|[-_. ]+)$/;

const months = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
function readDate(value: string): string | undefined {
  // Do not repair names, serials, or strings lacking a recognizable numeric date.
  const date = fold(value).replace(/^em /, '').replace(/\s*([./-])\s*/g, '$1')
    .replace(/\s+(?:as )?\d{1,2}[:h]\d{2}h?$/, '').replace(/\.$/, '');
  if ((date.match(/\d/g) || []).length < 3) return;
  const br = /^([\doil]{1,2})[./-]([\doil]{1,2})[./-]([\doil]{4}|\d{2})$/.exec(date);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const long = /^(\d{1,2})(?: (?:de )?|\/)(jan(?:eiro)?|fev(?:ereiro)?|mar(?:co)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?: (?:de )?|\/)(\d{4})$/.exec(date);
  if (!br && !iso && !long) return;
  const number = (token: string) => Number(token.replace(/o/g, '0').replace(/[il]/g, '1'));
  const year = br ? number(br[3]) + (br[3].length === 2 ? 2000 : 0) : Number(iso ? iso[1] : long![3]);
  const month = br ? number(br[2]) : iso ? Number(iso[2]) : months.indexOf(long![2].slice(0,3)) + 1;
  const day = br ? number(br[1]) : Number(iso ? iso[3] : long![1]);
  if (year < 1900 || year > 2099 || (br?.[3].length === 2 && year > 2049)) return;
  const parsed = new Date(Date.UTC(year, month-1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month-1 || parsed.getUTCDate() !== day) return;
  return parsed.toISOString().slice(0,10);
}

const boxes = /(\[\s*[xX✓✔]?\s*\]|\(\s*[xX✓✔]?\s*\)|[✓✔☒☑□☐])/g;
const unchecked = /^(?:\[\s*\]|\(\s*\)|[□☐])$/;
const notExecuted = /\b(?:nao|pendentes?|agendad[oa]s?|previst[oa]s?|proxim[oa]s?|a fazer|a executar|a realizar|faltantes?|orcamento|cancelad[oa]s?|recomendad[oa]s?)\b/;
const serviceAction = /^(?:limpeza|higienizacao|lavagem|manutencao|preventiva|corretiva|revisao|recarga|carga|troca|substituicao|reparo|desinfeccao|instalacao|verificacao|desobstrucao|lubrificacao|inspecao)\b/;

function labels(line: string) {
  return [...fold(line).matchAll(labelPattern)].map(match => ({
    key: tags.find((_, i) => match[i+1] !== undefined)!,
    label: match[0],
    index: match.index!,
    end: match.index! + match[0].length,
  }));
}

export function parseMaintenanceLabel(text: string): MaintenanceLabel {
  const lines = text.slice(0, 35000).normalize('NFKC').replace(/[–—−]/g, '-')
    .split(/\r\n?|\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const template = fold(lines.join(' '));
  // Our printed label abbreviates the last cleaning as "DATA". A bare
  // date on an unrelated label could instead be an issue/installation date.
  const cleaningLabel = /\bcontrole de limpeza\b/.test(template) && /\bprox(?:ima|\.)? limpeza\b/.test(template);
  const result: MaintenanceLabel = {conflicts: []};
  const conflict = (key: Field) => {
    delete result[key];
    if (!result.conflicts.includes(key)) result.conflicts.push(key);
  };
  function add(key: Field, value: string) {
    if (!value || empty.test(fold(value)) || result.conflicts.includes(key)) return;
    const previous = result[key];
    if (previous && fold(previous) !== fold(value)) conflict(key);
    else result[key] = value;
  }
  const checked = new Map<string, string>();
  function services(value: string, explicit: boolean) {
    const parts = value.split(boxes);
    if (parts.length === 1) {
      if (explicit && /\p{L}/u.test(value) && !notExecuted.test(fold(value)) &&
          !/[:?]|\d[./-]\d/.test(value)) add('services', value);
      return;
    }
    for (let i = 1; i < parts.length; i += 2) {
      const item = clean(parts[i+1]);
      const key = fold(item);
      if (unchecked.test(parts[i]) || !/\p{L}/u.test(item) || notExecuted.test(key)) continue;
      if (explicit || serviceAction.test(key)) checked.set(key, item);
    }
  }
  let planned = false;
  for (const [i, line] of lines.entries()) {
    if (line.length > 550) continue;
    const headers = labels(line);
    const heading = fold(line.split(boxes, 1)[0]);
    if (notExecuted.test(heading) && !/\d/.test(heading)) planned = true;
    else if (headers.some(h => h.key === 'services' || h.key === 'performedOn')) planned = false;
    if (!headers.length) {
      if (!planned) services(line, false);
      continue;
    }
    for (const [j, header] of headers.entries()) {
      if (header.key === 'stop' || (header.key === 'date' && !cleaningLabel)) continue;
      const key = header.key === 'date' || header.key === 'activityDate' ? 'performedOn' : header.key;
      const prefix = fold(line.slice(0,header.index));
      if (/(?:ordem de|assinatura do|nome do cliente|nao|data de emissao|proximo|previsto|agendado)\s*$/.test(prefix) ||
          (header.key === 'activityDate' && prefix.trim())) continue;
      const next = headers[j+1];
      const raw = line.slice(header.end, next?.index);
      let value = clean(raw);
      if (!value && !next && headers.length === 1 && lines[i+1] && !labels(lines[i+1]).length && lines[i+1].length <= 180) value = clean(lines[i+1]);
      if (!value || empty.test(fold(value))) continue;
      if (key === 'performedOn' || key === 'nextOn') {
        const parsed = readDate(value);
        if (parsed) add(key, parsed);
        else if (/\d\s*[./-]\s*[\doOiIlL]/.test(value)) conflict(key);
        else if (!planned && /^servico (?:executado|realizado|efetuado)$/.test(header.label)) services(value, true);
      } else if (key === 'equipmentCode') {
        if (header.label === 'id' && !/^[\da-f]{8}$/i.test(value)) continue;
        if (/^[\p{L}\d][\p{L}\d/._-]{0,49}$/u.test(value) && (/\d/.test(value) || header.label === 'id')) add(key, value);
      } else if (key === 'technician') {
        if (value.length <= 120 && /\p{L}{2}/u.test(value) && !/[:@?]|\d{5}/.test(value) &&
            !/^(?:pelo|pela|da|do|de|por|em|no|na)\b/.test(fold(value))) add(key, value);
      } else if (!planned && (header.label.includes(' ') || /^\s*[:=-]/.test(raw))) {
        services(value, true);
      }
    }
  }
  if (checked.size) {
    const value = [...checked.values()].join('; ');
    if (value.length > 4000) conflict('services');
    else add('services', value);
  }
  if (result.performedOn && result.nextOn && result.nextOn <= result.performedOn) {
    conflict('performedOn');
    conflict('nextOn');
  }
  return result;
}
