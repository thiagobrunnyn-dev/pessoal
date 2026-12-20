const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');

// Freeze time only in the imported TS modules. The last day in Belém is 15/12.
class Calendar extends Date {
  static now() { return Date.parse('2026-12-16T02:59:59Z'); }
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

const {AirSparks, CleaningSparks, CleaningHistorySparks, TodaySparks} =
  load(path.resolve(__dirname, '../app/components/routine-sparks.tsx'));

function render(Component, props, totals) {
  const {onView, status, ...data} = props;
  const before = structuredClone(data);
  const html = renderToStaticMarkup(React.createElement(Component, props));
  assert.deepEqual(data, before, 'preserve the records and their ordering');
  assert.doesNotMatch(html, /NaN|Infinity|undefined|private-marker/);
  const cards = html.match(/<article\b[^>]*class="[^"]*\bhs-card\b[^"]*"[^>]*>[\s\S]*?<\/article>/g) || [];
  assert.equal(cards.length, 4, Component.name);
  const numbers = cards.map(card => card.match(/class="[^"]*\bhs-number\b[^"]*"[^>]*>([^<>]+)</)?.[1]);
  assert.deepEqual(numbers, totals.map(String), Component.name);
  return {html, cards};
}

function plots({html, cards}, dated = true) {
  if (dated) {
    assert.match(html, /Últimos 30 dias/);
    assert.match(html, /Últimos 12 meses/);
  }
  for (const card of cards) {
    assert.match(card, /<svg class="hs-line"[^>]*role="img"[^>]*aria-label="[^"]+"/);
    assert.match(card, /type="range"[^>]*aria-label="[^"]+"[^>]*aria-valuetext="[^"]+"/);
    assert.match(card, /<desc>[^<]+<\/desc>/);
  }
}

const beforeMidnight = '2026-12-15T02:59:59Z';
const midnight = '2026-12-15T03:00:00Z';
const status = due => ({kind:({
  '2026-12-12':'danger', '2026-12-19':'warning', '2027-01-02':'ok',
})[due] || 'neutral'});
const air = render(AirSparks, {status, items:[
  {id:1, property_id:1, created_at:beforeMidnight, due_date:'2026-12-12'},
  {id:2, property_id:1, created_at:midnight, due_date:'2026-12-19'},
  {id:3, property_id:1, created_at:'2026-12-01', due_date:'2027-01-02'},
  {id:4, property_id:1, created_at:'2026-11-15', due_date:null},
], properties:[
  {id:1, created_at:'2026-12-03', name:'private-marker'},
  {id:2, created_at:'2026-12-03'}, // A property without equipment still counts.
]}, [4,2,1,1]);
plots(air);
assert.match(air.cards[0], /14\/12\/2026 · 1, 15\/12\/2026 · 1/);
assert.match(air.cards[1], /03\/12\/2026 · 2/);
assert.match(air.cards[2], /14\/12\/2026 · 1/);
assert.match(air.cards[3], /15\/12\/2026 · 1/);
render(AirSparks, {status, items:[], properties:[]}, [0,0,0,0]);

const routine = (id, frequency, enabled=true) => ({
  id, label:'private-marker', frequency, enabled, first_due:'2026-12-01', evidence:false,
});
const cleaning = render(CleaningSparks, {locations:[
  {created_at:beforeMidnight, catalog:JSON.stringify([
    routine('a','daily'), routine('b','daily'), routine('c','weekly'),
    routine('d','monthly',false), routine('e','invalid'),
  ])},
  {created_at:midnight, catalog:JSON.stringify([
    routine('f','fortnightly'), routine('g','monthly'), routine('h','weekly'),
  ])},
  {created_at:midnight, catalog:'invalid JSON'},
]}, [2,2,1,1]);
plots(cleaning);
assert.match(cleaning.cards[0], /14\/12\/2026 · 2/);
assert.match(cleaning.cards[1], /14\/12\/2026 · 1, 15\/12\/2026 · 1/);
assert.match(cleaning.cards[2], /15\/12\/2026 · 1/);
assert.match(cleaning.cards[3], /15\/12\/2026 · 1/);
render(CleaningSparks, {locations:[]}, [0,0,0,0]);

const record = (completion_status, service_date, is_test=0) => ({
  completion_status, service_date, is_test, created_at:midnight, responsible:'private-marker',
});
const history = render(CleaningHistorySparks, {records:[
  record('completed','2026-08-01'), record('completed','2026-08-03'),
  record('with_pending','2026-09-01'), record('in_progress','2026-10-01'),
  record('not_performed','2026-11-01'), record('completed','2026-12-15',1),
]}, [2,1,1,1]);
plots(history);
assert.match(history.html, /aria-pressed="true">Últimos 12 meses/);
assert.match(history.cards[0], /ago\/26 · 2/);
assert.match(history.cards[1], /set\/26 · 1/);
assert.match(history.cards[2], /out\/26 · 1/);
assert.match(history.cards[3], /nov\/26 · 1/);
const missing = render(CleaningHistorySparks, {records:[
  record('completed',null), record('with_pending','2026-02-31'),
]}, [1,1,0,0]);
assert.match(missing.html, /sem data válida/i);
assert.doesNotMatch(missing.html, /class="hs-line"/);
// An empty, test-only or unclassifiable history cannot support a breakdown.
for (const records of [[], [record('completed','2026-12-01',1)],
  [record('completed','2026-12-01'), record('unknown','2026-12-02')]]) {
  assert.equal(renderToStaticMarkup(React.createElement(CleaningHistorySparks,{records})), '');
}

const area = (overdue=0, today=0, unplanned=0, review=0) => ({overdue,today,unplanned,review});
const onView = () => assert.fail('unexpected view change');
const today = render(TodaySparks, {onView, view:'overdue', summaryByArea:{
  air:area(1,0,0,4), cleaning:area(2,1,1,0), order:area(3,1), mobilization:area(4,0,0,1),
}}, [10,2,1,5]);
plots(today, false);
assert.doesNotMatch(today.html, /Últimos 30 dias|Últimos 12 meses/);
today.cards.forEach((card,i) => {
  assert.match(card, /<button[^>]*aria-label="[^"]+"[^>]*>[^<]+<span aria-hidden="true">→<\/span><\/button>/);
  assert.ok(card.indexOf('<button')>card.indexOf('type="range"'), 'keep the filter button separate from the graph');
  assert.ok(card.includes('aria-pressed="'+(i===0)+'"'), 'only overdue is selected');
  const entries = card.match(/<desc>([^<]+)<\/desc>/)[1].split(', ');
  assert.equal(entries.length, 4);
  const values = entries.map(entry=>Number(entry.split(' · ')[1]));
  assert.deepEqual(values, [[1,2,3,4],[0,1,1,0],[0,1,0,0],[4,0,0,1]][i]);
});
render(TodaySparks, {onView, view:'today', summaryByArea:{
  air:area(), cleaning:area(), order:area(), mobilization:area(),
}}, [0,0,0,0]);

console.log('PASS routine sparkline totals, Belém dates, cleaning history, missing dates, empty views and accessible area filters');
