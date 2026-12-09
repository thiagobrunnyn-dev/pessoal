const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const ts = require('typescript');

const sandbox = new Map();
function load(file) {
  const fullPath = path.resolve(__dirname, '..', file);
  if (sandbox.has(fullPath)) return sandbox.get(fullPath);
  const exports = {};
  sandbox.set(fullPath, exports);
  const script = ts.transpileModule(fs.readFileSync(fullPath, 'utf8'), {
    compilerOptions: {jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const requireFromFile = id => id.startsWith('.') ? load(path.resolve(path.dirname(fullPath), id) + '.tsx') : require(id);
  new Function('require', 'exports', script)(requireFromFile, exports);
  return exports;
}

const {blockedVacancyClaims, buildVacancyOverview} = load('lib/occupancy-vacancies.ts');
const {makeOccupancyDraft, occupancySlots} = load('app/occupancy-model.ts');
const {default: OccupancyVacancies} = load('app/components/occupancy-vacancies.tsx');
const room = (id, capacity, scope_changed = false) => ({id, name: id, capacity, capacity_confirmed: capacity !== null, scope_changed});
const confirmed = room('Quarto A', 4);
const unknown = room('Quarto a confirmar', null);
const zero = room('Quarto sem leitos', 0);
const historical = room('Quarto histórico', 10, true);
const claims = [
  {room_id: confirmed.id, slot_number: 1, status: 'occupied'},
  {room_id: confirmed.id, slot_number: 2, status: 'reserved'},
  {room_id: confirmed.id, slot_number: 3, status: 'blocked'},
  {room_id: unknown.id, slot_number: 1, status: 'occupied'},
];
const overview = buildVacancyOverview([confirmed, unknown, zero, historical], claims);
assert.deepEqual(overview.totals, {available: 1, occupied: 1, reserved: 1, blocked: 1});
assert.equal(overview.unconfirmed_rooms, 1);
assert.equal(overview.rooms[1].beds, null);
assert.deepEqual(overview.rooms[2].beds, []);
assert.equal(overview.rooms.some(item => item.id === historical.id), false);
assert.deepEqual(occupancySlots(confirmed, [], overview), [4]);
assert.equal(makeOccupancyDraft({action: 'check_in', room: confirmed, slot: 4}, '2026-12-07').slot, '4');
const allBlocked = {room_id: confirmed.id, slot_numbers: null};
const remainingBlock = {room_id: confirmed.id, slot_numbers: '[2]'};
assert.equal(buildVacancyOverview([confirmed], [...claims, ...blockedVacancyClaims([confirmed], [allBlocked, remainingBlock])]).totals.blocked, 4);
const afterReview = buildVacancyOverview([confirmed], [...claims, ...blockedVacancyClaims([confirmed], [remainingBlock])]);
assert.equal(afterReview.rooms[0].beds[1].status, 'blocked');
assert.equal(afterReview.rooms[0].beds[0].status, 'occupied');

const html = renderToStaticMarkup(React.createElement(OccupancyVacancies, {
  overview,
  activeStays: [
    {room_id: confirmed.id, slot_number: 1, current_bed_occupant: true, person_name: 'Hóspede com foto', person_photo_asset_id: 'foto-privada', person_profile_id: 'hospede-1'},
    {room_id: confirmed.id, slot_number: 2, current_bed_occupant: false, person_name: 'Reserva futura'},
    {room_id: confirmed.id, slot_number: 3, current_bed_occupant: true, person_name: 'Maria Oliveira', person_name_pending: true},
    {room_id: unknown.id, slot_number: 1, current_bed_occupant: true, person_name: 'Hóspede de outro quarto'},
    {room_id: confirmed.id, slot_number: 4, current_bed_occupant: false, person_name: 'Hospedagem encerrada'},
  ],
  disabled: false,
  onCheckIn() {},
  onConfirmCapacity() {},
}));
for (const label of ['Controle de vagas', 'Disponível', 'Reservada', 'Ocupada', 'Bloqueada', 'Capacidade a confirmar']) {
  assert.ok(html.includes(label), label);
}
assert.match(html, /aria-label="Registrar check-in no leito 4"/);
assert.doesNotMatch(html, /aria-label="Registrar check-in no leito [123]"/);
assert.match(html, /src="\/api\/people\/photos\/foto-privada"/);
assert.match(html, /Hóspede com foto/);
assert.match(html, /class="occ-guest-avatar" aria-hidden="true">MO<\/span>/);
assert.match(html, /Maria Oliveira/);
assert.match(html, /Nome a conferir/);
assert.doesNotMatch(html, /Reserva futura|Hóspede de outro quarto|Hospedagem encerrada/);
assert.match(renderToStaticMarkup(React.createElement(OccupancyVacancies, {
  overview: buildVacancyOverview([unknown], []), activeStays: [], disabled: true, onCheckIn() {}, onConfirmCapacity() {},
})), /disabled="">Confirmar capacidade do quarto/);

console.log('PASS backend slot precedence, authorized bed occupants, photo fallbacks, preselected check-in and read-only states');
