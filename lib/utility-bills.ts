export const UTILITY_LABELS = {water: 'Água', electricity: 'Energia elétrica'} as const;
export type UtilityType = keyof typeof UTILITY_LABELS;

export type UtilityDraft = {
  utility: UtilityType | '';
  provider: string;
  installation: string;
  competence: string;
  dueOn: string;
  amount: string;
  propertyId: string;
  costCenterId: string;
};
export type UtilityBill = {
  id: string;
  utility: UtilityType;
  provider: string;
  installation: string;
  competence: string;
  due_on: string;
  amount_cents: number;
  property_name: string;
  control_number: number | null;
  cost_center_name: string;
};
export type UtilityList = {
  records: UtilityBill[];
  next_cursor: string | null;
  properties: {id: string; name: string; control_number: number | null}[];
  cost_centers: {id: string; name: string; client_name: string}[];
};

const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const utilityIdentity = (value: string) => fold(value).replace(/[^a-z0-9]/g, '');
export const validCompetence = (value: string) => /^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(value);
export const validInstallation = (value: string) => /^(?=.*\d)[a-z\d ./-]{1,60}$/i.test(value);

export function utilityAmountCents(value: string): number | null {
  const match = /^(?:R\$\s*)?(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})(?:,(\d{2}))?$/i.exec(value.trim());
  if (!match) return null;
  return Number(match[1].replace(/\./g, '')) * 100 + Number(match[2] || '0');
}

function billDate(value: string): string | undefined {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const date = match ? [match[3], match[2].padStart(2, '0'), match[1].padStart(2, '0')].join('-') : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const parsed = new Date(date + 'T00:00:00.000Z');
  if (!Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date) return date;
}

const monthNames = ['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
function billMonth(value: string): string | undefined {
  if (validCompetence(value)) return value;
  const match = /^(\d{1,2}|[a-z]+)\.?\s*(?:\/|-|\sde\s|\s)\s*(\d{4})$/.exec(fold(value));
  if (!match) return;
  const month = /^\d+$/.test(match[1]) ? Number(match[1]) :
    monthNames.findIndex(name => name === match[1] || name.slice(0, 3) === match[1]) + 1;
  const competence = match[2] + '-' + String(month).padStart(2, '0');
  if (validCompetence(competence)) return competence;
}

function billType(value: string): UtilityType | undefined {
  const type = fold(value);
  if (/^(?:agua(?: e esgoto)?|abastecimento de agua)$/.test(type)) return 'water';
  if (/^(?:luz|energia eletrica|fornecimento de energia eletrica)$/.test(type)) return 'electricity';
}

type Suggestions = Partial<Pick<UtilityDraft, 'utility'|'provider'|'installation'|'competence'|'dueOn'|'amount'>>;

export function suggestUtilityBill(pages: readonly {text: string}[]): Suggestions {
  const lines = pages.flatMap(page => page.text.normalize('NFC').split(/\r?\n/).map(line => line.replace(/\s+/g, ' ').trim()).concat(''));
  const read = (label: RegExp) => lines.flatMap((line, index) => {
    const match = label.exec(line);
    const candidate = match?.[1]?.trim() || (match ? lines[index + 1] : '');
    return candidate ? [candidate] : [];
  });
  const one = <T extends string>(values: readonly string[], parse: (value: string) => T | undefined, key: (value: T) => string = value => value): T | undefined => {
    const parsed = values.map(parse);
    if (!parsed.length || parsed.some(value => value === undefined)) return;
    const first = parsed[0]!;
    if (parsed.every(value => key(value!) === key(first))) return first;
  };
  const service = read(/^(?:tipo (?:de (?:servi[cç]o|fornecimento)|da conta)|servi[cç]o(?: contratado)?)\s*(?:[:–-]\s*|$)(.*)$/i);
  const headings = lines.map(fold).filter(line => /^(?:fatura|conta)\s+(?:de|do fornecimento de)\s+(?:agua(?: e esgoto)?|energia eletrica|luz)$/.test(line))
    .map(line => line.replace(/^(?:fatura|conta)\s+(?:de|do fornecimento de)\s+/, ''));
  const provider = one(read(/^(?:concession[aá]ria|emitente|fornecedor)(?: do servi[cç]o)?\s*(?:[:–-]\s*|$)(.*)$/i),
    value => /^[\p{L}\p{N} .,&'()/-]{2,140}$/u.test(value) && /\p{L}/u.test(value) ? value : undefined, utilityIdentity);
  const installation = one(read(/^(?:(?:n[º°o.]\s+)?(?:da\s+)?instala[cç][aã]o|unidade consumidora(?:\s*\(UC\))?|matr[ií]cula)\s*(?:[:–-]\s*|$)(.*)$/i),
    value => validInstallation(value) ? value : undefined, utilityIdentity);
  const competence = one(read(/^(?:compet[eê]ncia|m[eê]s(?:\s*(?:\/|e)\s*ano)? de refer[eê]ncia|refer[eê]ncia(?: da conta)?)\s*(?:[:–-]\s*|$)(.*)$/i), billMonth);
  const dueOn = one(read(/^(?:data de vencimento|vencimento)\s*(?:[:–-]\s*|$)(.*)$/i), billDate);
  const amount = one(read(/^(?:total a pagar|valor a pagar|valor total da (?:conta|fatura))\s*(?:[:–-]\s*|$)(.*)$/i), value => {
    const cents = /,\d{2}$/.test(value) ? utilityAmountCents(value) : null;
    return cents === null ? undefined : (cents / 100).toFixed(2).replace('.', ',');
  });
  return {utility: one([...service, ...headings], billType), provider, installation, competence, dueOn, amount};
}
