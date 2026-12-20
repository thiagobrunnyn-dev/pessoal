'use client';

import {normalizePhotoLighting} from './service-ocr-contrast';
import {parsePhotoServiceReport} from './service-report-prefill';
import {parseMaintenanceLabel,type MaintenanceLabel} from './maintenance-label';
import {decodePhoto,type PhotoImage} from './document-photo';

const root='/vendor/service-ocr-7';
const failure='Não foi possível terminar a leitura da foto.';
const OCR_TIMEOUT_MS=35_000;
type OcrWorker=Awaited<ReturnType<typeof import('tesseract.js').createWorker>>;
type OcrReading={text:string;confidence:number};
function optimalSkew(data:Uint8ClampedArray,w:number,h:number){
 const x0=Math.round(w*.13),x1=Math.round(w*.86),y0=Math.round(h*.17),y1=Math.round(h*.72);
 const xs:number[]=[],ys:number[]=[];
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const k=4*(y*w+x);
  if((data[k]*3+data[k+1]*6+data[k+2])/10<105){xs.push(x-w/2);ys.push(y-h/2);}
 }
 if(xs.length<120||xs.length>(x1-x0)*(y1-y0)*.31)return 0;
 const rows=new Uint16Array(h+150);let best=0,maxScore=0,baseline=0;
 for(let j=-20;j<=20;j++){
  rows.fill(0);const angle=j*.5,axis=Math.tan(angle*Math.PI/180);
  for(let k=0;k<xs.length;k++)rows[Math.round(ys[k]+xs[k]*axis)+Math.floor(h/2)+75]++;
  let score=0;for(let row=1;row<rows.length;row++)score+=(rows[row]-rows[row-1])**2;
  if(j===0)baseline=score;
  if(score>maxScore){maxScore=score;best=angle;}
 }
 return Math.abs(best)>=1&&maxScore>baseline*1.16?best:0;
}
async function straighten(photo:Blob):Promise<Blob>{
 if(typeof createImageBitmap!=='function')return photo;
 let bitmap:ImageBitmap|undefined,canvas:HTMLCanvasElement|undefined;
 try{
  bitmap=await createImageBitmap(photo,{imageOrientation:'from-image'});
  const w=bitmap.width,h=bitmap.height,r=Math.min(1,420/Math.max(w,h));if(w*h>3_000_000)return photo;
  canvas=document.createElement('canvas');canvas.width=Math.round(w*r);canvas.height=Math.round(h*r);
  let ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return photo;
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const angle=optimalSkew(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);
  if(!angle)return photo;
  const a=angle*Math.PI/180;
  canvas.width=Math.ceil(w*Math.cos(a)+h*Math.abs(Math.sin(a)));
  canvas.height=Math.ceil(h*Math.cos(a)+w*Math.abs(Math.sin(a)));
  ctx=canvas.getContext('2d');if(!ctx)return photo;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(a);ctx.drawImage(bitmap,-w/2,-h/2);
  return await new Promise<Blob>(resolve=>canvas!.toBlob(blob=>resolve(blob||photo),'image/jpeg',.92));
 }catch{return photo;}finally{bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}}
}

async function increasePhotoContrast(photo:Blob,signal:AbortSignal):Promise<Blob|null>{
 let decoded:PhotoImage|undefined,canvas:HTMLCanvasElement|undefined;
 try{
  decoded=await decodePhoto(photo,signal);
  const {source,width,height}=decoded;
  const scale=Math.min(2,Math.sqrt(2_500_000/(width*height)),2200/Math.max(width,height));
  canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.floor(width*scale));
  canvas.height=Math.max(1,Math.floor(height*scale));
  const context=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  if(!context)return null;
  context.fillStyle='#fff';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(source,0,0,canvas.width,canvas.height);
  const image=context.getImageData(0,0,canvas.width,canvas.height);
  normalizePhotoLighting(image.data,canvas.width,canvas.height);
  context.putImageData(image,0,0);
  return await new Promise<Blob|null>(resolve=>canvas!.toBlob(resolve,'image/png'));
 }catch{return null;}finally{decoded?.dispose();if(canvas){canvas.width=0;canvas.height=0;}}
}

function parsedPhoto(result:OcrReading){
 return parsePhotoServiceReport(result.confidence>=45?result.text.slice(0,35000):'',1);
}

