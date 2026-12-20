const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Exercise today's real grouping and pagination with isolated query results.
const today = '2026-12-16', past = '2026-12-15', future = '2026-12-17';
const owner = 'test-owner';
const property_name = 'Local';
const repeated = (n, make) => Array.from({length:n}, (_,i) => make(i));
const equipment = (id, due_date) => ({id, name:id, property_name, due_date});
const routine = (id, first_due, enabled = true) => ({id, label:id, enabled, first_due});
const fixtures = {
  air: [
    ...repeated(41, i => equipment('old-' + i, past)),
    equipment('now', today), equipment('later', future), equipment('unknown', null),
  ],
  locations: [{id:'location', property_name, name:'Recepção', catalog:JSON.stringify([
    routine('due', past), routine('now', today), routine('done', past),
    routine('off', today, false), routine('unknown',''), routine('later',future),
  ])}],
  done: [{location_id:'location', routine_id:'done', service_date:today}],
  orders: ['late','now','missing','wrong'].map(id => ({
    id, description:'Ordem ' + id, property_name, responsible:'Equipe', status:'open', opened_on:past,
  })),
  plans: [['late',past],['now',today],['wrong','2026-12-14']].map(([item_id,due_date]) => ({
    item_type:'order', item_id, due_date,
  })),
  queue: ['maintenance','cleaning_record','cleaning_record','work_order','work_order','work_order'].map((review_type,i) => ({
    id:'check-' + i, title:'Revisão', review_type, property_name, service_date:past,
  })),
  mobilizations: [past,today,null,future].map((due_on,i) => ({id:'mobilization-' + i, property_name, due_on})),
};

const queries = [
  [/FROM equipment e/, 'air'], [/FROM cleaning_locations l/, 'locations'],
  [/FROM work_orders WHERE/, 'orders'], [/FROM operation_plans/, 'plans'],
  [/FROM cleaning_records r,json_each/, 'done'], [/SELECT q\.\*/, 'queue'],
  [/FROM mobilizations m/, 'mobilizations'],
];
function load(dataset) {
  const mocks = {
    './maintenance': {async all(sql, ...params) {
      assert.ok(params.length && params.every(id => id === owner), 'read only the selected owner');
      const match = queries.find(([pattern]) => pattern.test(sql));
      assert.ok(match, 'unexpected today query');
      return structuredClone(dataset[match[1]]);
    }},
    './dashboard-period': {belemToday:() => today},
    './maintenance-evidence': {maintenanceEvidenceSql:() => '1'},
    './schedule-validity': {VALID_SCHEDULE_CYCLE:'1'},
    './cleaning-catalog': {parseCatalog: JSON.parse},
  };
  const file = path.resolve(__dirname,'../lib/today-data.ts');
  const {outputText} = ts.transpileModule(fs.readFileSync(file,'utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  });
  const exports = {};
  new Function('require','exports',outputText)(name => {
    assert.ok(Object.hasOwn(mocks,name), 'unexpected module ' + name);
    return mocks[name];
  },exports);
  return filters => exports.todayData(owner,filters);
}

const expected = {
  air:          {overdue:41, today:1, unplanned:1, review:1},
  cleaning:     {overdue:1,  today:1, unplanned:1, review:2},
  order:        {overdue:1,  today:1, unplanned:2, review:3},
  mobilization: {overdue:1,  today:1, unplanned:1, review:0},
};
function checkSummary(data) {
  assert.equal(data.truncated,false);
  assert.deepEqual(data.summaryByArea,expected);
  assert.deepEqual(data.summary,{overdue:44,today:4,unplanned:5,review:6});
  for (const [state,total] of Object.entries(data.summary)) {
    assert.equal(Object.values(data.summaryByArea).reduce((sum,area) => sum + area[state],0),total);
  }
}

async function run() {
  const read = load(fixtures);
  const first = await read();
  checkSummary(first);
  // Today's list includes a declared completion. It is not a pending task.
  assert.equal(first.total,49);
  assert.equal(first.tasks.length,40);
  assert.equal(first.nextOffset,40);
  const second = await read({offset:first.nextOffset});
  checkSummary(second);
  assert.equal(second.tasks.length,9);
  assert.equal(second.nextOffset,null);
  assert.equal(new Set([...first.tasks,...second.tasks].map(t => t.key)).size,49);
  for (const [filters,size] of [
    [{view:'review'},6], [{view:'review',source:'order'},3],
    [{view:'upcoming'},3], [{view:'unplanned',source:'order'},2],
    [{view:'overdue',source:'order',responsible:'Equipe',search:'LATE'},1],
    [{view:'today',search:'no match'},0],
  ]) {
    const data = await read(filters);
    checkSummary(data);
    assert.equal(data.tasks.length,size);
  }
  const empty = await load(Object.fromEntries(Object.keys(fixtures).map(key => [key,[]])))();
  assert.deepEqual(empty.summary,{overdue:0,today:0,unplanned:0,review:0});
  assert.deepEqual(empty.summaryByArea,Object.fromEntries(Object.keys(expected).map(key => [key,empty.summary])));

  for (const [key,rows] of [
    ['air',repeated(501, i => equipment('air-' + i,past))],
    ['plans',repeated(5001, i => ({item_type:'order',item_id:'plan-' + i}))],
  ]) {
    const data = await load({...fixtures,[key]:rows})({view:'review'});
    assert.equal(data.truncated,true);
    assert.equal(data.summary,null);
    assert.equal(data.summaryByArea,null);
    assert.equal(data.total,null);
  }
  console.log('PASS today by area: authorized scope, 40-row pages, reviews, filters, future tasks, empty and truncated data');
}
run().catch(error => { console.error(error); process.exitCode=1; });
