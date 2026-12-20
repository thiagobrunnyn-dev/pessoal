import {RequestError} from './http-security';

export const GUEST_WHATSAPP_FIELDS=['guest_whatsapp','guest_whatsapp_verified'] as const;

export function normalizeGuestWhatsapp(value:string):string|null{
 const input=value.trim();
 if(input.length>30||!/^\+[0-9 .()-]+$/.test(input))return null;
 const normalized=input.replace(/[ .()-]/g,'');
 return /^\+[1-9]\d{9,14}$/.test(normalized)?normalized:null;
}

export function guestWhatsappPatch(form:FormData){
 if(!GUEST_WHATSAPP_FIELDS.some(field=>form.has(field)))return {};
 const [numbers,confirmations]=GUEST_WHATSAPP_FIELDS.map(field=>form.getAll(field));
 const [number]=numbers,[confirmation]=confirmations;
 if(numbers.length!==1||typeof number!=='string'||confirmations.length>1||
   confirmation!==undefined&&confirmation!=='yes'&&confirmation!=='no'){
  throw new RequestError('Confira o telefone e a confirmação do WhatsApp.');
 }
 const normalized=normalizeGuestWhatsapp(number);
 if(!normalized&&(number.trim()||confirmation==='yes')){
  throw new RequestError('Informe o WhatsApp com +, código do país e número completo.');
 }
 return {guest_whatsapp:normalized,guest_whatsapp_verified:confirmation==='yes'?1:0};
}
