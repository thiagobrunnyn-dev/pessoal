import {RequestError} from './http-security';
import {inventoryCategory,readInventoryRules,type InventoryRule} from './lodging-inventory-model';
export type {InventoryRule} from './lodging-inventory-model';
export type PinnedInventoryRule={ownerId:string;worksiteId:string;category:string;rulesetId:string;version:number;pinRevision:number;requiresClientAcceptance:boolean;rules:InventoryRule[];rule:InventoryRule|null};
type PinRow={ruleset_id:string;version:number;revision:number;requires_client_acceptance:number;rules_json:string};
export async function findPinnedInventoryRule(database:D1Database,ownerId:string,worksiteId:string|null,category:string|null,ruleId:string|null=null):Promise<PinnedInventoryRule|null>{
 if(!worksiteId||!inventoryCategory(category))return null;
 const row=await database.prepare(`SELECT s.id ruleset_id,s.version,p.revision,p.requires_client_acceptance,s.rules_json
  FROM lodging_inventory_rule_pins p JOIN lodging_inventory_rulesets s ON s.id=p.ruleset_id AND s.owner_id=p.owner_id AND s.worksite_id=p.worksite_id AND s.category=p.category
  WHERE p.owner_id=? AND p.worksite_id=? AND p.category=?`).bind(ownerId,worksiteId,category).first<PinRow>();
 if(!row)return null;
 let rules:InventoryRule[];try{rules=readInventoryRules(JSON.parse(row.rules_json));}catch{throw new RequestError('A versão de regras requer revisão pela gestão.',409);}
 const rule=ruleId===null?null:rules.find(r=>r.id===ruleId)??null;if(ruleId!==null&&!rule)return null;
 return {ownerId,worksiteId,category:category!,rulesetId:row.ruleset_id,version:row.version,pinRevision:row.revision,requiresClientAcceptance:row.requires_client_acceptance===1,rules,rule};
}
/** Embed in the incident INSERT: validates the live pin and real rule without trusting browser flags. */
export function pinnedInventoryRuleGuard(pin:PinnedInventoryRule,requireBlocking=false):{sql:string;args:unknown[]}{
 if(requireBlocking&&pin.rule?.blocking!==true)return {sql:'0',args:[]};
 return {sql:`EXISTS(SELECT 1 FROM lodging_inventory_rule_pins ip JOIN lodging_inventory_rulesets ir ON ir.id=ip.ruleset_id
  AND ir.owner_id=ip.owner_id AND ir.worksite_id=ip.worksite_id AND ir.category=ip.category
  WHERE ip.owner_id=? AND ip.worksite_id=? AND ip.category=? AND ir.id=? AND ir.version=? AND ip.revision=? AND ip.requires_client_acceptance=?
  ${pin.rule?`AND EXISTS(SELECT 1 FROM json_each(ir.rules_json) rr WHERE json_extract(rr.value,'$.id')=? ${requireBlocking?"AND json_type(rr.value,'$.blocking')='true'":''})`:''})`,
  args:[pin.ownerId,pin.worksiteId,pin.category,pin.rulesetId,pin.version,pin.pinRevision,pin.requiresClientAcceptance?1:0,...(pin.rule?[pin.rule.id]:[])]};
}
