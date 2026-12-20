export const KSI_STATUSES={a_visitar:'A visitar',em_campo:'Em campo',vistoriado:'Vistoriado',sem_acesso:'Sem acesso'} as const;
export const KSI_STAGES={recebimento:'Recebimento do proprietário',entrega:'Entrega ao cliente',nao_classificado:'Não classificado'} as const;
export type KsiLink={code:string;url:string;stage:keyof typeof KSI_STAGES};
export function canonicalKsiUrl(value:unknown){
 if(typeof value!=='string'||value.length>600)throw new Error('Use o link autenticado do laudo KSI.');
 const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='hawk.ksivistorias.com.br'||u.port||u.username||u.password||u.hash||!/^\/sistema\/vistoria-info-finalizada\/[A-Za-z0-9_-]{8,200}$/.test(u.pathname)||u.search&&u.search!=='?pagina-anterior=lista')throw new Error('Use somente o link autenticado da ficha finalizada na KSI, sem parâmetros extras.');
 return u.origin+u.pathname+'?pagina-anterior=lista';
}
export function ksiValues(v:any){
 const text=(x:unknown,max:number)=>{if(typeof x!=='string'||x.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x))throw new Error('Confira os campos da ficha.');return x.trim();};
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['status','scheduled_on','responsible','notes','laudo_state','links'].includes(k)))throw new Error('Ficha inválida.');
 if(!Object.hasOwn(KSI_STATUSES,v.status)||!['nao_vinculado','sem_laudo_confirmado','vinculado'].includes(v.laudo_state))throw new Error('Confira o status da visita e do laudo.');
 const date=text(v.scheduled_on,10);if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw new Error('Data inválida.');
 if(!Array.isArray(v.links)||v.links.length>20)throw new Error('Limite de 20 vínculos por imóvel.');
 const links:KsiLink[]=v.links.map((l:any)=>{if(!l||Object.keys(l).some(k=>!['code','url','stage'].includes(k))||typeof l.code!=='string'||!/^[1-9]\d{0,11}$/.test(l.code)||!Object.hasOwn(KSI_STAGES,l.stage))throw new Error('Confira código e etapa do laudo.');return {code:l.code,url:canonicalKsiUrl(l.url),stage:l.stage};});
 if(new Set(links.map(l=>l.code)).size!==links.length||new Set(links.map(l=>l.url)).size!==links.length)throw new Error('O mesmo laudo foi informado mais de uma vez.');
 if((links.length>0)!==(v.laudo_state==='vinculado'))throw new Error('Confira a situação dos laudos vinculados.');
 return {status:v.status,scheduled_on:date,responsible:text(v.responsible,180),notes:text(v.notes,1000),laudo_state:v.laudo_state,links};
}
