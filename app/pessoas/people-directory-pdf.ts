/** Local-only export of an explicit visible-row snapshot. No API or storage access. */
import {personNumber} from '../../lib/person-number';
import {uppercasePersonText} from '../../lib/person-text';
import {personCityKey,personClientKey,personCenterKey,type FilterablePerson,type PeopleFilters,type PersonSupervisor} from '../../lib/people-filters';
import type {PDFFont} from 'pdf-lib';
export type DirectoryPdfSnapshot={rows:{number:string;name:string;job:string}[];filters:string[];generatedAt:string};
export function directoryPdfSnapshot(rows:FilterablePerson[],filters:PeopleFilters,search:string,supervisors:PersonSupervisor[],regional=false,now=new Date()):DirectoryPdfSnapshot{
 const special=(key:string,empty:string)=>key==='__unavailable__'?'Vínculo indisponível neste acesso':empty;
 const city=rows.find(p=>personCityKey(p)===filters.city);
 return {rows:rows.map(p=>({number:personNumber(p.control_number)||'Pendente',name:uppercasePersonText(p.display_name),job:uppercasePersonText(p.job_title)||'Função não informada'})),filters:[
  `Busca: ${search.trim().length>200?search.trim().slice(0,200)+'… (texto de busca abreviado)':search.trim()||'Sem busca'}`,
  `Estado: ${regional?'PA (acesso regional)':filters.state==='__none__'?'UF a confirmar':filters.state||'Todos'}`,
  `Cidade: ${!filters.city?'Todas':city?.city?uppercasePersonText(city.city)+(city.state_code?' / '+city.state_code:''):'Cidade não informada'}`,
  `Supervisor: ${!filters.supervisor?'Todos':supervisors.find(s=>s.ref===filters.supervisor)?.display_name||special(filters.supervisor,'Sem supervisor')}`,
  `Empresa: ${!filters.client?'Todas':rows.find(p=>personClientKey(p)===filters.client)?.client?.name||special(filters.client,'Sem empresa')}`,
  `Centro de custo / obra: ${!filters.center?'Todos':rows.find(p=>personCenterKey(p)===filters.center)?.cost_center?.name||special(filters.center,'Sem centro de custo')}`,
 ],generatedAt:new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Belem'}).format(now)+' · Belém (UTC-3)'};
}
function safe(text:string,font:PDFFont){return Array.from(text.normalize('NFC').replace(/\s+/g,' ')).map(c=>{try{font.encodeText(c);return c;}catch{return '?';}}).join('');}
function wrap(text:string,font:PDFFont,size:number,width:number){const lines:string[]=[];let line='';for(const word of safe(text,font).split(' ')){for(const char of (line?' ':'')+word){if(font.widthOfTextAtSize(line+char,size)>width&&line){lines.push(line.trim());line='';}line+=char;}}if(line.trim())lines.push(line.trim());return lines.length?lines:[''];}
export async function buildDirectoryPdf(snapshot:DirectoryPdfSnapshot){
 if(!snapshot.rows.length)throw Error('Nenhum colaborador neste filtro.');
 const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 doc.setTitle('Colaboradores ativos · Mobíliza');doc.setAuthor('Mobíliza Facilities');
 const orange=rgb(.89,.35,.07),ink=rgb(.13,.18,.22),muted=rgb(.39,.44,.48),pale=rgb(.97,.97,.97);
 const pages:ReturnType<typeof doc.addPage>[]=[];let page!:ReturnType<typeof doc.addPage>,y=0;
 const draw=(t:string,x:number,yy:number,size=10,b=false,color=ink)=>page.drawText(safe(t,b?bold:font),{x,y:yy,size,font:b?bold:font,color});
 function addPage(){page=doc.addPage([841.89,595.28]);pages.push(page);page.drawRectangle({x:36,y:550,width:770,height:3,color:orange});draw('MOBÍLIZA FACILITIES',36,565,12,true,orange);draw('Colaboradores ativos',36,523,20,true);draw(`${snapshot.rows.length} colaborador(es) · ${snapshot.generatedAt}`,36,504,9,false,muted);y=480;}
 function tableHeader(){page.drawRectangle({x:36,y:y-6,width:770,height:25,color:ink});draw('Nº',44,y+2,10,true,rgb(1,1,1));draw('NOME',124,y+2,10,true,rgb(1,1,1));draw('FUNÇÃO',544,y+2,10,true,rgb(1,1,1));y-=27;}
 addPage();
 for(const filter of snapshot.filters){for(const line of wrap(filter,font,9,752)){if(y<80){addPage();}draw(line,44,y,9,false,muted);y-=13;}}
 y-=13;if(y<110)addPage();tableHeader();
 for(const [index,row] of snapshot.rows.entries()){
  const cells=[wrap(row.number,font,10,66),wrap(row.name,font,10,402),wrap(row.job,font,10,250)];
  const lines=Math.max(...cells.map(c=>c.length));
  for(let offset=0;offset<lines;){if(y<80){addPage();tableHeader();}
   const count=Math.min(lines-offset,Math.max(1,Math.floor((y-62)/14))),height=count*14+12;
   if(index%2===0)page.drawRectangle({x:36,y:y-height+9,width:770,height,color:pale});
   for(let i=0;i<count;i++)for(let c=0;c<3;c++)if(cells[c][offset+i])draw(cells[c][offset+i],[44,124,544][c],y-i*14,10,c===1);
   y-=height;offset+=count;
  }
 }
 for(const [i,p] of pages.entries()){page=p;draw('Somente o resultado filtrado na geração · Sem documentos, contatos ou fotos',36,30,8,false,muted);draw(`${i+1} / ${pages.length}`,760,30,8,false,muted);}
 return {bytes:await doc.save(),filename:'mobiliza-colaboradores-filtrados.pdf',pageCount:pages.length};
}
