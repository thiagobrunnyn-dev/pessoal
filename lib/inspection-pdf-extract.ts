'use client';
import {parseInspectionPdfPages,type PdfTechnicalPreview,type PdfTextPage} from './inspection-pdf-fields';
// Both assets are copied from the exact pinned package by scripts/prepare-inspection-pdf-assets.mjs.
export const INSPECTION_PDFJS_VERSION='6.5.438';
const ASSET_BASE='/vendor/inspection-pdfjs-6.5.438';
export async function extractInspectionPdf(file:File,options:{signal?:AbortSignal}={}):Promise<PdfTechnicalPreview>{
 if(!file.size||file.size>12*1024*1024||!file.name.toLowerCase().endsWith('.pdf')||file.type&&file.type!=='application/pdf')throw new Error('Escolha um PDF de até 12 MB.');
 if(options.signal?.aborted)throw new Error('Leitura cancelada.');
 if(typeof Worker==='undefined')throw new Error('Leitura automática indisponível neste navegador. Você pode conferir e preencher os campos manualmente.');
 let worker:Worker|undefined,task:any,pdf:any,timer:ReturnType<typeof setTimeout>|undefined,stop=false;
 let rejectAbort:(()=>void)|undefined;
 const abort=()=>{stop=true;worker?.terminate();void task?.destroy?.().catch(()=>{});};
 const fail=()=>new Error('A leitura automática não foi concluída. Confira o PDF original e preencha os campos manualmente.');
 const run=async()=>{
 const path=ASSET_BASE+'/pdf.min.mjs';
 // Runtime same-origin import deliberately outside the framework graph; no CDN or user URL.
 const pdfjs=await import(/* @vite-ignore */ /* webpackIgnore: true */ path);
 if(stop||options.signal?.aborted)throw fail();if(pdfjs.version!==INSPECTION_PDFJS_VERSION)throw fail();
 worker=new Worker(ASSET_BASE+'/pdf.worker.min.mjs',{type:'module'});
 const pdfWorker=new pdfjs.PDFWorker({port:worker,verbosity:0});
 const bytes=new Uint8Array(await file.arrayBuffer());if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw fail();
 if(stop)throw fail();task=pdfjs.getDocument({data:bytes,worker:pdfWorker,isEvalSupported:false,useWorkerFetch:false,disableFontFace:true,useSystemFonts:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,stopAtErrors:true,verbosity:0,disableAutoFetch:true,disableStream:true,disableRange:true});
 task.onPassword=()=>{abort();};pdf=await task.promise;if(stop||pdf.numPages<1||pdf.numPages>80)throw fail();
 const pages:PdfTextPage[]=[];let total=0;
 for(let i=1;i<=pdf.numPages;i++){
 if(stop)throw fail();const page=await pdf.getPage(i),reader=page.streamTextContent({includeMarkedContent:false,disableNormalization:false}).getReader();let text='',items=0,lastY:number|null=null;
 try{while(true){if(stop)throw fail();const chunk=await reader.read();if(chunk.done)break;for(const item of chunk.value.items||[]){if(typeof item.str!=='string')continue;if(++items>25000)throw fail();const y=Array.isArray(item.transform)?item.transform[5]:null;if(lastY!==null&&y!==null&&Math.abs(y-lastY)>2&&!text.endsWith('\n'))text+='\n';text+=item.str+(item.hasEOL?'\n':' ');lastY=y;if(text.length>120000||total+text.length>400000)throw fail();}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();page.cleanup();}
 total+=text.length;pages.push({page:i,text});
 }
 if(stop)throw fail();return parseInspectionPdfPages(pages);
 };
 options.signal?.addEventListener('abort',abort,{once:true});
 try{return await Promise.race([run(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort();reject(fail());},20000);rejectAbort=()=>reject(fail());options.signal?.addEventListener('abort',rejectAbort,{once:true});})]);}
 catch{throw fail();}
 finally{if(timer)clearTimeout(timer);options.signal?.removeEventListener('abort',abort);if(rejectAbort)options.signal?.removeEventListener('abort',rejectAbort);worker?.terminate();void pdf?.destroy?.().catch(()=>{});void task?.destroy?.().catch(()=>{});}
}
