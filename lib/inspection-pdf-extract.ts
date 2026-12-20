'use client';
import {parseInspectionPdfPages,type PdfTechnicalPreview,type PdfTextPage} from './inspection-pdf-fields';
// Both assets are copied from the exact pinned package by scripts/prepare-inspection-pdf-assets.mjs.
import type {PdfTextItem} from './service-certificate';
export const INSPECTION_PDFJS_VERSION='6.5.438';
const ASSET_BASE='/vendor/inspection-pdfjs-6.5.438';
type PdfRasterPage={page:number;image:Blob};
type LocalPdfOptions={signal?:AbortSignal;pagesToRender?:(pages:PdfTextPage[])=>readonly number[];onCertificateText?:(page:number,items:PdfTextItem[])=>void};

// Only the service report reader requests images. Other PDF readers stay text-only.
export async function readLocalPdf(file:File,options:LocalPdfOptions={}):Promise<{pages:PdfTextPage[];images:PdfRasterPage[]}>{
 if(!file.size||file.size>12*1024*1024||!file.name.toLowerCase().endsWith('.pdf')||file.type&&file.type!=='application/pdf')throw new Error('Escolha um PDF de até 12 MB.');
 if(options.signal?.aborted)throw new Error('Leitura cancelada.');
 if(typeof Worker==='undefined')throw new Error('Leitura automática indisponível neste navegador. Você pode conferir e preencher os campos manualmente.');
 let worker:Worker|undefined,task:any,pdf:any,renderTask:{cancel:()=>void}|undefined,timer:ReturnType<typeof setTimeout>|undefined,stop=false;
 let rejectAbort:(()=>void)|undefined;
 const abort=()=>{stop=true;renderTask?.cancel();worker?.terminate();void task?.destroy?.().catch(()=>{});};
 const fail=()=>new Error('A leitura automática não foi concluída. Confira o PDF original e preencha os campos manualmente.');
 const run=async()=>{
 const path=new URL(ASSET_BASE+'/pdf.min.mjs',window.location.origin).href;
 // Runtime same-origin import deliberately outside the framework graph; no CDN or user URL.
 const pdfjs=await import(/* @vite-ignore */ /* webpackIgnore: true */ path);
 if(stop||options.signal?.aborted)throw fail();if(pdfjs.version!==INSPECTION_PDFJS_VERSION)throw fail();
 worker=new Worker(ASSET_BASE+'/pdf.worker.min.mjs',{type:'module'});
 const pdfWorker=new pdfjs.PDFWorker({port:worker,verbosity:0});
 const bytes=new Uint8Array(await file.arrayBuffer());if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw fail();
 if(stop)throw fail();task=pdfjs.getDocument({data:bytes,worker:pdfWorker,isEvalSupported:false,useWorkerFetch:false,disableFontFace:true,useSystemFonts:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,maxImageSize:32_000_000,stopAtErrors:true,verbosity:0,disableAutoFetch:true,disableStream:true,disableRange:true});
 task.onPassword=()=>{abort();};pdf=await task.promise;if(stop||pdf.numPages<1||pdf.numPages>80)throw fail();
 const pages:PdfTextPage[]=[];let total=0;
 for(let i=1;i<=pdf.numPages;i++){
 if(stop)throw fail();const page=await pdf.getPage(i),reader=page.streamTextContent({includeMarkedContent:false,disableNormalization:false}).getReader();let text='',items=0,lastY:number|null=null;
 const certificateItems=options.onCertificateText&&i<=3?[] as PdfTextItem[]:null;
 try{while(true){if(stop)throw fail();const chunk=await reader.read();if(chunk.done)break;for(const item of chunk.value.items||[]){if(typeof item.str!=='string')continue;if(++items>25000)throw fail();certificateItems?.push(item);const y=Array.isArray(item.transform)?item.transform[5]:null;if(lastY!==null&&y!==null&&Math.abs(y-lastY)>2&&!text.endsWith('\n'))text+='\n';text+=item.str+(item.hasEOL?'\n':' ');lastY=y;if(text.length>120000||total+text.length>400000)throw fail();}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();page.cleanup();}
 if(certificateItems)options.onCertificateText?.(i,certificateItems);
 total+=text.length;pages.push({page:i,text});
 }
 const images:PdfRasterPage[]=[];
 const selected=new Set(options.pagesToRender?.(pages)??[]);
 for(const pageNumber of [...selected].filter(n=>Number.isInteger(n)&&n>=1&&n<=pdf.numPages).slice(0,3)){
  if(stop)throw fail();
  const page=await pdf.getPage(pageNumber);
  const canvas=document.createElement('canvas');
  try{
   const base=page.getViewport({scale:1});
   if(!Number.isFinite(base.width*base.height)||base.width<=0||base.height<=0)continue;
   const scale=Math.min(3,2000/Math.max(base.width,base.height),Math.sqrt(2_500_000/(base.width*base.height)));
   const viewport=page.getViewport({scale});
   canvas.width=Math.max(1,Math.floor(viewport.width));
   canvas.height=Math.max(1,Math.floor(viewport.height));
   const context=canvas.getContext('2d',{alpha:false});
   if(!context)continue;
   const rendering=page.render({canvas,canvasContext:context,viewport,background:'#fff'});
   renderTask=rendering;
   await rendering.promise;
   const image=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.93));
   if(image?.size)images.push({page:pageNumber,image});
  }catch{if(stop)throw fail();}
  finally{renderTask=undefined;page.cleanup();canvas.width=0;canvas.height=0;}
 }
 if(stop)throw fail();return {pages,images};
 };
 options.signal?.addEventListener('abort',abort,{once:true});
 try{return await Promise.race([run(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort();reject(fail());},20000);rejectAbort=()=>reject(fail());options.signal?.addEventListener('abort',rejectAbort,{once:true});})]);}
 catch{throw fail();}
 finally{if(timer)clearTimeout(timer);options.signal?.removeEventListener('abort',abort);if(rejectAbort)options.signal?.removeEventListener('abort',rejectAbort);worker?.terminate();void pdf?.destroy?.().catch(()=>{});void task?.destroy?.().catch(()=>{});}
}

export async function readLocalPdfTextPages(file:File,options:{signal?:AbortSignal}={}):Promise<PdfTextPage[]>{
 return (await readLocalPdf(file,options)).pages;
}

export async function extractInspectionPdf(file:File,options:{signal?:AbortSignal}={}):Promise<PdfTechnicalPreview>{
 return parseInspectionPdfPages(await readLocalPdfTextPages(file,options));
}
