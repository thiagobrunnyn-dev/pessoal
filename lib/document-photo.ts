'use client';
const failure='Não foi possível abrir a foto. Use JPG, PNG ou WebP.';
export type PhotoImage={source:CanvasImageSource;width:number;height:number;dispose:()=>void};
export async function decodePhoto(photo:Blob,signal:AbortSignal):Promise<PhotoImage>{
 if(typeof createImageBitmap==='function'){
  try{
   const bitmap=await createImageBitmap(photo,{imageOrientation:'from-image'});
   if(signal.aborted){bitmap.close();throw new Error(failure);}
   return {source:bitmap,width:bitmap.width,height:bitmap.height,dispose:()=>bitmap.close()};
  }catch{if(signal.aborted)throw new Error(failure);}
 }
 if(signal.aborted)throw new Error(failure);
 // Older Safari can decode a local blob through an image even when ImageBitmap
 // does not support the same source. The object URL is released in every case.
 const image=new Image(),url=URL.createObjectURL(photo);
 const dispose=()=>{image.removeAttribute('src');URL.revokeObjectURL(url);};
 let abort:()=>void=()=>{};
 try{
  await new Promise<void>((resolve,reject)=>{
   abort=()=>reject(new Error(failure));
   signal.addEventListener('abort',abort,{once:true});
   image.onload=()=>resolve();
   image.onerror=abort;
   image.src=url;
  });
  return {source:image,width:image.naturalWidth,height:image.naturalHeight,dispose};
 }catch(error){dispose();throw error;}
 finally{signal.removeEventListener('abort',abort);image.onload=image.onerror=null;}
}

// Re-encode locally, respecting camera orientation. Preserve small print within
// the memory budget of the mobile OCR worker and remove EXIF from the upload.
export async function prepareDocumentPhoto(file:File,signal:AbortSignal):Promise<File>{
 if(!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)&&!(!file.type&&/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)))throw Error(failure);
 if(!file.size||file.size>20*1024*1024)throw Error('Use uma foto de até 20 MB.');
 const image=await decodePhoto(file,signal);
 const canvas=document.createElement('canvas');
 try{
  const {width,height}=image;
  if(!width||!height||width*height>64_000_000)throw Error('Escolha uma foto com resolução menor.');
  const scale=Math.min(1,2200/Math.max(width,height),Math.sqrt(2_800_000/(width*height)));
  canvas.width=Math.max(1,Math.floor(width*scale));
  canvas.height=Math.max(1,Math.floor(height*scale));
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error(failure);
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image.source,0,0,canvas.width,canvas.height);
  for(const quality of [.93,.82]){
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
   if(signal.aborted||!blob?.size)throw Error(failure);
   if(blob.size<=4*1024*1024)return new File([blob],'documento.jpg',{type:blob.type});
  }
  throw Error('A foto ultrapassa 4 MB após o preparo. Enquadre apenas o documento.');
 }finally{image.dispose();canvas.width=canvas.height=0;}
}
