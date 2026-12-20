// Lighting varies across a photographed page. Estimate nearby paper brightness
// so Tesseract can separate faint print from shadows and reflections.
export function normalizePhotoLighting(pixels:Uint8ClampedArray,width:number,height:number):void{
 const pitch=width+1;
 const sums=new Uint32Array(pitch*(height+1));
 const luminance=new Uint8Array(width*height);
 for(let y=0;y<height;y++){
  let row=0;
  const offset=y*width;
  for(let x=0;x<width;x++){
   const index=offset+x,pixel=index*4;
   const gray=(pixels[pixel]*77+pixels[pixel+1]*150+pixels[pixel+2]*29)>>8;
   luminance[index]=gray;
   row+=gray;
   sums[(y+1)*pitch+x+1]=sums[y*pitch+x+1]+row;
  }
 }
 const radius=Math.max(8,Math.round(Math.max(width,height)/104));
 for(let y=0;y<height;y++){
  const top=Math.max(0,y-radius),bottom=Math.min(height,y+radius+1);
  for(let x=0;x<width;x++){
   const left=Math.max(0,x-radius),right=Math.min(width,x+radius+1);
   const paper=(sums[bottom*pitch+right]-sums[bottom*pitch+left]-sums[top*pitch+right]+sums[top*pitch+left])/((bottom-top)*(right-left));
   const index=y*width+x,pixel=index*4;
   const adjusted=225+6*(luminance[index]-paper+12);
   pixels[pixel]=pixels[pixel+1]=pixels[pixel+2]=adjusted;
  }
 }
}
