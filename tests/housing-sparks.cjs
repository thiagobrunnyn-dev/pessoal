const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');

// Keep the calendar fixed only inside the application modules under test.
class Calendar extends Date {
  static now() { return Date.parse('2026-12-15T15:00:00Z'); }
  constructor(...args) { super(...(args.length ? args : [Calendar.now()])); }
}
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  cache.set(file, exports);
  const {outputText} = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true},
  });
  function resolve(id) {
    if (id.endsWith('.css')) return {};
    if (!id.startsWith('.')) return require(id);
    const target = path.resolve(path.dirname(file), id);
    return load(fs.existsSync(target + '.tsx') ? target + '.tsx' : target + '.ts');
  }
  new Function('require', 'exports', 'Date', outputText)(resolve, exports, Calendar);
  return exports;
}
const {PropertySparks, GuestSparks, OccupancySparks} = load(path.resolve(__dirname, '../app/components/housing-sparks.tsx'));
const {occupancyTotals} = load(path.resolve(__dirname, '../app/occupancy-model.ts'));
const {registrationWindow} = load(path.resolve(__dirname, '../app/components/metric-series.ts'));

function render(Component, props, totals) {
  const before = structuredClone(props);
  const html = renderToStaticMarkup(React.createElement(Component, props));
  assert.deepEqual(props, before, 'rendering must preserve the provided records and their order');
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  const cards = html.match(/<article\b[^>]*class="[^"]*\bhs-card\b[^"]*"[^>]*>[\s\S]*?<\/article>/g) || [];
  assert.equal(cards.length, 4);
  const values = cards.map(card => {
    assert.match(card, /class="[^"]*\bhs-label\b/);
    return card.match(/class="[^"]*\bhs-number\b[^"]*"[^>]*>([^<>]+)</)?.[1];
  });
  assert.deepEqual(values, totals);
  if (Component === OccupancySparks) {
    assert.doesNotMatch(html, /Últimos 30 dias|Últimos 12 meses/);
  } else {
    assert.match(html, /Últimos 30 dias/);
    assert.match(html, /Últimos 12 meses/);
  }
  return {cards, html};
}

const today = '2026-12-15T03:00:00Z';
const yesterday = '2026-12-15T02:59:59Z';
const property = (created_at, declared_slots, confirmed_room_capacity) =>
  ({created_at, declared_slots, confirmed_room_capacity});
const properties = [property(yesterday, 2, 5), property(today, 4, null), property(yesterday, null, 0)];
const dates = row => row.created_at;
const periods = [
  ...properties,
  property('2026-11-16', 7, null), // First day in the 30-day window.
  property('2026-11-15', 3, null),
  property('2026-01-01T03:00:00Z', 9, null),
  property('2026-01-01T02:59:59Z', 16, null), // December of the previous year in Belém.
  property('2026-12-16', 50, null),
  property(null, 17, null),
  property('2026-02-31', 98, null),
];
const daily = registrationWindow(periods, dates);
assert.equal(daily.byMonth, false);
assert.equal(daily.missing, 2);
assert.equal(daily.dates[0], '16/11/2026');
assert.deepEqual(daily.dates.slice(-2), ['14/12/2026', '15/12/2026']);
const weights = p => p.declared_slots ?? 0;
assert.deepEqual(daily.values(weights), [7, ...Array(27).fill(0), 2, 4]);
assert.deepEqual(daily.series(() => true), [1, ...Array(27).fill(0), 2, 1]);
const monthly = registrationWindow(periods, dates, true);
assert.equal(monthly.byMonth, true);
assert.equal(monthly.dates[0], 'jan/26');
assert.equal(monthly.dates.at(-1), 'dez/26');
assert.deepEqual(monthly.values(weights), [9, ...Array(9).fill(0), 10, 6]);
assert.deepEqual(monthly.series(() => true), [1, ...Array(9).fill(0), 2, 3]);
const current = render(PropertySparks, {properties}, ['3','6','5','1']);
assert.match(current.cards[0], /14\/12\/2026 · 2, 15\/12\/2026 · 1/);
assert.match(current.cards[1], /14\/12\/2026 · 2, 15\/12\/2026 · 4/);
assert.match(current.html, /aria-pressed="true">Últimos 30 dias/);
const older = render(PropertySparks, {properties: [property('2026-09-01', 4, 5)]}, ['1','4','5','0']);
assert.match(older.cards[0], /set\/26 · 1/);
assert.match(older.html, /aria-pressed="true">Últimos 12 meses/);
const undated = render(PropertySparks, {properties: [property(null, 9, 7), property(today, 2, 4)]}, ['2','11','11','0']);
assert.match(undated.html, /1 cadastro sem data válida/);
assert.match(undated.cards[1], /15\/12\/2026 · 2/);
render(PropertySparks, {properties: [property(today, null, null)]}, ['1','A confirmar','A confirmar','1']);
render(PropertySparks, {properties: [property(today, 0, 0)]}, ['1','0','0','0']);
const noDate = render(PropertySparks, {properties:[property(null,2,2)]}, ['1','2','2','0']);
assert.doesNotMatch(noDate.html,/hs-line|Sem movimento/);
const PropertyCharts = load(path.resolve(__dirname, '../app/components/property-charts.tsx')).default;
const byState = renderToStaticMarkup(React.createElement(PropertyCharts, {
  properties:properties.map((p,i)=>({...p,state_code:i===2?null:'PA'})), stateFilter:'PA', setStateFilter(){},
}));
assert.equal((byState.match(/class="mc-spark"/g)||[]).length,6);
assert.match(byState,/aria-pressed="true"[^>]*>.*?Pará/);
assert.match(byState,/UF a confirmar/);
assert.match(byState,/Vagas confirmadas/);

