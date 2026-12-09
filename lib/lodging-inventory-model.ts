import {RequestError} from './http-security';
import {PROPERTY_LEVELS,type PropertyLevel} from './property-capacity';

export type InventoryRule={id:string;item_key:string;label:string;minimum:number;blocking:boolean};
export type InventoryItem={id:string;label:string;standard_key?:string;planned:number|null;checked:number|null;applicability?:string};
export const inventoryCategory=(value:unknown):PropertyLevel|null=>typeof value==='string'&&Object.hasOwn(PROPERTY_LEVELS,value)?value as PropertyLevel:null;
const normalized=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/[^a-z0-9]+/g,' ').trim();
export const inventoryItemKey=(item:Pick<InventoryItem,'label'|'standard_key'>)=>item.standard_key?'standard:'+item.standard_key:'label:'+normalized(item.label);
export function readInventoryRules(value:unknown):InventoryRule[]{
 if(!Array.isArray(value)||!value.length||value.length>100)throw new RequestError('Cadastre de 1 a 100 regras.');
 const ids=new Set<string>();
 return value.map(v=>{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['id','item_key','label','minimum','blocking'].includes(k)))throw new RequestError('Confira os campos da regra.');
  const r=v as Record<string,unknown>;
  if(typeof r.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(r.id)||ids.has(r.id)||typeof r.item_key!=='string'||!/^(?:standard:[a-z][a-z0-9_]{0,59}|label:[a-z0-9][a-z0-9 ]{0,199})$/.test(r.item_key)||
   typeof r.label!=='string'||!r.label.trim()||r.label.trim().length>180||typeof r.minimum!=='number'||!Number.isSafeInteger(r.minimum)||r.minimum<0||r.minimum>100000||typeof r.blocking!=='boolean')throw new RequestError('Informe item, mínimo inteiro e classificação explícita de cada regra.');
  ids.add(r.id);return {id:r.id,item_key:r.item_key,label:r.label.trim(),minimum:r.minimum,blocking:r.blocking};
 });
}
export function compareInventoryRules(rules:InventoryRule[],items:InventoryItem[]){
 return rules.map(rule=>{
  const matched=items.filter(item=>inventoryItemKey(item)===rule.item_key),applicable=matched.filter(item=>item.applicability!=='not_applicable');
  const valid=(value:number|null)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
  const known=applicable.length>0&&applicable.every(item=>valid(item.checked));
  const total=known?applicable.reduce((n,item)=>n+item.checked!,0):null;
  const checked=total!==null&&Number.isSafeInteger(total)?total:null;
  const missing=checked===null?null:Math.max(0,rule.minimum-checked);
  const status=matched.length&&!applicable.length?'not_applicable':checked===null?'unknown':missing!>0?'shortfall':'met';
  return {rule,checked,missing,status};
 });
}
