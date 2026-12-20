import type { PdfTextPage } from './inspection-pdf-fields';
import type { PropertyServiceKind } from './property-services-model';

export type ReportField='service_kind'|'performed_on'|'due_on'|'responsible'|'certificate_number'|'area';
type Suggestions=Partial<Record<ReportField,{value:string;page:number}>>;
export type ReportPreview={fields:Suggestions;conflicts:ReportField[];site?:{value:string;page:number};siteConflict?:boolean;hasText:boolean};
const labels={
 service_kind:/^(?:tipo de servi[cç]os?|descri[cç][aã]o dos servi[cç]os|servi[cç]os?(?: (?:realizados?|executados?|prestados?))?)\b/i,
 performed_on:/^(?:data (?:de|da|do) (?:servi[cç]o|realiza[cç][aã]o|execu[cç][aã]o|aplica[cç][aã]o|higieniza[cç][aã]o|limpeza)(?: do servi[cç]o)?|realiza[cç][aã]o|execu[cç][aã]o|(?:realizado|executado) em)/i,
 due_on:/^(?:pr[oó]ximo vencimento|data (?:de|do) vencimento|vencimento|validade at[eé]|v[aá]lido at[eé])(?: em)?/i,
 responsible:/^(?:empresa (?:prestadora|executora|respons[aá]vel)(?: de servi[cç]os)?|prestador(?:a)?(?: de servi[cç]os)?|respons[aá]vel t[eé]cnico)/i,
 certificate_number:/^(?:certificado|ordem de servi[cç]o|o\.?\s*s\.?)(?:\s+(?:externa|n[uú]mero|n\s*[º°o.]|n\s*°))?/i,
 area:/^(?:[aá]rea\s*\/\s*reservat[oó]rio|[aá]rea (?:atendida|tratada)|reservat[oó]rio(?: atendido)?)/i,
 site:/^(?:endere[cç]o (?:do im[oó]vel|do local|de execu[cç][aã]o)|local (?:de execu[cç][aã]o|atendido|do servi[cç]o))/i
};
const fold=(x:string)=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const reportLines=(text:string)=>text.normalize('NFC').split(/\r?\n/).map(x=>x.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim()).filter(Boolean);
const serviceText=(text:string)=>fold(text).replace(/[‐‑‒–—]/g,'-');
const waterTank=/\b(?:limpeza|higienizacao|desinfeccao|lavagem)\b.{0,45}\b(?:caixas?[\s-]+d(?:e\s+|[’'‘\s:-]*)agua|reservatorios?(?: de agua)?|cisternas?)\b/;
const licence=(text:string)=>/\b(?:licenca|licenciamento|alvara|atestado sanitario|registro)\b/.test(fold(text));
const licenceDate=(lines:string[],index:number)=>licence(lines[index])||index>0&&licence(lines[index-1])&&!labels.performed_on.test(lines[index]);
const months='janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const dateText=(text:string)=>text.trim().replace(/(\d)\s*([/.-])\s*(?=\d)/g,'$1$2').replace(/([/.-]\d)\s+(\d[/.-])/g,'$1$2')
 .replace(/\b(\d{1,2}) de ([a-z]+) de (\d{4})\b/g,(raw,day,month,year)=>months.includes(month)?day+'/'+(months.indexOf(month)+1)+'/'+year:raw);
function kinds(s:string):PropertyServiceKind[]{
 const t=serviceText(s);const out:PropertyServiceKind[]=[];
 if(/\b(?:dedetizacao|desinsetizacao|desratizacao|descupinizacao|controle (?:integrado )?de (?:vetores e )?pragas)\b/.test(t))out.push('pest_control');
 if(waterTank.test(t))out.push('water_tank');
 return out;
}
function date(s:string){
 const value=dateText(fold(s)).replace(/^\(\s*(.*?)\s*\)$/,'$1');
 const a=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(value),b=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
 if(!a&&!b)return '';const [y,m,d]=a?[+a[3],+a[2],+a[1]]:[+b![1],+b![2],+b![3]];
 if(y<1900||y>2199)return '';const dt=new Date(Date.UTC(y,m-1,d));if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return '';
 return dt.toISOString().slice(0,10);
}
const bounded=(s:string,n:number)=>s.length>0&&s.length<=n?s:'';
function parseLabelledReport(pages:PdfTextPage[]):ReportPreview{
 type Key=keyof typeof labels;
 const hits:Partial<Record<Key,Map<string,{value:string;page:number}>>>={};
 const technicians=new Map<string,{value:string;page:number}>();
 const add=(key:Key,value:string,page:number)=>{if(!value)return;const m=hits[key]??=new Map();const norm=fold(value);if(!m.has(norm))m.set(norm,{value,page});};
 let hasText=false;
 for(const {page,text} of pages){
  const lines=reportLines(text);
  if(lines.join('').length>8)hasText=true;
  for(const [index,line] of lines.entries()){
   if(line.length>260)continue;
   if(/^(?:certificado|laudo|comprovante)\s+(?:de\s+)?/i.test(line)&&!line.includes(':')&&!/\b(?:potabilidade|an[aá]lise)\b/i.test(line))for(const k of kinds(line))add('service_kind',k,page);
   for(const [raw,pattern] of Object.entries(labels)){
    const key=raw as Key,match=pattern.exec(line);if(!match)continue;
    const rest=line.slice(match[0].length).trim();
    const following=lines[index+1]||'';
    const separator=/^(?:[:–—]|-\s|#)/.test(rest),isDate=key==='performed_on'||key==='due_on';
    const providerOnNextLine=key==='responsible'&&!rest&&/^(?:prestador|empresa prestadora)/i.test(line);
    if(!separator&&!providerOnNextLine&&!(isDate&&date(rest||following)))continue;
    const remainder=separator?rest.replace(/^(?:[:–—#]|-\s)\s*/,'').trim():rest;
    const value=remainder||(!Object.values(labels).some(re=>re.test(following))?following:'');
    // Ignore merged columns or lines that also contain another labeled field.
    if(value.includes(':'))continue;
    if(key==='service_kind'){for(const k of kinds(value))add(key,k,page);continue;}
    if(key==='performed_on'||key==='due_on'){if(!licenceDate(lines,index))add(key,date(value),page);continue;}
    if(key==='certificate_number'){
     if(/^[\p{L}\d][\p{L}\d./_\- ]{0,99}$/u.test(value)&&/\d/.test(value)&&!date(value)&&!/\b(?:data|validade|vencimento)\b/i.test(value))add(key,value,page);
     continue;
    }
    if(key==='responsible'){
     if(!/\p{L}/u.test(value)||value.length>180)continue;
     if(fold(match[0])==='responsavel tecnico'){technicians.set(fold(value),{value,page});continue;}
    }
    add(key,bounded(value,key==='responsible'?180:200),page);
   }
  }
 }
 if(!hits.responsible&&technicians.size)hits.responsible=technicians;
 const fields:Suggestions={},conflicts:ReportField[]=[];
 for(const key of Object.keys(labels) as Key[]){if(key==='site')continue;const m=hits[key];if(m?.size===1)fields[key]=m.values().next().value;else if(m&&m.size>1)conflicts.push(key);}
 const site=hits.site?.size===1?hits.site.values().next().value:undefined;
 return {fields,conflicts,site,hasText,...((hits.site?.size??0)>1?{siteConflict:true}:{})};
}

/** PDF text and photo OCR use the same layout rules; different pages never erase conflicts. */
export function parseServiceReport(pages:PdfTextPage[]):ReportPreview{
 return combineReports(pages.map(({page,text})=>parsePhotoServiceReport(text,page)));
}
export function combineReports(reports:ReportPreview[]):ReportPreview{
 const fields:Suggestions={},conflicts=new Set<ReportField>(),sites=new Map<string,{value:string;page:number}>();
 for(const report of reports){
  for(const key of report.conflicts){conflicts.add(key);delete fields[key];}
  for(const [key,field]of Object.entries(report.fields) as [ReportField,{value:string;page:number}][]){
   if(conflicts.has(key))continue;
   if(fields[key]&&fold(fields[key]!.value)!==fold(field.value)){delete fields[key];conflicts.add(key);}
   else fields[key]??=field;
  }
  if(report.site&&!sites.has(fold(report.site.value)))sites.set(fold(report.site.value),report.site);
 }
 const siteConflict=sites.size>1||reports.some(report=>report.siteConflict);
 if(siteConflict)return {fields:{},conflicts:[...conflicts],siteConflict:true,hasText:true};
 return {fields,conflicts:Object.keys(labels).filter(key=>conflicts.has(key as ReportField)) as ReportField[],site:sites.size===1?[...sites.values()][0]:undefined,hasText:reports.some(report=>report.hasText)};
}

export function proposeServiceFields(preview:ReportPreview,values:Readonly<Record<string,unknown>>,today:string){
 const proposed:Partial<Record<ReportField,string>>={},review:ReportField[]=[...preview.conflicts];
 const kind=preview.fields.service_kind?.value;
 if(preview.siteConflict)return {proposed,review,blocked:true};
 const order=preview.fields.certificate_number?.value;
 if(order&&typeof values.certificate_number==='string'&&values.certificate_number.trim()&&fold(values.certificate_number.trim())!==fold(order)){
  return {proposed,review:[...new Set<ReportField>([...review,'certificate_number'])],blocked:true};
 }
 if(!kind&&!review.includes('service_kind'))return {proposed,review,blocked:false};
 if(review.includes('certificate_number'))return {proposed,review,blocked:true};
 if(review.includes('service_kind')||kind&&values.service_kind&&kind!==values.service_kind)return {proposed,review:[...new Set<ReportField>([...review,'service_kind'])],blocked:true};
 const ordered:ReportField[]=['service_kind','performed_on','due_on','responsible','certificate_number','area'];
 for(const field of ordered){
  const value=preview.fields[field]?.value;if(!value)continue;
  if(values[field]&&values[field]!==value){review.push(field);continue;}
  if(field==='responsible'&&values.provider_id&&!values.responsible){review.push(field);continue;}
  if(field==='performed_on'&&(value>today||typeof values.due_on==='string'&&values.due_on&&value>values.due_on)){review.push(field);continue;}
  const performed=proposed.performed_on||values.performed_on;
  if(field==='due_on'&&review.includes('performed_on'))continue;
  if(field==='due_on'&&typeof performed==='string'&&performed&&value<performed){review.push(field);continue;}
  if(!values[field])proposed[field]=value;
 }
 return {proposed,review:[...new Set(review)],blocked:false};
}

/** Photos can contain side-by-side labels and company licence dates in the footer.
 * Only explicit service-context dates are proposed; warranty duration is not a date. */
export function parsePhotoServiceReport(text:string,photo:number):ReportPreview{
 const preview=parseLabelledReport([{page:photo,text}]);
 const lines=reportLines(text);
 // A rejected/cancelled visit, quotation or scheduled job is not proof of
 // execution. Preserve the attachment, but require manual review of the form.
 const notPerformed=/\b(?:nao (?:foi |foram )?(?:executad|realizad|efetuad|concluid)[oa]s?|cancelad[oa]s?|servico(?:s)? (?:agendado|programado|pendente)s?|sem execucao)\b/;
 if(lines.some(line=>notPerformed.test(fold(line))||/^(?:orcamento|proposta comercial)\b/.test(fold(line))))
  return {fields:{},conflicts:['service_kind'],hasText:true};
 const collect:Partial<Record<ReportField,Set<string>>>={};
 const add=(field:ReportField,value:string)=>{if(value)(collect[field]??=new Set()).add(value);};
 const datePattern='(\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4}|\\d{4}-\\d{2}-\\d{2})(?![\\w/.-])';
 const performedLabel='(?:data (?:dos?|de|da) (?:servicos?|execucao|realizacao|aplicacao|higienizacao|limpeza|atendimento)(?: dos? servicos?)?|realizacao|execucao|(?:realizado|executado) em)';
 const dueLabel='(?:proximo vencimento|data (?:de|do) vencimento|vencimento|validade(?: ate)?|valid[oa]s? ate)(?: em)?';
 const columns=new RegExp('^((?:n[º°o.]? da )?o\\.?\\s*s\\.? )?'+performedLabel+' '+dueLabel+'$');
 const exec=new RegExp('\\b'+performedLabel+'\\s*[:–—-]?\\s*\\(?\\s*'+datePattern,'i');
 const end=new RegExp('\\b'+dueLabel+'\\s*[:–—-]?\\s*\\(?\\s*'+datePattern,'i');
 const order=/\b(?:ordem de servicos?|o\s*\.?\s*s\s*\.?|certificado(?=\s+n))\s*(?:\[\s*)?(?:n(?:[º°o.]|umero)?\s*)?[:#–—-]?\s*(?:[\[(]\s*)?([a-z]*[0-9][a-z0-9./_-]{2,40})(?=\s|[\])]|$)/i;
 const photoDates=(s:string)=>dateText(fold(s));
 let firstOrder=-1;
 for(const [i,line] of lines.entries()){
  if(line.length>260)continue;
  const norm=photoDates(line), next=photoDates(lines[i+1]||'');
  const orderLine=/^(?:ordem de servico|o\s*\.?\s*s\s*\.?)\s*(?:n(?:[º°o.]|umero)?)?\s*:?$/.test(norm)&&/^\d{3,20}$/.test(next)?norm+' '+next:norm;
  for(const docOrder of orderLine.matchAll(new RegExp(order.source,'gi'))){
   if(date(docOrder[1]))continue;
   if(firstOrder<0)firstOrder=i;
   add('certificate_number',docOrder[1].toUpperCase());
  }
  if(!licenceDate(lines,i)){
   // Only pair columns when their headings and the entire row agree.
   const header=columns.exec(norm.replace(/\s*\|\s*/g,' '));
   if(header){
    const row=next.replace(/\s*\|\s*/g,' ').split(' ');
    const os=header[1]?row.shift():undefined;
    if(row.length===2&&(!header[1]||os&&/^\d{3,20}$/.test(os))&&date(row[0])&&date(row[1])){
     if(os){if(firstOrder<0)firstOrder=i;add('certificate_number',os);}
     add('performed_on',date(row[0]));add('due_on',date(row[1]));
    }
   }
   for(const performed of norm.matchAll(new RegExp(exec.source,'gi')))add('performed_on',date(performed[1]));
   const nextPerformed=new RegExp('\\b'+performedLabel+'\\s*[:–—-]?\\s*$','i').test(norm)?new RegExp('^\\(?\\s*'+datePattern+'\\s*\\)?$').exec(next):null;
   if(nextPerformed)add('performed_on',date(nextPerformed[1]));
  }
  // Footer dates for unrelated permits and licences are not service expiries.
  if(!licenceDate(lines,i)){
   const sameLine=[...norm.matchAll(new RegExp(end.source,'gi'))];
   const nextLine=new RegExp('\\b'+dueLabel+'\\s*[:–—-]?\\s*$','i').test(norm)?new RegExp('^\\(?\\s*'+datePattern+'\\s*\\)?$').exec(next):null;
   for(const match of sameLine)add('due_on',date(match[1]));if(nextLine)add('due_on',date(nextLine[1]));
  }
  // A water-tank operation must appear as work performed, not as a provider's speciality.
  const work=/^(?:caixas?|reservatorios?|cisternas?)\b/.test(next)?line+' '+lines[i+1]:line;
  if(waterTank.test(serviceText(work))&&!/^(?:empresa|prestador|(?:somos )?especializad|atividade economica|recomendac|observac|orientac|proposta|orcamento)/.test(norm))add('service_kind','water_tank');
  if(/^(?:dedetizacao|desinsetizacao|desratizacao|descupinizacao|controle de (?:vetores e )?pragas)\b/.test(norm)
   &&(/\b(?:vencimento|validade|garantia)\b/.test(norm)||i>0&&/^(?:descricao dos servicos|servicos executados|servicos realizados)\b/.test(photoDates(lines[i-1]))))add('service_kind','pest_control');
 }
 // The target address is the labelled address next to the service order, not the top company address.
 if(!preview.site&&!preview.siteConflict&&firstOrder>=0){
  const customer=lines.slice(0,firstOrder).findLastIndex(line=>/^(?:cliente\b|tomador\b|identificacao do tomador\b|dados do atendimento\b|certificado$)/.test(fold(line)));
  const address=lines.slice(Math.max(0,firstOrder-4,customer+1),firstOrder).map(line=>/^endere[cç]o\s*:\s*(.{8,200})$/i.exec(line)).filter(Boolean);
  if(customer>=0&&address.length===1)preview.site={value:address[0]![1],page:photo};
  if(customer>=0&&address.length>1)preview.siteConflict=true;
 }
 // Recognise the issuer's printed trade name only when separately corroborated in this layout.
 const header=fold(lines.slice(0,12).join('\n'));
 const certificateLayout=firstOrder>=0&&/\bcertificado de garantia\b/.test(header)&&(collect.service_kind?.size||preview.fields.service_kind);
 if(!preview.fields.responsible&&certificateLayout){
  for(const [i,line] of lines.slice(0,Math.min(firstOrder,12)).entries()){
   const brand=/^([\p{L}][\p{L}0-9]{3,35})((?:\s+[a-z0-9]{1,2}){0,2})$/iu.exec(line);
   if(!brand)continue;
   const tagline='controle de vetores e pragas',after=fold(lines[i+1]||'');
   const adjacent=after.includes(tagline);
   if(!adjacent&&(after.length>5||!fold(lines[i+2]||'').includes(tagline)))continue;
   const name=brand[1];
   if(/^(cliente|emissor|certificado|servicos|tomador|empresa|garantia)$/.test(fold(name)))continue;
   // Noise next to the logo is only accepted with corroborating domain text.
   if((brand[2]||!adjacent)&&!fold(text).replace(/\s*\.\s*/g,'.').includes(fold(name)+'.com'))continue;
   add('responsible',name===name.toUpperCase()?name[0]+name.slice(1).toLowerCase():name);
  }
 }
 // The scan may lose the word "Cliente" under the issuer's banner. Only
 // trust this particular customer block immediately before the order when the
 // issuer, customer name and tax-id label are independently identifiable.
 if(!preview.site&&!preview.siteConflict&&certificateLayout&&firstOrder>=3&&collect.responsible?.size===1){
  const customer=fold(lines[firstOrder-3]),tax=fold(lines[firstOrder-2]);
  const address=/^endere[cç]o\s*:\s*(.{8,200})$/i.exec(lines[firstOrder-1]);
  if(address&&/^mobiliza facilities\b/.test(customer)&&/^cnpj\b/.test(tax)&&tax.replace(/\D/g,'').length===14
    &&[...collect.responsible].every(name=>!customer.includes(fold(name))))
   preview.site={value:address[1],page:photo};
 }
 for(const [key,values] of Object.entries(collect) as [ReportField,Set<string>][]){
  const old=preview.fields[key];if(old)values.add(old.value);
  if(values.size>1||preview.conflicts.includes(key)){delete preview.fields[key];if(!preview.conflicts.includes(key))preview.conflicts.push(key);}
  else if(values.size===1)preview.fields[key]={value:[...values][0],page:photo};
 }
 return preview;
}

export function selectPhotoServiceReport(photos:ReportPreview[]):ReportPreview{
 if(photos.some(photo=>photo.siteConflict))return {fields:{},conflicts:[],siteConflict:true,hasText:true};
 const docs=photos.filter(p=>p.fields.service_kind||p.conflicts.includes('service_kind')||p.fields.certificate_number||p.conflicts.includes('certificate_number'));
 if(docs.length<2)return docs[0]||photos.find(p=>p.hasText)||{fields:{},conflicts:[],hasText:false};
 const field=(p:ReportPreview,k:ReportField)=>fold(p.fields[k]?.value||'');
 const merged=combineReports(docs);
 const sameCert=merged.fields.certificate_number&&docs.every(p=>field(p,'certificate_number'));
 const sameVisit=merged.site&&docs.every(p=>p.site&&field(p,'performed_on'));
 const conflictingSites=!merged.site&&docs.some(p=>p.site);
 if(merged.conflicts.length||conflictingSites||!sameCert&&!sameVisit)return {fields:{},conflicts:['service_kind'],hasText:true};
 if(sameCert)return merged;
 return [...docs].sort((a,b)=>Object.keys(b.fields).length-Object.keys(a.fields).length)[0];
}

type ProviderOption={id:string;name:string;scope_states?:unknown;archived_at?:unknown};
/** No fuzzy matching and no automatic registration: tie the OCR name only to a unique active option. */
export function findReportProvider(detected:string,options:ProviderOption[],regional=false):ProviderOption|undefined{
 const normalize=(name:string)=>fold(name).replace(/[^a-z0-9]+/g,' ').trim();
 const given=normalize(detected);if(given.length<4)return;
 const matches=options.filter(p=>p.id&&typeof p.name==='string'&&!p.archived_at&&(!regional||Array.isArray(p.scope_states)&&p.scope_states.includes('PA'))&&normalize(p.name)===given);
 return matches.length===1?matches[0]:undefined;
}
