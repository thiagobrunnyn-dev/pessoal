import {propertyNumber} from './property-number';
type SearchableProperty = {name?: string | null; address?: string | null; control_number?: unknown; state_code?: string | null};

function tokens(value: string): string[] {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR')
    // Common written forms, including "Nº17", "n.º 17" and "número 17".
    .replace(/\b(?:n[.\s]*[°ºo]|numero)\s*(?=\d)/gu, ' ')
    .replace(/\bavenida\b/gu, 'av')
    .match(/[\p{L}\p{N}]+/gu) || [];
}
const numberToken = /^(\d+)([\p{L}]*)$/u;
const withoutZeros = (digits: string) => digits.replace(/^0+(?=\d)/, '');

// Search only the complete, already authorized list supplied by controlData.
export function matchesPropertyList(property: SearchableProperty, query: string, state = '') {
  if (state && (state === '__unknown__' ? !!property.state_code : property.state_code !== state)) return false;
  const terms = tokens(query);
  if (!terms.length) return true;
  const text = tokens([property.name, property.address].filter(Boolean).join(' '));
  // A standalone code can find a card; it must not masquerade as its street number.
  if (terms.length === 1) text.push(propertyNumber(property.control_number));
  return terms.every(term => {
    const requested = term.match(numberToken);
    if (!requested) return text.some(word => word.includes(term));
    return text.some(word => {
      const candidate = word.match(numberToken);
      return candidate && withoutZeros(candidate[1]) === withoutZeros(requested[1])
        && (!requested[2] || candidate[2] === requested[2]);
    });
  });
}
