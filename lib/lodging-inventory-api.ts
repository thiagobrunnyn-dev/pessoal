import type {Operator} from './app-access';
import {boundedJson,RequestError,requireSameOrigin} from './http-security';
import {findPinnedInventoryRule} from './lodging-inventory';
import {inventoryCategory,readInventoryRules} from './lodging-inventory-model';
type Property={id:string;name:string;revision:number;archived_at:string|null;worksite_id:string|null;property_level:string|null;worksite_name?:string|null};
type Dependencies={getOperator:()=>Promise<Operator|null>;recheckOperator:(op:Operator)=>Promise<void>;operatorGuard:(op:Operator)=>{sql:string;args:unknown[]};
 first:<T>(sql:string,...args:unknown[])=>Promise<T|null>;db:()=>D1Database;canAdminister:(op:Operator)=>boolean;isRegionalRequest:()=>boolean;noCache:Record<string,string>};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function createLodgingInventoryApi(d:Dependencies){
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:d.noCache});
 const failure=(e:unknown)=>reply({error:e instanceof RequestError?e.message:'Não foi possível consultar ou confirmar as regras.'},e instanceof RequestError?e.status:503);
 const allowedAdmin=(op:Operator)=>d.canAdminister(op)&&!d.isRegionalRequest();
 const property=(id:string,op:Operator)=>d.first<Property>('SELECT p.id,p.name,p.revision,p.archived_at,p.worksite_id,p.property_level,c.name worksite_name FROM properties p LEFT JOIN cost_centers c ON c.id=p.worksite_id AND c.owner_id=p.owner_id WHERE p.id=? AND p.owner_id=?',id,op.ownerId);
 async function authorize(){const op=await d.getOperator();if(!op)throw new RequestError('Acesso restrito à gestão autorizada.',401);if(op.integrationId)throw new RequestError('Use o painel de gestão.',403);await d.recheckOperator(op);return op;}
 async function check(op:Operator,p:Property){await d.recheckOperator(op);const g=d.operatorGuard(op);if(!await d.first('SELECT 1 allowed WHERE '+g.sql,...g.args))throw new RequestError('O acesso mudou. Atualize a página.',409);const current=await property(p.id,op);if(!current||current.revision!==p.revision||current.worksite_id!==p.worksite_id||current.property_level!==p.property_level||current.archived_at!==p.archived_at)throw new RequestError('O imóvel mudou. Atualize a comparação.',409);}
 async function GET(request:Request){try{
  const op=await authorize(),q=new URL(request.url).searchParams;
  if([...q.keys()].some(k=>k!=='property_id')||q.getAll('property_id').length!==1||!uuid.test(q.get('property_id')||''))throw new RequestError('Informe um imóvel válido.');
  const p=await property(q.get('property_id')!,op);if(!p)throw new RequestError('Imóvel indisponível neste acesso.',404);
  const pin=await findPinnedInventoryRule(d.db(),op.ownerId,p.worksite_id,p.property_level);await check(op,p);
  return reply({property:p,pin,can_administer:allowedAdmin(op)&&!p.archived_at});
 }catch(e){return failure(e);}}
 async function POST(request:Request){try{
  requireSameOrigin(request);const op=await authorize();if(!allowedAdmin(op))throw new RequestError('Somente a administração geral define versões de regras.',403);
  const b=await boundedJson(request,48000) as Record<string,unknown>;
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['property_id','property_revision','expected_pin_revision','request_id','confirmed','rules','requires_client_acceptance'].includes(k))||
   typeof b.property_id!=='string'||!uuid.test(b.property_id)||typeof b.request_id!=='string'||!uuid.test(b.request_id)||b.confirmed!==true||
   !Number.isSafeInteger(b.property_revision)||Number(b.property_revision)<0||!Number.isSafeInteger(b.expected_pin_revision)||Number(b.expected_pin_revision)<0||typeof b.requires_client_acceptance!=='boolean')throw new RequestError('Confira e confirme a versão de regras.');
  const rules=readInventoryRules(b.rules),p=await property(b.property_id,op);
  if(!p)throw new RequestError('Imóvel indisponível neste acesso.',404);
  if(p.archived_at||!p.worksite_id||!inventoryCategory(p.property_level)||p.revision!==b.property_revision)throw new RequestError('Defina obra e categoria no imóvel ativo e atualize a página.',409);
  const database=d.db(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({actor:op.actor.userId,property_id:p.id,revision:p.revision,expected:b.expected_pin_revision,rules,acceptance:b.requires_client_acceptance}))))).map(n=>n.toString(16).padStart(2,'0')).join('');
  const prior=()=>database.prepare('SELECT id,version,request_fingerprint FROM lodging_inventory_rulesets WHERE owner_id=? AND request_id=?').bind(op.ownerId,b.request_id).first<{id:string;version:number;request_fingerprint:string}>();
  const replay=async()=>{const old=await prior();if(!old)return null;if(old.request_fingerprint!==hash)throw new RequestError('Este envio já foi utilizado com outros dados.',409);await check(op,p);return reply({ruleset_id:old.id,version:old.version,alreadySaved:true});};
  const old=await replay();if(old)return old;
  const next=await database.prepare('SELECT COALESCE(MAX(version),0)+1 version FROM lodging_inventory_rulesets WHERE owner_id=? AND worksite_id=? AND category=?').bind(op.ownerId,p.worksite_id,p.property_level).first<{version:number}>();
  const id=crypto.randomUUID(),version=next!.version,stamp=new Date().toISOString(),guard=d.operatorGuard(op);
  const eligibility=`${guard.sql} AND EXISTS(SELECT 1 FROM properties p JOIN cost_centers c ON c.id=p.worksite_id AND c.owner_id=p.owner_id AND c.archived_at IS NULL
   WHERE p.id=? AND p.owner_id=? AND p.revision=? AND p.worksite_id=? AND p.property_level=? AND p.archived_at IS NULL)
   AND COALESCE((SELECT revision FROM lodging_inventory_rule_pins WHERE owner_id=? AND worksite_id=? AND category=?),0)=?`;
  await d.recheckOperator(op);
  let created:D1Result[];try{created=await database.batch([
   database.prepare(`INSERT INTO lodging_inventory_rulesets(id,owner_id,worksite_id,category,version,rules_json,request_id,request_fingerprint,created_by,created_at)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${eligibility}`).bind(id,op.ownerId,p.worksite_id,p.property_level,version,JSON.stringify(rules),b.request_id,hash,op.actor.userId,stamp,...guard.args,p.id,op.ownerId,p.revision,p.worksite_id,p.property_level,op.ownerId,p.worksite_id,p.property_level,b.expected_pin_revision),
   database.prepare(`INSERT INTO lodging_inventory_rule_pins(owner_id,worksite_id,category,ruleset_id,revision,requires_client_acceptance,updated_by,updated_at)
    SELECT owner_id,worksite_id,category,id,?,?,?,? FROM lodging_inventory_rulesets WHERE id=?
    ON CONFLICT(owner_id,worksite_id,category) DO UPDATE SET ruleset_id=excluded.ruleset_id,revision=excluded.revision,requires_client_acceptance=excluded.requires_client_acceptance,updated_by=excluded.updated_by,updated_at=excluded.updated_at WHERE lodging_inventory_rule_pins.revision=?`)
    .bind(Number(b.expected_pin_revision)+1,b.requires_client_acceptance?1:0,op.actor.userId,stamp,id,b.expected_pin_revision),
  ]);}catch(e){const recovered=await replay();if(recovered)return recovered;throw e;}
  if(!created[0].meta.changes||!created[1].meta.changes)throw new RequestError('O imóvel ou a versão fixada mudou. Atualize antes de salvar.',409);
  await check(op,p);return reply({ruleset_id:id,version},201);
 }catch(e){return failure(e);}}
 return {GET,POST};
}
