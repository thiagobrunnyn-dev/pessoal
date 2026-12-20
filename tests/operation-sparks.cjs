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

const component = name => load(path.resolve(__dirname, '../app/components/' + name + '.tsx'));
const {OrderSparks} = component('order-sparks');
const {ServiceListMetrics} = component('service-metrics');
const RequestDistribution = component('request-distribution').default;

function render(Component, props, totals) {
  const before = structuredClone(props.rows);
  const html = renderToStaticMarkup(React.createElement(Component, props));
  assert.deepEqual(props.rows, before, 'preserve the records and their ordering');
  assert.doesNotMatch(html, /NaN|Infinity|undefined|private-marker/);
  const cards = html.match(/<article\b[^>]*class="[^"]*\bhs-card\b[^"]*"[^>]*>[\s\S]*?<\/article>/g) || [];
  assert.equal(cards.length, 4, Component.name);
  const numbers = cards.map(card => card.match(/class="[^"]*\bhs-number\b[^"]*"[^>]*>([^<>]+)</)?.[1]);
  assert.deepEqual(numbers, totals.map(String), Component.name);
  if (before.length && !props.partial) {
    assert.match(html, /Últimos 30 dias/);
    assert.match(html, /Últimos 12 meses/);
    for (const card of cards) {
      assert.match(card, /<svg class="hs-line"[^>]*role="img"/);
      assert.match(card, /type="range"[^>]*aria-valuetext=/);
    }
  }
  return {cards, html};
}

const order = (status, opened_on, closed_on = null) => ({
  status, opened_on, closed_on, description:'private-marker', updated_at:'2026-12-15T12:00:00Z',
});
const orders = render(OrderSparks, {rows:[
  order('open', '2026-11-15'), // Outside 30 days. Still included in the total.
  order('open', '2026-11-16'),
  order('in_progress', '2026-12-13'),
  order('paused', '2026-12-14'),
  order('completed', '2026-12-01', '2026-12-15'),
]}, [2,1,1,1]);
assert.match(orders.cards[0], /16\/11\/2026 · 1/);
assert.match(orders.cards[1], /13\/12\/2026 · 1/);
assert.match(orders.cards[2], /14\/12\/2026 · 1/);
assert.match(orders.cards[3], /01\/12\/2026 · 1/);
assert.doesNotMatch(orders.cards[3], /15\/12\/2026 · 1/);
render(OrderSparks, {rows:[]}, [0,0,0,0]);

const service = (performed_on, is_current, due_on, due_confirmed, file_count) => ({
  performed_on, is_current, due_on, due_confirmed, file_count, responsible:'private-marker',
});
const active = render(ServiceListMetrics, {archived:false, rows:[
  service('2026-12-01', 1, '2026-12-14', 1, 0),
  service('2026-12-02', 1, '2026-12-15', 1, 2), // Due today, not overdue.
  service('2026-12-03', 1, '2026-12-14', 0, 1),
  service('2026-12-04', 0, '2026-12-10', 1, 0), // History, not a live deadline.
  service('2026-12-05', 1, null, 0, 1),
  service('2026-12-06', 1, '2027-01-01', 1, 1),
]}, [6,5,1,2]);
assert.match(active.cards[2], /01\/12\/2026 · 1/);
assert.match(active.cards[3], /04\/12\/2026 · 1/);
assert.match(active.html, /class="mc-spark"/);
const archived = render(ServiceListMetrics, {archived:true, rows:[
  service('2026-08-02', 0, '2026-09-01', 1, 3),
  service('2026-08-03', 0, '2026-09-01', 0, 2),
  service('2026-09-20', 0, null, 0, 0),
  service('2026-10-02', 0, '2026-11-01', 1, 1),
]}, [4,3,1,2]);
assert.match(archived.html, /aria-pressed="true">Últimos 12 meses/);
assert.match(archived.cards[0], /ago\/26 · 2/);
assert.match(archived.cards[2], /set\/26 · 1/);
assert.doesNotMatch(archived.html, /Vencimentos/);

const request = (kind, status, received_at) => ({kind, status, received_at, description:'private-marker'});
const inbox = {
  rows:[
    request('maintenance','received','2026-12-15T02:59:59Z'),
    request('purchase','received','2026-12-15T03:00:00Z'),
    request('purchase','reviewing','2026-12-14T09:00:00Z'),
    request('maintenance','linked_order','2026-12-03T09:00:00Z'),
    request('purchase','approved','2026-12-03T08:00:00Z'),
    request('maintenance','closed','2026-12-01T08:00:00Z'),
  ],
  kinds:{maintenance:'Manutenção',purchase:'Compras'},
  statuses:{received:'Recebida',reviewing:'Em análise',linked_order:'OS',approved:'Aprovada',closed:'Encerrada'},
  kind:'',status:'',partial:false,
  onKind(){assert.fail('unexpected kind change');},onStatus(){assert.fail('unexpected status change');},
};
const complete = render(RequestDistribution, inbox, [2,1,2,1]);
assert.match(complete.cards[0], /14\/12\/2026 · 1, 15\/12\/2026 · 1/);
assert.match(complete.cards[2], /03\/12\/2026 · 2/);
assert.match(complete.html, /class="mc-spark"/);
const partial = render(RequestDistribution, {...inbox, partial:true, rows:inbox.rows.slice(0,4)}, [2,1,1,0]);
assert.match(partial.html, /Parcial/i);
assert.match(partial.html, /carregad/i);
assert.doesNotMatch(partial.html, /class="mc-spark"/);

console.log('PASS operational sparkline totals, dates in Belém, empty orders, partial inbox and archived services');
