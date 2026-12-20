import assets from './company-logo-assets';

// Only verified brand assets belong in this manifest. Unknown names never use fuzzy matching.
const aliases: Record<string, string> = {
  'mobiliza': 'mobiliza', 'mobiliza facilities': 'mobiliza',
  'milplan': 'milplan', 'milplan engenharia': 'milplan',
  'conorte': 'conorte', 'drilgeo': 'drilgeo', 'drillgeo': 'drilgeo',
  'geosol': 'geosol', 'geosol sondagens': 'geosol', 'geosol geologia e sondagens': 'geosol',
  'kaefer rip': 'kaefer-rip', 'kaefer rip servicos': 'kaefer-rip',
  'kaefer rip servicos industriais': 'kaefer-rip',
  'komatsu': 'komatsu', 'priner': 'priner',
  'sotreq': 'sotreq',
  'mip engenharia': 'mip', 'mip engenharia ltda': 'mip',
  'mbl facilities': 'mbl',
  'real estruturas': 'real-estruturas', 'real estruturas e construcoes ltda': 'real-estruturas',
};
export function companyKey(name: string): string | null {
  const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return aliases[normalized] || null;
}
export function companyLogo(name: string): string | null {
  const key = companyKey(name);
  const path = key ? (assets as Record<string, string>)[key] : null;
  return typeof path === 'string' && /^\/company-logos\/[a-z0-9-]+\.(png|webp|svg)$/.test(path) ? path : null;
}
export function identityInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.length ? (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : words[0][1] || '')).toLocaleUpperCase('pt-BR') : '—';
}
