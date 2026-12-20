const assert=require('node:assert/strict');
const fs=require('node:fs');
const cp=require('node:child_process');
const postcss=require('postcss');
const normalizeEol=source=>source.replace(/\r\n?/g,'\n');
const css=postcss.parse(fs.readFileSync('app/operational-pdf-skin.css','utf8'));
css.walkRules(rule=>{for(const selector of rule.selectors)assert(selector.includes('.operational-pdf-skin'),'Unscoped selector '+selector)});
assert.match(css.toString(),/data-theme=dark/);assert.match(css.toString(),/@media\(max-width:760px\)/);assert.match(css.toString(),/@media print/);
// Permit only the specified read-only chart placements in the catalog.
const chartLines=[
  " if(modal==='equipment')form.set('request_id',requestId.current);",
  "import {AirSparks} from './components/routine-sparks';",
  " {!propertiesView&&data&&<AirSparks items={items} properties={properties} status={status}/>}",
  "import {EquipmentMetrics} from './components/service-metrics';",
  "import PropertyCharts from './components/property-charts';",
  " {!loading&&!error&&<EquipmentMetrics rows={filtered} status={status} filter={filter} onFilter={setFilter}/>}",
  "  <PropertyCharts properties={visibleProperties} stateFilter={stateFilter} setStateFilter={setStateFilter}/>"
];
// The existing-label form and schedule have their own suite. Keep the original
// save handler, evidence fields, property list, edit actions and access gates frozen.
function catalogView(path,source){
  if(path!=='app/control.tsx')return normalizeEol(source);
  return chartLines.reduce((text,line)=>text.replace(line+'\n',''),normalizeEol(source))
    .replace(/^import MaintenanceLabelForm,.*\n/m,'')
    .replace(/ const labels:SavedLabel\[\]=.*\n const reference=.*\n const defaultLabel=.*\n/,'')
    .replace(/makeLabelDraft\((?:data\.item,data\.history|item,data[?!]\.history)\)/g,'defaultLabel()')
    .replace(/\{!data\?\.regional&&<button [^{}]*disabled=\{!!item.archived_at\} onClick=\{\(\)=>open\('maintenance_label'\)\}><Camera size=\{18\}\/>Incluir etiqueta existente<\/button>\}/,'')
    .replace(/<> \{data&&!data.regional&&<button .*?Incluir etiqueta existente<\/button>\}(<button .*?Novo equipamento<\/button>)<\/>/,'$1')
    .replace(/<MaintenanceLabelHistory [^>]*\/>/,'')
    .replace(/\{reference\?'[^']+':'(Próxima limpeza|Última limpeza)'\}/g,'$1')
    .replace("{reference?'Data da etiqueta de manutenção conferida.':'Intervalo padrão de 90 dias.'}",'Intervalo operacional de 90 dias.')
    .replace('Adicionar foto do fabricante</button>','Adicionar foto da etiqueta</button>')
    .replace('Intervalo padrão de 90 dias · Avisos','Intervalo operacional: 90 dias · Avisos')
    .replace("modal==='maintenance_label'?'Incluir etiqueta existente':",'')
    .replace("reference?'Dados da etiqueta que orienta a programação atual.':",'')
    .replace(/modal==='maintenance_label'\?<MaintenanceLabelForm .*?\/>:/,'');
}
for(const path of ['app/layout.tsx','app/components/frame-layout.tsx','app/control.tsx','app/components/property-furniture.tsx','app/solicitacoes/page.tsx'])assert.equal(catalogView(path,fs.readFileSync(path,'utf8')),catalogView(path,cp.execFileSync('git',['show','HEAD:'+path],{encoding:'utf8'})),path+' business behavior must remain unchanged');
// Opening and refreshing the three room forms is exercised in lodging-ui.cjs.
// Keep the summary, property actions, request identity, calendar and stay controls frozen.
const occupancyPath='app/occupancy.tsx';
function occupancyDetails(source){
  const text=normalizeEol(source);
  const section=(start,end)=>{
    const i=text.indexOf(start),j=text.indexOf(end,i+start.length);
    assert(i>=0&&j>i,'Occupancy boundary: '+start);
    return text.slice(i,j);
  };
  return [
    section('function OccupancySummary(', '  const load = useCallback('),
    section('  function restoreFocus()', 'function OccupancyEditor('),
    section('    const issue = occupancyDraftIssue(', '      if (!response.ok)'),
    section('  const calendarId = useId()', '  const slots = entry.action'),
    section('        {roomAction && <>', '        {entry.action === \'check_out\' && <>'),
    section('        {entry.action === \'check_out\' && <>', '        </>}'),
    section('        {(entry.action !== \'check_in\' || data.people.length', '      </fieldset>'),
  ].join('\n');
}
const occupancyAfter=occupancyDetails(fs.readFileSync(occupancyPath,'utf8'));
const occupancyBefore=occupancyDetails(cp.execFileSync('git',['show','HEAD:'+occupancyPath],{encoding:'utf8'}));
assert(occupancyAfter.includes('function OccupancyPropertyPanel'));
assert.equal(occupancyAfter,occupancyBefore,'Occupancy report totals and property actions must remain unchanged');
// The service editor has a separately requested client-only suggestion flow.
const servicesPath='app/servicos-laudos/services.tsx';
const serviceSource=normalizeEol(fs.readFileSync(servicesPath,'utf8'));
const serviceBefore=normalizeEol(cp.execFileSync('git',['show','HEAD:'+servicesPath],{encoding:'utf8'}));
const view=source=>source
  .replace("import {prepareDocumentPhoto} from '../../lib/document-photo';","import {prepareMobilizationPhoto} from '../mobilization-form';")
  .replace("import {ServiceListMetrics} from '../components/service-metrics';\n",'')
  .replace('{!loading&&!error&&<ServiceListMetrics rows={data?.records||[]} archived={archived}/>}', '')
  .split('function ServiceEditor(')[0].split('\n').filter(line=>!line.includes('lib/service-report-prefill')&&!line.startsWith('const reportLabels:')).join('\n');
const save=source=>source.slice(source.indexOf(' async function save(e:FormEvent)'),source.indexOf(' return createPortal(<dialog ref={dialog} className="service-dialog" aria-labelledby="service-editor-title"'));
assert.equal(view(serviceSource),view(serviceBefore),'Service list and record detail must remain unchanged');
assert(save(serviceSource).includes("serviceRequest('/api/property-services',f)"));
assert.equal(save(serviceSource),save(serviceBefore),'Save and explicit confirmation behavior must remain unchanged');
// The PDF attachment widget has a separately authorized attachment-only change.
const attachments=fs.readFileSync('app/components/property-pdf-imports.tsx','utf8');assert(attachments.includes("form.set('mode','attachment_only')"));assert(!attachments.includes('extractInspectionPdf'));
const sheet=normalizeEol(fs.readFileSync('app/imoveis/[id]/page.tsx','utf8'));const original=normalizeEol(cp.execFileSync('git',['show','HEAD:app/imoveis/[id]/page.tsx'],{encoding:'utf8'}));
const guardBody=source=>source.slice(source.indexOf('export default async function Page'),source.indexOf(' return <>'));
assert.equal(guardBody(sheet),guardBody(original),'Property access guards unchanged');
for(const id of ['dados-imovel','hospedagem','mobilia','vistorias-imovel']){assert.equal((sheet.match(new RegExp('id="'+id+'"','g'))||[]).length,1);}
for(const component of ['PropertyLocation','PropertyFurniture','PropertyOccupancy','PropertyPdfImports','PropertyInspections','PropertyServiceSummary','GuestChannelSetting'])assert.equal((sheet.match(new RegExp('<'+component+' ','g'))||[]).length,1,component+' not duplicated');
for(const route of ['imoveis','ocupacao','servicos-laudos','solicitacoes'])assert.match(fs.readFileSync('app/'+route+'/layout.tsx','utf8'),/operational-pdf-layout/);
assert.match(fs.readFileSync('app/components/operational-pdf-layout.tsx','utf8'),/<FrameLayout>/);
console.log('PASS operational styling isolated; dark/mobile/print defined; access/data preserved; section anchors unique; widgets not duplicated.');
