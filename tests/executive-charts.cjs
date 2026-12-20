/* eslint-disable @typescript-eslint/no-require-imports -- Render the same TSX as the dashboard without a server. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');

function component(name) {
  const file = path.join(__dirname, '../app/components', name + '.tsx');
  const {outputText} = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX},
  });
  const exports = {};
  const resolve = id => {
    if (id.endsWith('.css')) return {};
    if (id === './hub-visuals') return component('hub-visuals');
    return require(id);
  };
  new Function('require', 'exports', outputText)(resolve, exports);
  return exports;
}

const HubCharts = component('hub-charts').default;
const render = (data, loading = false) => renderToStaticMarkup(React.createElement(HubCharts, {data, loading}));
const property = (id, guests, capacity) => ({
  property_id: 'id-' + id, control_number: id, name: 'Casa ' + id, guests, capacity,
  available: capacity === null ? null : capacity - guests, room_count: capacity ? 1 : 0,
});
const summary = (occupancy = [], requests = []) => ({
  charts: {occupancy, services: [{status: 'completed', orders: 2, air: 0, cleaning: 0, total: 2}]},
  requests, filters: {state_code: 'PA', property_id: 'p1', client_id: '', worksite_id: ''},
});

test('ordena por hóspedes e desempata pela capacidade, sem alterar a lista original', () => {
  const rows = [property(1, 0, 80), property(2, 2, 4), property(3, 4, 6), property(4, 2, 10)];
  const html = render(summary(rows));
  const columns = Array.from(html.matchAll(/aria-label="\d+ · Casa (\d+), /g), match => Number(match[1]));
  assert.deepEqual(columns, [3, 4, 2, 1]);
  assert.deepEqual(rows.map(row => row.control_number), [1, 2, 3, 4]);
  assert.match(html, /href="\/ocupacao\?property_id=id-3"/);
  assert.match(html, /4 ocupadas · 2 disponíveis/);
  assert.match(html, /8 de 100 vagas confirmadas/);
});

test('limita as colunas por página e calcula o percentual com todas as vagas confirmadas', () => {
  const rows = Array.from({length: 10}, (_, index) => property(index + 1, 1, 2));
  const html = render(summary([...rows, property(11, 2, null), property(12, 0, 0)]));
  assert.equal((html.match(/class="beds-column"/g) || []).length, 8);
  assert.match(html, /Próximos imóveis/);
  assert.match(html, /1 \/ 2/);
  assert.match(html, /50%/);
  assert.match(html, /10 de 20 vagas confirmadas/);
  assert.doesNotMatch(html, /Casa 11|Casa 12|NaN|Infinity/);
});

test('sem capacidade positiva, exibe a lista e distingue zero de capacidade a confirmar', () => {
  const html = render(summary([property(1, 0, null), property(2, 0, 0)]));
  assert.match(html, /Capacidade a confirmar/);
  assert.match(html, /0 disponíveis · 0 vagas confirmadas/);
  assert.match(html, /href="\/ocupacao\?property_id=id-1"/);
  assert.match(html, /href="\/ocupacao\?property_id=id-2"/);
  assert.doesNotMatch(html, /class="beds-column"|NaN|Infinity/);
});

test('soma os dois tipos de solicitação por situação e mantém os filtros nos links', () => {
  const html = render(summary([], [
    {kind: 'maintenance', total: 8, statuses: {received: 2, reviewing: 1, linked_order: 1, closed: 4}},
    {kind: 'purchase', total: 6, statuses: {received: 1, reviewing: 2, approved: 2, closed: 1}},
  ]));
  assert.match(html, /<strong>14<\/strong><span>solicitações<\/span>/);
  assert.match(html, /Recebidas: 3; Em análise: 3; Encaminhadas para OS: 1; Compras aprovadas: 2; Encerradas: 5/);
  assert.equal((html.match(/class="hub-donut-part /g) || []).length, 5);
  const links = Array.from(html.matchAll(/href="\/solicitacoes\?([^"]+)"/g),
    match => new URLSearchParams(match[1].replaceAll('&amp;', '&')));
  assert.equal(links.length, 8);
  for (const query of links) {
    assert.equal(query.get('overview'), '1');
    assert.equal(query.get('state_code'), 'PA');
    assert.equal(query.get('property_id'), 'p1');
    assert.equal(query.has('client_id'), false);
    assert.notEqual(query.get('status'), query.get('kind') === 'maintenance' ? 'approved' : 'linked_order');
  }
});

test('distingue carregamento, falha de consulta e período sem registros', () => {
  assert.match(render(null, true), /Carregando ocupação/);
  assert.match(render(null), /Dados indisponíveis/);
  const empty = render(summary());
  assert.match(empty, /Sem registros de imóveis/);
  assert.match(empty, /Sem registros de solicitações/);
  assert.doesNotMatch(empty, /hub-donut-part|NaN|Infinity/);
});
