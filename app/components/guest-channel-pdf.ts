import type {PDFFont} from 'pdf-lib';
import {propertyNumber} from '../../lib/property-number';

export type ChannelProperty={id:string;name:string;address?:string|null;control_number?:number|null};
export type ChannelSettings={property:ChannelProperty;can_manage:boolean;enabled:boolean;revision:number;scope_changed:boolean;path:string|null};

export function channelPosterUrl(data:ChannelSettings,id:string,origin:string){
  if(!data?.can_manage||!data.enabled||data.scope_changed||data.property?.id!==id||
     typeof data.path!=='string'||!/^\/canal\/[a-f0-9]{64}$/.test(data.path))return '';
  const site=new URL(origin);
  if(site.protocol!=='https:'&&!(site.protocol==='http:'&&['localhost','127.0.0.1'].includes(site.hostname)))return '';
  return new URL(data.path,site.origin).href;
}

const safe=(text:string,font:PDFFont)=>Array.from(text.normalize('NFC').replace(/\s+/g,' ').trim()).map(c=>{
  try{font.encodeText(c);return c;}catch{return '?';}
}).join('');

export async function makeChannelPoster(data:ChannelSettings,id:string,origin:string,logo:Uint8Array){
  const url=channelPosterUrl(data,id,origin);
  if(!url)throw new Error('O canal deste imóvel não está disponível para emissão.');
  const [{PDFDocument,StandardFonts,rgb,PDFName,PDFString},QR]=await Promise.all([import('pdf-lib'),import('qrcode')]);
  const pdf=await PDFDocument.create();
  const number=propertyNumber(data.property.control_number);
  pdf.setTitle('Canal de solicitações IA | Mobíliza Facilities');
  pdf.setAuthor('Mobíliza Facilities');
  pdf.setLanguage('pt-BR');
  const page=pdf.addPage([595.28,841.89]);
  const {width,height}=page.getSize();
  const regular=await pdf.embedFont(StandardFonts.Helvetica), bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const brand=await pdf.embedJpg(Uint8Array.from(logo));
  const navy=rgb(.06,.15,.25), slate=rgb(.23,.31,.40), orange=rgb(.96,.39,.08), light=rgb(.947,.961,.976), white=rgb(1,1,1);
  function rect(x:number,top:number,w:number,h:number,color:ReturnType<typeof rgb>){
    page.drawRectangle({x,y:height-top-h,width:w,height:h,color});
  }
  function center(value:string,top:number,size:number,font=regular,color=navy,maxWidth=499){
    let s=safe(value,font);
    if(font.widthOfTextAtSize(s,size)>maxWidth){
      while(s&&font.widthOfTextAtSize(s+'...',size)>maxWidth)s=s.slice(0,-1);
      s=s.trimEnd()+'...';
    }
    page.drawText(s,{x:(width-font.widthOfTextAtSize(s,size))/2,y:height-top-size,size,font,color});
  }
  const brandSize=brand.scaleToFit(170,75);
  page.drawImage(brand,{x:(width-brandSize.width)/2,y:height-33-brandSize.height,width:brandSize.width,height:brandSize.height});
  rect((width-40)/2,119,40,4,orange);
  center('CANAL DE SOLICITAÇÕES IA',143,14,bold);
  center('Precisa de algo',170,38,bold);
  center('neste alojamento?',213,38,bold);
  const propertyTitle=[number?'Imóvel '+number:'',data.property.name].filter(Boolean).join(' | ');
  rect(48,274,width-96,69,light);
  center(propertyTitle||'Imóvel Mobíliza',287,18,bold,navy,width-122);
  if(data.property.address)center(data.property.address,315,12,regular,slate,width-122);
  center('APONTE A CÂMERA DO CELULAR',369,13,bold);
  // Vector, square modules with four quiet-zone modules on all sides.
  const qr=QR.create(url,{errorCorrectionLevel:'M'}).modules;
  const span=230, step=span/(qr.size+8), left=(width-span)/2, top=393;
  rect(left,top,span,span,white);
  for(let row=0;row<qr.size;row++)for(let col=0;col<qr.size;col++){
    if(qr.get(row,col))rect(left+(col+4)*step,top+(row+4)*step,step,step,navy);
  }
  const btnTop=top+span+11, btnWidth=248, btnHeight=41, btnX=(width-btnWidth)/2;
  rect(btnX,btnTop,btnWidth,btnHeight,navy);
  center('ABRIR FORMULÁRIO',btnTop+12,15,bold,white);
  const link=pdf.context.obj({Type:PDFName.of('Annot'),Subtype:PDFName.of('Link'),
    Rect:[btnX,height-btnTop-btnHeight,btnX+btnWidth,height-btnTop],Border:[0,0,0],
    A:{Type:PDFName.of('Action'),S:PDFName.of('URI'),URI:PDFString.of(url)}});
  page.node.addAnnot(pdf.context.register(link));
  center('Manutenção e melhorias  |  Materiais  |  Avaliação',btnTop+60,14,bold);
  center('Descreva o que precisa, anexe uma foto se quiser e guarde o protocolo.',btnTop+85,12,regular,slate);
  rect(48,791,width-96,1,light);
  center('Este QR é exclusivo deste imóvel.',805,11,regular,slate);
  return {bytes:await pdf.save(),filename:'Mobiliza-Canal-'+(number?'Imovel-'+number:'Imovel')+'.pdf'};
}