function fallbackIsBetter(first:ReturnType<typeof parsedPhoto>,second:ReturnType<typeof parsedPhoto>){
 if(!first.hasText)return second.hasText;
 if(second.conflicts.length||first.conflicts.length)return false;
 for(const key of Object.keys(first.fields) as (keyof typeof first.fields)[]){
  const left=first.fields[key]?.value;
  const right=second.fields[key]?.value;
  if(left&&(!right||left.toLocaleLowerCase('pt-BR')!==right.toLocaleLowerCase('pt-BR')))return false;
 }
 return !!second.fields.service_kind&&Object.keys(second.fields).length>Object.keys(first.fields).length;
}

export async function readMaintenanceLabelPhoto(file:Blob,signal:AbortSignal):Promise<MaintenanceLabel>{
 const reads=await readServicePhotos([file],signal,()=>{},'label');
 const result:MaintenanceLabel={conflicts:[]};
 const conflicts=new Set<string>();
 for(const read of reads){
  if(!(read.confidence>=45))continue;
  const label=parseMaintenanceLabel(read.text);
  label.conflicts.forEach(key=>conflicts.add(key));
  for(const key of ['performedOn','nextOn','services','technician','equipmentCode'] as const){
   if(!label[key])continue;
   if(result[key]&&result[key].toLocaleLowerCase('pt-BR')!==label[key].toLocaleLowerCase('pt-BR'))conflicts.add(key);
   if(conflicts.has(key))delete result[key];
   else result[key]=label[key];
  }
 }
 if(result.performedOn&&result.nextOn&&result.nextOn<=result.performedOn){conflicts.add('performedOn');conflicts.add('nextOn');}
 for(const key of ['performedOn','nextOn','services','technician','equipmentCode'] as const)if(conflicts.has(key))delete result[key];
 result.conflicts=[...conflicts];
 return result;
}

export async function readServicePhotos(files:readonly Blob[],signal:AbortSignal,onPage:(page:number)=>void,mode:'report'|'label'='report'){
 if(signal.aborted||!files.length||files.length>3||typeof Worker==='undefined'||typeof WebAssembly==='undefined')throw new Error(failure);
 let worker:OcrWorker|undefined,stopped=false,timer:ReturnType<typeof setTimeout>|undefined,rejectRun:(error:Error)=>void=()=>{};
 const work=new AbortController();
 const cancel=()=>{stopped=true;work.abort();rejectRun(new Error(failure));};
 const halted=new Promise<never>((_,reject)=>{rejectRun=reject;timer=setTimeout(cancel,OCR_TIMEOUT_MS);});
 const run=async()=>{
  const src=new URL(root+'/tesseract.esm.min.js',window.location.origin).href;
  const base=new URL(root+'/',window.location.origin).href;
  const api=await import(/* @vite-ignore */ /* webpackIgnore: true */ src) as {default:typeof import('tesseract.js')};
  if(stopped||signal.aborted)throw new Error(failure);
  const init=await api.default.createWorker('por',1,{workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.wasm.js',langPath:base.slice(0,-1),workerBlobURL:false,cacheMethod:'none',errorHandler:cancel});
  if(stopped||signal.aborted){await init.terminate().catch(()=>{});throw new Error(failure);}
  worker=init;
  const output:{text:string;confidence:number}[]=[];
  for(const [i,file] of files.entries()){
   onPage(i+1);
   const readable=await straighten(file);
   if(stopped||signal.aborted)throw new Error(failure);
   await init.setParameters({tessedit_pageseg_mode:api.default.PSM.SINGLE_BLOCK});
   let {data}=await init.recognize(readable);
   const first=mode==='report'?parsedPhoto(data):null;
   const label=!first&&data.confidence>=45?parseMaintenanceLabel(data.text.slice(0,35000)):undefined;
   if(first?(!first.fields.service_kind||!first.fields.performed_on||!first.fields.due_on):(!label?.services||!label.performedOn||!label.nextOn)){
    const contrasted=await increasePhotoContrast(readable,work.signal);
    if(stopped||signal.aborted)throw new Error(failure);
    if(contrasted){
     await init.setParameters({tessedit_pageseg_mode:api.default.PSM.SPARSE_TEXT});
     const second=(await init.recognize(contrasted)).data;
     if(!first)output.push({text:second.text.slice(0,35000),confidence:second.confidence});
     else if(fallbackIsBetter(first,parsedPhoto(second)))data=second;
    }
   }
   output.push({text:data.text.slice(0,35000),confidence:data.confidence});
  }
  return output;
 };
 signal.addEventListener('abort',cancel,{once:true});
 try{return await Promise.race([run(),halted]);}
 finally{stopped=true;work.abort();clearTimeout(timer);signal.removeEventListener('abort',cancel);if(worker)void worker.terminate().catch(()=>{});}
}