const profiles = [
  {created_at: yesterday, client_id: 'a', cost_center_id: 'b'},
  {created_at: today, client_id: 'a', cost_center_id: null},
  {created_at: today, client_id: null, cost_center_id: 'b'},
  {created_at: yesterday, client_id: null, cost_center_id: null},
  {created_at: today, assignment_unavailable: true, client_id: 'restricted', cost_center_id: 'restricted'},
  {created_at: yesterday, assignment_unavailable: true, client_id: null, cost_center_id: null},
];
const guests = render(GuestSparks, {profiles}, ['6','2','2','3']);
assert.doesNotMatch(guests.html, /restricted/);
assert.match(guests.cards[3], /14\/12\/2026 · 1, 15\/12\/2026 · 2/);
const restricted = render(GuestSparks, {profiles: profiles.slice(-2)}, ['2','Indisponível','Indisponível','Indisponível']);
for (const card of restricted.cards.slice(1)) assert.doesNotMatch(card, /hs-line|type="range"/);
render(GuestSparks, {profiles: profiles.slice(0,1)}, ['1','1','1','0']);

function occupancy(entries, totals) {
  const properties = entries.map(([capacity, occupied], i) => ({
    id: String(i), control_number: i+1, room_count: 1, unknown_rooms: Number(capacity === null),
    capacity_total: capacity, confirmed_capacity: capacity ?? 0, occupied_count: occupied,
    available_count: capacity === null ? null : capacity - occupied,
    occupancy_rate: capacity ? occupied / capacity * 100 : null,
  }));
  return render(OccupancySparks, {properties: properties.reverse(), metrics: occupancyTotals(properties)}, totals);
}
const known = occupancy([[3,2],[7,3]], ['10','5','5','50%']);
assert.match(known.cards[0], /Imóvel 1 · 3, Imóvel 2 · 7/);
const partial = occupancy([[null,1],[4,2]], ['A confirmar','3','A confirmar','A confirmar']);
assert.doesNotMatch(partial.cards[0], /Imóvel 1 ·/);
assert.match(partial.cards[1], /Imóvel 1 · 1, Imóvel 2 · 2/);
occupancy([[0,0]], ['0','0','0','Sem vagas']);
occupancy([[2,3]], ['2','3','-1','150%']);
for (const result of [current, guests, known]) {
  for (const card of result.cards) {
    assert.match(card, /class="[^"]*\bhs-plot\b/);
    assert.match(card, /<svg class="hs-line".*?role="img"/);
    assert.match(card, /type="range".*?aria-valuetext=/);
  }
}
console.log('PASS housing sparklines, totals, restricted guest links, partial and zero capacity, overbooking');
