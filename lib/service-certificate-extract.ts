'use client';
// Leitura do texto de um certificado em PDF no navegador, para sugerir os campos do registro.
// O arquivo não sai do aparelho. Usa o mesmo PDF.js fixado e servido pelo próprio site que a
// leitura de vistorias (scripts/prepare-inspection-pdf-assets.mjs), com os mesmos limites.
import {INSPECTION_PDFJS_VERSION} from './inspection-pdf-extract';
import {pdfItemsToLines,type PdfTextItem} from './service-certificate';

const ASSET_BASE='/vendor/inspection-pdfjs-'+INSPECTION_PDFJS_VERSION;
// Os dados do certificado ficam nas primeiras páginas.
const MAX_PAGES=3,MAX_ITEMS=25000,TIMEOUT_MS=20000;

type PdfPage={getTextContent(options:{includeMarkedContent:boolean;disableNormalization:boolean}):Promise<{items:PdfTextItem[]}>;cleanup():void};
type PdfTask={promise:Promise<{numPages:number;getPage(number:number):Promise<PdfPage>}>;onPassword?:()=>void;destroy():Promise<void>};
type PdfJs={version:string;PDFWorker:new(options:{port:Worker;verbosity:number})=>unknown;getDocument(options:Record<string,unknown>):PdfTask};

/** Devolve as linhas de texto do PDF. Lança erro para arquivo inválido, protegido por senha ou demorado. */
export async function readCertificatePdfLines(file:File):Promise<string[]>{
 if(!file.size||file.size>12*1024*1024)throw new Error('PDF fora do limite de leitura.');
 if(typeof Worker==='undefined')throw new Error('Leitura automática indisponível neste navegador.');
 let worker:Worker|undefined,task:PdfTask|undefined,timer:ReturnType<typeof setTimeout>|undefined,stop=false;
 const abort=()=>{stop=true;worker?.terminate();void task?.destroy().catch(()=>{});};
 const run=async()=>{
  const path=ASSET_BASE+'/pdf.min.mjs';
  // Importação em tempo de execução, da mesma origem e fora do pacote do framework; sem CDN.
  const pdfjs=await import(/* @vite-ignore */ /* webpackIgnore: true */ path) as PdfJs;
  if(stop||pdfjs.version!==INSPECTION_PDFJS_VERSION)throw new Error('Leitor de PDF indisponível.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw new Error('O arquivo não é um PDF válido.');
  worker=new Worker(ASSET_BASE+'/pdf.worker.min.mjs',{type:'module'});
  task=pdfjs.getDocument({data:bytes,worker:new pdfjs.PDFWorker({port:worker,verbosity:0}),isEvalSupported:false,useWorkerFetch:false,disableFontFace:true,useSystemFonts:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,stopAtErrors:true,verbosity:0,disableAutoFetch:true,disableStream:true,disableRange:true});
  task.onPassword=abort;
  const pdf=await task.promise,lines:string[]=[];let items=0;
  for(let number=1;number<=Math.min(pdf.numPages,MAX_PAGES);number++){
   if(stop)throw new Error('Leitura interrompida.');
   const page=await pdf.getPage(number);
   try{
    const content=await page.getTextContent({includeMarkedContent:false,disableNormalization:false});
    items+=content.items.length;if(items>MAX_ITEMS)throw new Error('PDF acima do limite de leitura.');
    lines.push(...pdfItemsToLines(content.items));
   }finally{page.cleanup();}
  }
  return lines;
 };
 try{return await Promise.race([run(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort();reject(new Error('A leitura do PDF demorou demais.'));},TIMEOUT_MS);})]);}
 finally{if(timer)clearTimeout(timer);worker?.terminate();void task?.destroy().catch(()=>{});}
}
