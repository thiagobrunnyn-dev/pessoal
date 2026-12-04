const assert=require('node:assert/strict');
const fs=require('node:fs');
const cp=require('node:child_process');
const postcss=require('postcss');
const normalizeEol=source=>source.replace(/\r\n?/g,'\n');
const css=postcss.parse(fs.readFileSync('app/operational-pdf-skin.css','utf8'));
css.walkRules(rule=>{for(const selector of rule.selectors)assert(selector.includes('.operational-pdf-skin'),'Unscoped selector '+selector)});
assert.match(css.toString(),/data-theme=dark/);assert.match(css.toString(),/@media\(max-width:760px\)/);assert.match(css.toString(),/@media print/);
for(const path of ['app/layout.tsx','app/components/frame-layout.tsx','app/control.tsx','app/occupancy.tsx','app/components/property-furniture.tsx','app/servicos-laudos/services.tsx','app/solicitacoes/page.tsx'])assert.equal(normalizeEol(fs.readFileSync(path,'utf8')),normalizeEol(cp.execFileSync('git',['show','HEAD:'+path],{encoding:'utf8'})),path+' business behavior must remain unchanged');
// The PDF attachment widget has a separately authorized attachment-only change.
const attachments=fs.readFileSync('app/components/property-pdf-imports.tsx','utf8');assert(attachments.includes("form.set('mode','attachment_only')"));assert(!attachments.includes('extractInspectionPdf'));
const sheet=normalizeEol(fs.readFileSync('app/imoveis/[id]/page.tsx','utf8'));const original=normalizeEol(cp.execFileSync('git',['show','HEAD:app/imoveis/[id]/page.tsx'],{encoding:'utf8'}));
assert.equal(sheet.slice(0,sheet.indexOf(' return <>')),original.slice(0,original.indexOf(' return <>')),'Property access guards unchanged');
for(const id of ['dados-imovel','hospedagem','mobilia','vistorias-imovel']){assert.equal((sheet.match(new RegExp('id="'+id+'"','g'))||[]).length,1);assert(sheet.includes('href="#'+id+'"'));}
for(const component of ['PropertyLocation','PropertyFurniture','PropertyOccupancy','PropertyPdfImports','PropertyInspections','PropertyServiceSummary','GuestChannelSetting'])assert.equal((sheet.match(new RegExp('<'+component+' ','g'))||[]).length,1,component+' not duplicated');
for(const route of ['imoveis','ocupacao','servicos-laudos','solicitacoes'])assert.match(fs.readFileSync('app/'+route+'/layout.tsx','utf8'),/operational-pdf-layout/);
assert.match(fs.readFileSync('app/components/operational-pdf-layout.tsx','utf8'),/<FrameLayout>/);
console.log('PASS operational styling isolated; dark/mobile/print defined; access/data preserved; section anchors unique; widgets not duplicated.');
