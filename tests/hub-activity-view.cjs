/* eslint-disable @typescript-eslint/no-require-imports -- Render the dashboard component without a backend. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');

const file = path.resolve(__dirname, '../app/components/hub-activity.tsx');
const {outputText} = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
});
const view = {};
new Function('require', 'exports', outputText)(id => id.endsWith('.css') ? {} : require(id), view);
const row = (date, air, cleaning, orders, requests=0, reports=0) => ({date, air, cleaning, orders, requests, reports});
function render(activity, loading = false) {
  const data = loading ? null : {today: '2027-01-15', activity};
  const html = renderToStaticMarkup(React.createElement(view.default, {data, loading}));
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  return html;
}

function assertVolume(html, total, areas) {
  assert.equal(html.match(/class="area-total"><strong>([^<]+)/)?.[1], String(total));
  const cards = Array.from(html.matchAll(/<a [^>]*data-area="(\w+)"[^>]*>(.*?)<\/a>/g),
    ([tag, key, body]) => [key, tag.match(/href="([^"]+)"/)[1], body.match(/<strong>([^<]+)/)[1]]);
  assert.deepEqual(cards, [
    ['requests', '/solicitacoes?overview=1', String(areas[3]??(total==='—'?'—':0))],
    ['reports', '/servicos-laudos', String(areas[4]??(total==='—'?'—':0))],
    ['air', '/centrais', String(areas[0])], ['cleaning', '/limpeza', String(areas[1])],
    ['orders', '/ordens', String(areas[2])],
  ]);
}

function assertCurves(html, points) {
  const paths = Array.from(html.matchAll(/<path [^>]*d="(M0 [^"]+)"/g), match => match[1]);
  // Three paths in the main plot (fill, average and total) and one per area.
  assert.equal(paths.length, 8);
  for (const path of paths) assert.equal(path.split(' C').length, points);
}

test('12M agrupa os dias esparsos no mês certo e mantém o pico na virada de ano', () => {
  const html = render([
    row('2026-01-31', 99, 0, 0), row('2026-02-01', 1, 0, 0),
    row('2026-12-01', 2, 1, 0), row('2026-12-31', 0, 2, 3),
    row('2027-01-01', 0, 0, 5), row('2027-01-16', 0, 99, 0),
  ]);
  assert.match(html, /aria-pressed="true"[^>]*>12M/);
  assert.match(html, /14 registros entre fev\/26 – 15\/01/);
  assert.match(html, /Média móvel · 3 meses/);
  assert.match(html, /aria-valuetext="dez\/26, 8 registros, 2 de centrais, 3 de limpeza, 3 ordens abertas, 0 pedidos e 0 realizações"/);
  assertVolume(html, 14, [3, 3, 8]);
  assertCurves(html, 12);
});

test('30D inclui as duas extremidades e preserva as lacunas entre os dias com serviço', () => {
  const html = render([
    row('2026-12-16', 99, 0, 0), row('2026-12-17', 1, 0, 0),
    row('2026-12-31', 0, 2, 0), row('2027-01-01', 3, 2, 1),
    row('2027-01-05', 0, 1, 1), row('2027-01-12', 2, 0, 0),
    row('2027-01-15', 0, 2, 1), row('2027-01-16', 0, 99, 0),
  ]);
  assert.match(html, /aria-pressed="true"[^>]*>30D/);
  assert.match(html, /16 registros entre 17\/12 – 15\/01/);
  assert.match(html, /Média móvel · 7 dias/);
  assert.match(html, /aria-valuetext="01\/01, 6 registros, 3 de centrais, 2 de limpeza, 1 /);
  assertVolume(html, 16, [6, 7, 3]);
  assertCurves(html, 30);
});

test('mostra solicitações e laudos por data mesmo sem manutenções ou limpezas', () => {
  const html = render([row('2027-01-02',0,0,0,1,2),row('2026-11-24',0,0,0,1)]);
  assertVolume(html,4,[0,0,0,2,2]);
  assert.match(html,/jan\/27, 3 registros, 0 de centrais, 0 de limpeza, 0 ordens abertas, 1 pedido e 2 realizações/);
  assertCurves(html,12);
});

test('uma consulta vazia mostra zero em todos os cartões sem curva principal', () => {
  const html = render([]);
  assert.match(html, /Sem registros neste período/);
  assert.doesNotMatch(html, /trend-plot|indisponível/);
  assertVolume(html, 0, [0, 0, 0]);
});

test('falha ou carregamento não se apresentam como ausência de serviços', () => {
  for (const loading of [false, true]) {
    const html = render(null, loading);
    assert.match(html, loading ? /Consultando atividade/ : /Histórico de atividade indisponível/);
    assert.doesNotMatch(html, /trend-plot|Sem registros neste período/);
    assertVolume(html, '—', ['—', '—', '—']);
  }
});
