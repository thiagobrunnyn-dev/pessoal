const assert=require('node:assert/strict');
const fs=require('node:fs');
const cp=require('node:child_process');
const postcss=require('postcss');
const normalizeEol=source=>source.replace(/\r\n?/g,'\n');
const hub=normalizeEol(fs.readFileSync('app/hub.tsx','utf8'));
const base=normalizeEol(cp.execFileSync('git',['show','HEAD:app/hub.tsx'],{encoding:'utf8'}));
const beforeReturn=(source)=>source.slice(source.indexOf('export default function Hub'),source.indexOf(' // Occupancy share')).replaceAll('HubViewSummary','Summary');
assert.equal(beforeReturn(hub),beforeReturn(base),'Data loading, filter logic and real metrics must stay unchanged');
for(const token of ['<HubFilters hasQuery={!!query}', '<HubRequests rows={data?.requests}', '<HubCharts data={data}', '<DashboardMetrics reloadKey={reloadKey}', 'canManageAccess={canManageAccess}']) assert(hub.includes(token), 'Operational component missing: '+token);
// Administrative controls now live in the shared header and mobile navigation.
// Follow the regional flag through that composition rather than requiring inline JSX.
const header=fs.readFileSync('app/components/hub-header.tsx','utf8'),navigation=fs.readFileSync('app/components/hub-navigation.tsx','utf8');
assert.match(hub,/<HubHeader\b[^>]*\bregional=\{regional\}/,'Dashboard must pass its regional scope to the shared header');
assert.match(header,/<AdminMenu\b[^>]*\bcanManageAccess=\{canManageAccess\}[^>]*\bcanManageCatalog=\{!regional\}/,'Desktop controls must preserve regional catalog restrictions');
assert.match(header,/<HubNavigation\b[^>]*\bregional=\{regional\}/,'Shared navigation must receive the same regional scope');
assert.match(navigation,/<AdminMenuLinks\b[^>]*\bcanManageAccess=\{canManageAccess\}[^>]*\bcanManageCatalog=\{!regional\}/,'Mobile controls must preserve regional catalog restrictions');
for(const path of ['/imoveis','/servicos-laudos','/hoje','/ocupacao','/ordens','/limpeza']) assert(hub.includes('href="'+path+'"'), 'Shortcut or operational route missing: '+path);
assert(hub.includes('Escolha o imóvel e abra Mobília'), 'Inventory route must clearly explain property selection');
assert(hub.includes('aria-label="Atalhos de imóveis e vistorias"'));
assert(hub.includes('aria-labelledby="hub-routine-title"'));
assert(hub.includes('<h1>Visão Executiva</h1>'));
assert(hub.indexOf('<HubFilters')<hub.indexOf('aria-labelledby="hub-attention-title"'));
assert(hub.indexOf('aria-labelledby="hub-attention-title"')<hub.indexOf('aria-label="Resumo da operação"'));
assert(hub.indexOf('<HubCharts')<hub.indexOf('hub-primary-shortcuts'),'Charts before shortcuts');
assert(hub.includes("data?.attention?.overdue??'—'"),'Unavailable overdue must not be guessed');
assert(hub.includes("item.owner||'Não informado'"));
assert(hub.includes("!item.due?'Não informado'"));
assert(!hub.includes('A CONCILIAR'));
assert(hub.includes('data.occupancy.unknown_properties'));

const css=postcss.parse(fs.readFileSync('app/hub-overview-home.css','utf8'));
css.walkRules(rule=>{for(const selector of rule.selectors){assert(selector.includes('.hub-overview-home'),'Unscoped selector: '+selector);}});
for(const file of ['app/page.tsx','app/public-home.tsx','app/public-home.module.css','app/hub.css','app/hub-theme.css','app/theme.css']){
 assert.equal(normalizeEol(fs.readFileSync(file,'utf8')),normalizeEol(cp.execFileSync('git',['show','HEAD:'+file],{encoding:'utf8'})),file+' must remain untouched');
}
assert.match(css.toString(),/max-width:760px/);
assert.match(css.toString(),/data-theme=dark/);
assert.match(css.toString(),/prefers-reduced-motion/);
assert.match(css.toString(),/@media print/);
console.log('Overview scope passed: data behavior, real metrics and existing components preserved; new routes explicit; CSS scoped; shared theme and public home untouched.');
