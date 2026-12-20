/** Browser-local export; only operational fields from the visible roster. */
import {personNumber} from '../../lib/person-number';
import {uppercasePersonText as upper} from '../../lib/person-text';
import {groupPeopleBySector,peopleCategories,personCityKey,personClientKey,personCenterKey,personSupervisorKey,type FilterablePerson,type PeopleFilters,type PersonSupervisor} from '../../lib/people-filters';
import type {PDFFont,PDFImage} from 'pdf-lib';

type Row={number:string;name:string;job:string;place:string;supervisor:string;company:string;center:string};
export type DirectoryPdfSnapshot={rows:Row[];filters:string[];generatedAt:string};
export type DirectoryPdfImage={bytes:Uint8Array;kind:'jpeg'|'png'};
type PhotoLoader=(index:number)=>Promise<DirectoryPdfImage|null>;

export function directoryPdfSnapshot(rows:FilterablePerson[],filters:PeopleFilters,search:string,supervisors:PersonSupervisor[],regional=false,now=new Date()):DirectoryPdfSnapshot{
 const special=(key:string,empty:string)=>key==='__unavailable__'?'Vínculo indisponível neste acesso':empty;
 const city=rows.find(p=>personCityKey(p)===filters.city);
 const category=filters.category&&peopleCategories.find(option=>option.id===filters.category);
 const sector=filters.sector&&groupPeopleBySector(rows).find(group=>group.id===filters.sector);
 return {rows:rows.map(p=>({
  number:personNumber(p.control_number)||'Pendente',name:upper(p.display_name)||'Nome não informado',job:upper(p.job_title)||'Função não informada',
  place:[p.city,p.state_code].filter((x): x is string=>!!x).map(upper).join(' · ')||'Não informada',
  supervisor:supervisors.find(s=>s.ref===personSupervisorKey(p,supervisors))?.display_name||special(personSupervisorKey(p,supervisors),'Não informado'),
  company:p.assignment_unavailable?'Vínculo indisponível neste acesso':p.client?.name||'Não informada',
  center:p.assignment_unavailable?'Vínculo indisponível neste acesso':p.cost_center?.name||'Não informado',
 })),filters:[
  `Busca: ${search.trim().length>200?search.trim().slice(0,200)+'…':search.trim()||'Sem busca'}`,
  `Estado: ${regional?'PA (acesso regional)':filters.state==='__none__'?'UF a confirmar':filters.state||'Todos'}`,
  `Cidade: ${!filters.city?'Todas':city?.city?upper(city.city)+(city.state_code?' / '+city.state_code:''):'Cidade não informada'}`,
  `Supervisor: ${!filters.supervisor?'Todos':supervisors.find(s=>s.ref===filters.supervisor)?.display_name||special(filters.supervisor,'Sem supervisor')}`,
  `Empresa: ${!filters.client?'Todas':rows.find(p=>personClientKey(p)===filters.client)?.client?.name||special(filters.client,'Sem empresa')}`,
  `Centro de custo / obra: ${!filters.center?'Todos':rows.find(p=>personCenterKey(p)===filters.center)?.cost_center?.name||special(filters.center,'Sem centro de custo')}`,
  ...(category?[`Categoria: ${category.name}`]:[]),
  ...(sector?[`Setor: ${sector.name}`]:[]),
 ],generatedAt:new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Belem'}).format(now)+' · Belém (UTC-3)'};
}

export async function loadDirectoryPdfImage(path:string):Promise<DirectoryPdfImage|null>{
 if(!(path==='/mobiliza-logo-0cff20bedde7.jpeg'||/^\/api\/people\/photos\/[^/?#]+$/.test(path)))return null;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6500);
 try{
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
  const mime=response.headers.get('content-type')?.split(';')[0];
  const declared=Number(response.headers.get('content-length'));
  if(!response.ok||!['image/jpeg','image/png','image/webp'].includes(mime||'')||declared>4*1024*1024)return null;
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(!bytes.length||bytes.length>4*1024*1024)return null;
  if(mime==='image/jpeg'||mime==='image/png')return {bytes,kind:mime==='image/png'?'png':'jpeg'};
  // Existing uploads are usually JPEG. Render older WebP locally; never forward it.
  const blobUrl=URL.createObjectURL(new Blob([bytes],{type:'image/webp'}));
  const photo=new Image();
  const canvas=document.createElement('canvas');
  try{
   // Use the same image decoder as the roster, including Safari on iPhone.
   await new Promise<void>((resolve,reject)=>{
    const done=(failed=false)=>{clearTimeout(deadline);photo.onload=null;photo.onerror=null;failed?reject(new Error('Foto não disponível')):resolve();};
    const deadline=setTimeout(()=>done(true),3500);
    photo.onload=()=>done();photo.onerror=()=>done(true);photo.src=blobUrl;
   });
   if(!photo.naturalWidth||!photo.naturalHeight)return null;
   const scale=Math.min(1,640/Math.max(photo.naturalWidth,photo.naturalHeight));
   canvas.width=Math.max(1,Math.round(photo.naturalWidth*scale));canvas.height=Math.max(1,Math.round(photo.naturalHeight*scale));
   const ctx=canvas.getContext('2d');if(!ctx)return null;
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(photo,0,0,canvas.width,canvas.height);
   const jpeg=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.87));
   return jpeg?{bytes:new Uint8Array(await jpeg.arrayBuffer()),kind:'jpeg'}:null;
  } finally{photo.removeAttribute('src');URL.revokeObjectURL(blobUrl);canvas.width=0;canvas.height=0;}
 }catch{return null;}finally{clearTimeout(timeout);}
}

function safe(text:string,font:PDFFont){return Array.from(text.normalize('NFC').replace(/\s+/g,' ')).map(c=>{try{font.encodeText(c);return c;}catch{return '?';}}).join('');}
function wrap(text:string,font:PDFFont,size:number,width:number,max=3){
 const lines:string[]=[];let line='';
 for(const word of safe(text,font).trim().split(' ')){
  if(line&&font.widthOfTextAtSize(line+' '+word,size)>width){lines.push(line);line='';}
  if(font.widthOfTextAtSize(word,size)>width){for(const ch of word){if(line&&font.widthOfTextAtSize(line+ch,size)>width){lines.push(line);line='';}line+=ch;}}
  else line+=(line?' ':'')+word;
 }
 if(line)lines.push(line);
 if(lines.length>max){lines.length=max;while(lines[max-1]&&font.widthOfTextAtSize(lines[max-1]+'…',size)>width)lines[max-1]=lines[max-1].slice(0,-1);lines[max-1]+='…';}
 return lines.length?lines:[''];
}

export async function buildDirectoryPdf(snapshot:DirectoryPdfSnapshot,options:{logo?:DirectoryPdfImage|null;loadPhoto?:PhotoLoader}={}){
 if(!snapshot.rows.length)throw Error('Nenhum colaborador neste filtro.');
 const {PDFDocument,StandardFonts,rgb}=await import('pdf-lib');
 const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 doc.setTitle('Colaboradores ativos · Mobíliza');doc.setAuthor('Mobíliza Facilities');
 const navy=rgb(.09,.20,.29),orange=rgb(.91,.34,.10),muted=rgb(.31,.40,.46),pale=rgb(.95,.97,.98),line=rgb(.86,.89,.91),white=rgb(1,1,1),green=rgb(.02,.37,.25);
 const embed=async(input:DirectoryPdfImage|null|undefined)=>{if(!input)return null;try{return await (input.kind==='jpeg'?doc.embedJpg(input.bytes):doc.embedPng(input.bytes));}catch{return null;}};
 const logo=await embed(options.logo);
 const pages:ReturnType<typeof doc.addPage>[]=[];let page!:ReturnType<typeof doc.addPage>,top=0,photoCount=0;
 const draw=(t:string,x:number,y:number,size=10,b=false,color=navy)=>page.drawText(safe(t,b?bold:font),{x,y,size,font:b?bold:font,color});
 const rect=(x:number,y:number,width:number,height:number,color=white,borderColor?:typeof navy)=>page.drawRectangle({x,y,width,height,color,borderColor,borderWidth:borderColor ? .65 : 0});
 const fit=(asset:PDFImage,x:number,y:number,w:number,h:number)=>{const f=Math.min(w/asset.width,h/asset.height),width=asset.width*f,height=asset.height*f;page.drawImage(asset,{x:x+(w-width)/2,y:y+(h-height)/2,width,height});};
 function header(){
  page=doc.addPage([841.89,595.28]);pages.push(page);
  rect(0,589,842,7,navy);rect(30,562,5,12,orange);
  draw('GESTÃO DE PESSOAS  /  RELATÓRIO OPERACIONAL',43,565,9,true,muted);
  draw('Colaboradores ativos',30,534,24,true);
  draw(`${snapshot.rows.length} ${snapshot.rows.length===1?'colaborador':'colaboradores'} no resultado  •  ${snapshot.generatedAt}`,31,514,10,false,muted);
  if(logo)fit(logo,665,505,155,79);else draw('MOBÍLIZA FACILITIES',666,550,13,true,navy);
  rect(30,501,781,2,orange);
  top=493;
 }
 header();
 const flat=snapshot.filters.flatMap(f=>wrap(f,font,8.3,246,2));
 const filterHeight=Math.ceil(flat.length/3)*12+27;
 rect(30,top-filterHeight,781,filterHeight,pale);
 draw('FILTROS DA EXPORTAÇÃO',41,top-13,8,true,navy);
 flat.forEach((f,i)=>draw(f,41+(i%3)*256,top-27-Math.floor(i/3)*12,8.3,false,muted));
 top-=filterHeight+9;
 const cardW=383,cardGap=15,withPhotos=!!options.loadPhoto;
 async function getPhoto(i:number){if(!options.loadPhoto)return null;try{return await embed(await options.loadPhoto(i));}catch{return null;}}
 for(let i=0;i<snapshot.rows.length;i+=2){
  const pair=snapshot.rows.slice(i,i+2);
  const dx=withPhotos?76:13,tw=cardW-dx-15;
  const layouts=pair.map(r=>{
   const details=[['Localidade',r.place],['Supervisor direto',r.supervisor],['Cliente / empresa',r.company],['Centro de custo / obra',r.center]].map(([label,value])=>({label,lines:wrap(value||'',font,8.6,(tw-13)/2,2)}));
   const name=wrap(r.name,bold,11.5,tw,2),job=wrap(r.job,font,9.3,tw,2);
   return {name,job,details,height:Math.max(89,26+name.length*13+job.length*11+18+Math.max(details[0].lines.length,details[1].lines.length)*10+Math.max(details[2].lines.length,details[3].lines.length)*10)};
  });
  const h=Math.max(...layouts.map(x=>x.height));
  if(top-h<48)header();
  const photos=withPhotos?await Promise.all(pair.map((_,j)=>getPhoto(i+j))):[];
  for(const [j,r] of pair.entries()){
   const {name,job,details}=layouts[j],x=30+j*(cardW+cardGap),bottom=top-h,tx=x+dx;
   rect(x,bottom,cardW,h,white,line);rect(x,bottom,2.6,h,orange);
   if(withPhotos){
    rect(x+9,bottom+10,58,h-20,pale);
    if(photos[j]){fit(photos[j]!,x+10,bottom+11,56,h-22);photoCount++;}
    else {draw('Foto',x+26,bottom+h/2+2,8,true,muted);draw('indisponível',x+16,bottom+h/2-9,7,false,muted);}
   }
   draw(`Nº ${r.number}`,tx,top-15,8,true,muted);
   draw('ATIVO',x+cardW-48,top-15,8,true,green);
   let y=top-30;for(const v of name){draw(v,tx,y,11.5,true);y-=13;}
   for(const v of job){draw(v,tx,y,9.3,false,muted);y-=11;}
   y-=1; const offsets=[tx,tx+(tw+13)/2];
   for(let k=0;k<4;k+=2){for(let q=0;q<2;q++){const d=details[k+q];draw(d.label,offsets[q],y,7.1,true,muted);d.lines.forEach((v,n)=>draw(v,offsets[q],y-9-n*10,8.6));}
    y-=10+Math.max(details[k].lines.length,details[k+1].lines.length)*10;
   }
  }
  top-=h+6;
 }
 for(const [i,p] of pages.entries()){
  page=p;rect(30,42,781,.7,line);draw('USO INTERNO  •  Resultado filtrado  •  Sem documentos ou contatos',30,28,8,true,muted);
  if(withPhotos)draw(`Fotos disponíveis: ${photoCount} de ${snapshot.rows.length}`,440,28,8,false,muted);
  draw(`${i+1} / ${pages.length}`,771,28,8,false,muted);
 }
 return {bytes:await doc.save(),filename:withPhotos?'mobiliza-colaboradores-com-fotos.pdf':'mobiliza-colaboradores-sem-fotos.pdf',pageCount:pages.length,photoCount};
}
