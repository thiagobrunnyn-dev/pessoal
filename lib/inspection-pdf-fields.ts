/** Deterministic suggestions only. PDF text is untrusted; never execute or store full text. */
export type PdfTechnicalPreview={fields:{code:string;date:string;type:string;unit:string;address:string};items:{environment:string;name:string;quantity:number|null;condition:string;note:string;page:number}[];warnings:string[];pagesWithText:number;totalPages:number};
export type PdfTextPage={page:number;text:string};
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const sensitive=/\b(?:cpf|cnpj|identidade|rg|assinatur\w*|signatari\w*|locador\w*|locatari\w*|proprietari\w*|fiador\w*|testemunh\w*|token|senha|password|secret|authorization|bearer|api.?key|codigo\s+de\s+acesso|autenticacao)\b/i;
const secretValue=/(?:https?:\/\/|www\.|mailto:|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b\d{3}[.\s-]?\d{3}[.\s-]?\d{3}[-\s]?\d{2}\b|\b\d{2}[.\s-]?\d{3}[.\s-]?\d{3}[\/\s-]?\d{4}[-\s]?\d{2}\b|\b[A-Za-z0-9_=-]{48,}\b|\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b)/i;
/** Shared defensive validation for user-confirmed text; do not use as proof of PDF origin. */
export function isSafePdfTechnicalText(value:string){return typeof value==='string'&&!sensitive.test(normalize(value))&&!secretValue.test(value)&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);}
const clean=(value:string,max:number)=>{const v=value.replace(/\s+/g,' ').trim();return v.length<=max&&isSafePdfTechnicalText(v)?v:'';};
const empty=():PdfTechnicalPreview=>({fields:{code:'',date:'',type:'',unit:'',address:''},items:[],warnings:[],pagesWithText:0,totalPages:0});
function date(value:string){let raw=value.trim(),m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);if(m)raw=`${m[3]}-${m[2]}-${m[1]}`;if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)||!Number.isFinite(Date.parse(raw+'T12:00:00Z'))||new Date(raw+'T12:00:00Z').toISOString().slice(0,10)!==raw)return '';return raw;}
/** Strict labelled fields are proposed; ambiguous, scanned or unknown layouts are NOT guessed. */
export function parseInspectionPdfPages(pages:PdfTextPage[]):PdfTechnicalPreview{
 if(!Array.isArray(pages)||pages.length<1||pages.length>80||pages.some((p,i)=>p.page!==i+1||typeof p.text!=='string'||p.text.length>120000)||pages.reduce((n,p)=>n+p.text.length,0)>400000)throw new Error('Texto do PDF acima do limite de leitura.');
 const out=empty();out.totalPages=pages.length;const warnings=new Set<string>(),conflicts=new Set<string>(),quantityConflicts=new Set<PdfTechnicalPreview['items'][number]>();let skipped=0,environment='',roomNumber='',numberedSection=false,current:PdfTechnicalPreview['items'][number]|null=null,excluded=false;
 const set=(key:keyof PdfTechnicalPreview['fields'],value:string)=>{if(!value||conflicts.has(key))return;if(out.fields[key]&&out.fields[key]!==value){out.fields[key]='';conflicts.add(key);warnings.add('Há campos divergentes no PDF. Confira os dados no original.');}else out.fields[key]=value;};
 let addressParts:string[]=[];
 const flushAddress=()=>{if(addressParts.length){const value=clean(addressParts.join(' '),300);if(value)set('address',value);else warnings.add('Endereço não foi extraído com segurança. Confira o original.');addressParts=[];}};
 const street=/^(?:rua|r\.|avenida|av\.|travessa|tv\.|alameda|rodovia|estrada|pra[cç]a|beco|loteamento|quadra)\s+/i;
 const addressStop=/^(?:area|mobiliado|tipo|vistoriador|locador|locatario|proprietario|fiador|testemunha|fotos|total de fotos|contestacoes|ambientes|data|codigo|imovel|unidade|apartamento|assinatura|signatario|partes|rubrica|pagina|gerado|esta pagina)\b|^[\p{L} ]{1,50}\s*:/u;
 for(const page of pages){
 if(page.text.trim())out.pagesWithText++;
 for(const rawLine of page.text.split(/\r?\n/)){
 const line=rawLine.replace(/\s+/g,' ').trim();if(!line)continue;const norm=normalize(line);
 if(addressParts.length){
  const canContinue=addressParts.length<3&&!addressStop.test(norm)&&isSafePdfTechnicalText(line)&&line.length<=180&&(/^(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/i.test(line)||/[,/-]$/.test(addressParts[addressParts.length-1]));
  if(canContinue){addressParts.push(line);continue;}flushAddress();
 }
 if(/^(?:ksi\s+vistorias|rubrica|pagina\s+\d|page\s+\d|\d+\s*\/\s*\d+|impress[ao]o|emitido em|gerado (?:em|por)|esta pagina e parte integrante)\b/.test(norm)){continue;}
 if(/^ambientes(?:\s+vistoriados)?[:\s]*$/.test(norm)){numberedSection=true;excluded=false;current=null;continue;}
 // Party/signature sections are never indexed. Resume only at an explicit technical heading.
 if(/^(?:assinatur\w*|signatari\w*|partes(?: envolvidas)?|dados (?:do|da|dos|das) (?:locador|locatario|proprietario|fiador|testemunha))\b/.test(norm)){excluded=true;current=null;skipped++;continue;}
 const technicalHeading=/^(?:ambiente|comodo|item|movel|mobilia|equipamento|endereco(?: do imovel)?|imovel|unidade|apartamento|apto|codigo(?: da vistoria)?|vistoria(?: n[ºo.]*)?|data(?: da vistoria)?|tipo(?: de vistoria)?)\s*[:–—-]/.test(norm);
 if(excluded&&!technicalHeading)continue;if(technicalHeading)excluded=false;
 if(!isSafePdfTechnicalText(line)){skipped++;current=null;continue;}
 let m:RegExpExecArray|null;
 if(!numberedSection&&(m=/^(endere[cç]o(?:\s+do\s+im[oó]vel)?|im[oó]vel)(?=\s|[:–—-])\s*(?:[:–—-]\s*)?(.+)$/i.exec(line))){const value=clean(m[2],300);if(value&&(normalize(m[1]).startsWith('endereco')||street.test(value))){addressParts=[value];current=null;continue;}}
 if((m=/^(?:laudo de )?vistoria de (entrada|sa[ií]da)$/i.exec(line))){set('type',clean('Vistoria de '+m[1],100));continue;}
 if(numberedSection&&(m=/^(\d{1,3})\.(\d{1,3})[.)]?\s+(.+)$/i.exec(line))){
 const match=/^(.*?)(?:\s+(APROVADO|REPROVADO|N[ÃA]O APROVADO|REGULAR|BOM|RUIM))?$/i.exec(m[3])!;const name=clean(match[1],160);current=null;
 if(!environment||m[1]!==roomNumber||!name){warnings.add('Há itens sem ambiente claramente identificado. Eles não foram propostos para inventário.');continue;}
 if(out.items.length>=200){warnings.add('Somente os primeiros 200 itens foram propostos. Confira os demais no PDF original.');current=null;continue;}current={environment,name,quantity:null,condition:clean(match[2]||'',200),note:'',page:page.page};out.items.push(current);continue;
 }
 if(numberedSection&&(m=/^(\d{1,3})[.)]?\s+([^\d].{1,159})$/.exec(line))){environment=clean(m[2],160);roomNumber=m[1];current=null;continue;}
 if((m=/^(?:c[oó]digo(?:\s+da\s+vistoria)?|vistoria\s*(?:n[ºo.]*)?)\s*[:–—-]\s*(\d{1,10})\s*$/i.exec(line))){set('code',/^[1-9]\d{0,9}$/.test(m[1])?m[1]:'');continue;}
 if((m=/^data\s+(?:da\s+)?vistoria\s*(?:[:–—-]\s*)?(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/i.exec(line))){set('date',date(m[1]));continue;}
 if((m=/^tipo(?:\s+(?:de\s+)?vistoria)?\s*[:–—-]\s*(.+)$/i.exec(line))){const value=clean(m[1],100);if(value)set('type',value);continue;}
 if((m=/^(?:im[oó]vel|unidade|apartamento|apto\.?)\s*[:–—-]\s*(.+)$/i.exec(line))){set('unit',clean(m[1],200));continue;}
 if((m=/^endere[cç]o(?:\s+do\s+im[oó]vel)?\s*[:–—-]\s*(.+)$/i.exec(line))){set('address',clean(m[1],300));continue;}
 if((m=/^(?:ambiente|c[oô]modo)\s*[:–—-]\s*(.+)$/i.exec(line))){environment=clean(m[1],160);current=null;continue;}
 if((m=/^(?:item|m[oó]vel|mob[ií]lia|equipamento)\s*[:–—-]\s*(.+)$/i.exec(line))){
 const segments=m[1].split(/\s*\|\s*/),name=clean(segments.shift()||'',160);current=null;if(!name||!environment){warnings.add('Há itens sem ambiente claramente identificado. Eles não foram propostos para inventário.');continue;}
 if(out.items.length>=200){warnings.add('Somente os primeiros 200 itens foram propostos. Confira os demais no PDF original.');current=null;continue;}current={environment,name,quantity:null,condition:'',note:'',page:page.page};out.items.push(current);
 for(const segment of segments)apply(segment,current);continue;
 }
 if(current){const applied=apply(line,current);if(!applied&&numberedSection&&current.note.length+line.length+1<=1000){const note=clean(current.note?current.note+' '+line:line,1000);if(note)current.note=note;}}
 }
 flushAddress();
 }
 function apply(line:string,item:PdfTechnicalPreview['items'][number]){
 let m:RegExpExecArray|null;if((m=/^(?:quantidade|qtd\.?)\s*[:–—-]\s*(\d{1,5})\s*(?:un(?:id(?:ades?)?)?\.?)?(?:\.\s+(.+))?$/i.exec(line))){const n=Number(m[1]);if(n>=0&&n<=10000&&!quantityConflicts.has(item)){if(item.quantity!==null&&item.quantity!==n){item.quantity=null;quantityConflicts.add(item);warnings.add('Quantidade divergente em um item. Confira manualmente.');}else item.quantity=n;}if(m[2]){const note=clean(m[2],1000);if(note)item.note=note;}return true;}
 if((m=/^(?:estado(?:\s+de\s+conserva[cç][aã]o)?|condi[cç][aã]o)\s*[:–—-]\s*(.+)$/i.exec(line))){item.condition=clean(m[1],200);return true;}
 if((m=/^(?:observa[cç][oõ]es?|obs\.?)\s*[:–—-]\s*(.+)$/i.exec(line))){item.note=clean(m[1],1000);return true;}return false;
 }
 if(skipped)warnings.add('Linhas pessoais, assinaturas, documentos ou links foram excluídos da leitura estruturada.');
 if(out.pagesWithText===0)warnings.add('PDF sem texto legível. Não há OCR automático; confira o original e preencha somente o que conseguir verificar.');
 else if(out.pagesWithText<out.totalPages)warnings.add('Algumas páginas não têm texto legível. A leitura pode estar incompleta.');
 if(!Object.values(out.fields).some(Boolean)&&!out.items.length&&out.pagesWithText)warnings.add('O layout não apresentou rótulos técnicos reconhecidos. Nenhum dado foi inferido.');
 warnings.add('Sugestões de leitura local, não autenticadas. Confira todos os campos no PDF antes de salvar.');out.warnings=[...warnings].slice(0,20).map(w=>w.slice(0,300));return out;
}
