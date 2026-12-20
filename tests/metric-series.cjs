const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(file, mocks = {}) {
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX}
  }).outputText;
  const exports = {};
  new Function('require','exports',source)(name => mocks[name] ?? require(name), exports);
  return exports;
}
const period = load('lib/dashboard-period.ts');
const utility = load('app/components/metric-series.ts', {'../../lib/dashboard-period':period});
const {dailySeries, datedParts} = utility;
const {catalogDistribution} = load('app/components/catalog-distribution.ts');
const date = row => row.day;
const anchor = '2026-03-01';
const sum = values => values.reduce((a,b)=>a+b,0);
const rows = [
  {day:'2026-01-30',key:'a'}, // outside 30 days
  {day:'2026-01-31',key:'a'},
  {day:'2026-03-01T02:59:59.999Z',key:'b'}, // 28 February in Belém
  {day:'2026-03-01T03:00:00Z',key:'a'},
  {day:'2026-03-01T00:00:00-03:00',key:'a'},
  {day:'2026-03-01',key:'b'},
  {day:'2026-03-02',key:'b'}, // future
];
const series = dailySeries(rows,date,anchor);
const all = series(()=>true);
assert.equal(all.length,30);
assert.deepEqual([all[0],all[28],all[29],sum(all)], [1,1,3,5]);
const buckets = datedParts(rows,date,'Recebimentos',anchor);
assert.equal(buckets.seriesLabel,'Recebimentos');
assert.equal(buckets.part(row=>row.key==='a').value,4);
assert.equal(sum(buckets.part(row=>row.key==='a').series),3);
assert.equal(sum(series(row=>row.key==='b')),2);
assert.deepEqual(series(()=>false),Array(30).fill(0));
// No recent entries in any category: the whole chart falls back to calendar months.
const history = [
  {day:'2025-12-31',key:'a'}, // before January
  {day:'2026-01-01',key:'a'},
  {day:'2026-10-08',key:'a'},
  {day:'2026-10-08',key:'b'},
  {day:'2026-11-01T02:59:59Z',key:'a'}, // October in Belém
  {day:'2026-11-15',key:'b'}, // one day before the 30-day window
  {day:'2026-12-16T03:00:00Z',key:'a'}, // tomorrow in Belém
];
const historical = datedParts(history,date,'Entradas','2026-12-15');
assert.equal(historical.seriesLabel,'Entradas');
assert.equal(historical.part(()=>true).value,7);
assert.deepEqual(historical.part(()=>true).series,[1,0,0,0,0,0,0,0,0,3,1,0]);
assert.deepEqual(historical.part(row=>row.key==='a').series,[1,0,0,0,0,0,0,0,0,2,0,0]);
assert.deepEqual(historical.part(row=>row.key==='b').series,[0,0,0,0,0,0,0,0,0,1,1,0]);
assert.deepEqual(historical.part(()=>false).series,Array(12).fill(0));
const onlyOld = dailySeries([{day:'2024-01-01'}],date,'2026-12-15');
assert.deepEqual(onlyOld(()=>true),Array(12).fill(0));
const mixed = dailySeries([...history,{day:'2026-11-16',key:'a'}],date,'2026-12-15');
assert.equal(mixed(()=>true)[0],1);
assert.deepEqual(mixed(row=>row.key==='b'),Array(30).fill(0));
assert.equal(dailySeries([...history,{day:'invalid'}],date,'2026-12-15'),undefined);
const crossover = dailySeries([{day:'2025-04-30'},{day:'2025-05-01'},{day:'2026-02-28'}],date,'2026-04-04');
assert.deepEqual(crossover(()=>true),[1,0,0,0,0,0,0,0,0,1,0,0]);
assert.equal(dailySeries([],date,anchor),undefined);
assert.equal(dailySeries(rows,date,'2026-02-30'),undefined);
assert.equal(dailySeries([{day:'2024-02-29'}],date,'2024-03-01')(()=>true)[28],1);
for (const day of [null,undefined,'',0,'01/02/2026','2026-02-29','2026-02-31T03:00:00Z','2026-03-01T12:00','2026-03-01T24:00Z','2026-03-01T00:00:00+25:00']) {
  const bad = datedParts([...rows,{day}],date,'Recebimentos',anchor);
  assert.equal(bad.seriesLabel,undefined);
  assert.deepEqual(bad.part(()=>true),{value:8,series:undefined});
}
const groups = Array.from({length:8},(_,index)=>({day:anchor,key:String(index)}));
const result = catalogDistribution(groups,row=>row.key,'Outras',undefined,dailySeries(groups,date,anchor));
assert.equal(result.length,6);
assert.equal(result[5].value,3);
assert.equal(result[5].series[29],3);
assert.equal(sum(result.map(part=>sum(part.series))),8);

// Verify the same selection drives the sparkline, totals and existing click filters.
const stubs = {'./metric-series':utility, './metric-chart':{default:()=>null}, './period-sparks':{}, '../../lib/dashboard-period':period};
const request = load('app/components/request-distribution.tsx',stubs).RequestBreakdown;
let filter='';
const input = {
  rows:[{kind:'purchase',status:'received',received_at:period.belemToday()},
    {kind:'future',status:'unknown',received_at:'2022-05-01'}],
  kinds:{purchase:'Compras'},statuses:{received:'Recebida'},kind:'',status:'',
  onKind:value=>{filter=value;},onStatus:()=>{},partial:false,
};
const [status,kind]=request(input).props.children.map(item=>item.props);
assert.equal(status.parts[0].series[29],1);
assert.equal(sum(status.parts[1].series),0);
assert.equal(status.parts[1].value,1);
kind.parts[0].onClick();
assert.equal(filter,'purchase');
assert.equal(request({...input, partial:true}).props.children[0].props.seriesLabel,undefined);
assert.equal(request({...input, rows:[...input.rows,{kind:'purchase',status:'received'}]}).props.children[1].props.seriesLabel,undefined);
const services=load('app/components/service-metrics.tsx',stubs).ServiceBreakdown;
const [active,files]=services({rows:[
  {performed_on:period.belemToday(),is_current:1,file_count:1,due_confirmed:1,due_on:period.belemToday()},
  {performed_on:period.belemToday(),is_current:0,file_count:0},
],archived:false}).props.children.map(item=>item.props);
assert.equal(sum(active.parts.map(p=>sum(p.series))),1);
assert.deepEqual(files.parts.map(p=>sum(p.series)),[1,1]);
console.log('PASS daily volume in Belém, 30-day and 12-month boundaries, date validation, categories, request filters and service dates');
