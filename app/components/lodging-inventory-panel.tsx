'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {propertyLevelLabel} from '../../lib/property-capacity';
import {compareInventoryRules,inventoryItemKey,type InventoryItem,type InventoryRule} from '../../lib/lodging-inventory-model';
import type {PinnedInventoryRule} from '../../lib/lodging-inventory';

type Context={property:{id:string;revision:number;worksite_id:string|null;worksite_name?:string|null;property_level:string|null};pin:PinnedInventoryRule|null;can_administer:boolean};
async function readContext(propertyId:string,signal:AbortSignal):Promise<Context>{
 const response=await fetch('/api/lodging/inventory?'+new URLSearchParams({property_id:propertyId}),{cache:'no-store',credentials:'same-origin',signal});
 const body=await response.json() as Context&{error?:string};if(!response.ok)throw new Error(body.error||'Não foi possível consultar as regras.');
 if(!body||body.property?.id!==propertyId)throw new Error('As regras não correspondem a este imóvel.');return body;
}
export default function LodgingInventoryPanel({propertyId,sourceVersion,items}:{propertyId:string;sourceVersion:string;items:InventoryItem[]}){
 const [data,setData]=useState<Context|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[editing,setEditing]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{const controller=new AbortController();
  void readContext(propertyId,controller.signal).then(body=>{if(!controller.signal.aborted)setData(body);}).catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Consulta indisponível.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[propertyId,sourceVersion,refresh]);
 if(loading)return <p role="status">Consultando regras da obra e categoria…</p>;
 if(error)return <div role="alert"><p>{error}</p><button type="button" className="button secondary" onClick={()=>{setError('');setData(null);setLoading(true);setRefresh(n=>n+1);}}>Consultar regras novamente</button></div>;
 if(!data)return null;
 const {property,pin}=data,configured=!!property.worksite_id&&!!property.property_level;
 const comparison=pin?compareInventoryRules(pin.rules,items):[];
 return <section className="pf-standard" aria-label="Comparação com regras da obra">
  <h3>Regras da obra e categoria</h3>
  <button type="button" className="button secondary" disabled={editing} onClick={()=>{setData(null);setLoading(true);setError('');setRefresh(n=>n+1);}}>Atualizar regras</button>
  <p>{property.worksite_name||'Obra não informada'} · Categoria do imóvel: {propertyLevelLabel(property.property_level)}</p>
  {!configured?<p>Defina obra e categoria no cadastro do imóvel para consultar a lista aplicável.</p>:!pin?<p>Nenhuma versão de regras foi fixada para esta obra e categoria.</p>:<>
   <p><strong>Versão de regras {pin.version}</strong> · Aceite do cliente para liberação: {pin.requiresClientAcceptance?'exigido':'não exigido'}</p>
   <div className="pf-items">{comparison.map(({rule,checked,missing,status})=><article className="pf-item" key={rule.id}>
    <h4>{rule.label}</h4><p>{rule.blocking?'Regra impeditiva explícita':'Melhoria / conforto — tarefa sem bloqueio'}</p>
    <dl className="pf-quantities"><div><dt>Previsto pela regra</dt><dd>{rule.minimum}</dd></div><div><dt>Conferido</dt><dd>{checked??'Não conferido'}</dd></div><div><dt>Faltante</dt><dd>{status==='not_applicable'?'Não se aplica':missing===null?'Desconhecido':missing}</dd></div></dl>
    {status==='unknown'&&<p>Cadastre e confira as quantidades do item. Ausência de informação não equivale a zero.</p>}
   </article>)}</div>
   <p className="pf-help">Registre uma ocorrência para tratar a pendência. Somente uma regra impeditiva explícita pode fundamentar bloqueio; melhorias de conforto são tarefas.</p>
  </>}
  {data.can_administer&&configured&&!editing&&<button type="button" className="button secondary" onClick={()=>setEditing(true)}>{pin?'Definir nova versão de regras':'Definir regras desta obra e categoria'}</button>}
  {editing&&<InventoryRuleEditor key={pin?.rulesetId||'new'} data={data} items={items} onClose={()=>setEditing(false)} onSaved={()=>{setEditing(false);setError('');setData(null);setLoading(true);setRefresh(n=>n+1);}}/>}
 </section>;
}
type DraftRule=Omit<InventoryRule,'minimum'>&{minimum:string};
export function InventoryRuleEditor({data,items,onClose,onSaved}:{data:Context;items:InventoryItem[];onClose:()=>void;onSaved:()=>void}){
 const [rules,setRules]=useState<DraftRule[]>(()=>data.pin?.rules.map(r=>({...r,minimum:String(r.minimum)}))||[]);
 const [acceptance,setAcceptance]=useState(data.pin?.requiresClientAcceptance||false),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[requestId,setRequestId]=useState(()=>crypto.randomUUID());
 const options=[...new Map(items.map(item=>[inventoryItemKey(item),item.label])).entries()].map(([id,name])=>({id,name}));
 function changed(){setConfirmed(false);setRequestId(crypto.randomUUID());}
 function update(index:number,patch:Partial<DraftRule>){changed();setRules(rows=>rows.map((row,i)=>i===index?{...row,...patch}:row));}
 async function save(event:FormEvent){event.preventDefault();if(busy||!confirmed)return;setError('');
  if(!rules.length||rules.some(r=>!/^\d+$/.test(r.minimum)||!Number.isSafeInteger(Number(r.minimum)))){setError('Informe ao menos uma regra e seus mínimos inteiros.');return;}
  setBusy(true);try{
   const response=await fetch('/api/lodging/inventory/rules',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({property_id:data.property.id,property_revision:data.property.revision,expected_pin_revision:data.pin?.pinRevision||0,request_id:requestId,confirmed:true,rules:rules.map(r=>({...r,minimum:Number(r.minimum)})),requires_client_acceptance:acceptance})});
   const result=await response.json() as {error?:string;ruleset_id?:unknown;version?:unknown};if(!response.ok)throw new Error(result.error||'Não foi possível confirmar a versão.');
   if(typeof result.ruleset_id!=='string'||typeof result.version!=='number'||!Number.isSafeInteger(result.version)||result.version<1)throw new Error('A versão não pôde ser confirmada. Atualize antes de reenviar.');onSaved();
  }catch(cause){setError(cause instanceof Error?cause.message:'Não foi possível confirmar a versão.');}finally{setBusy(false);}
 }
 return <form onSubmit={save}>
  <p>Esta versão será aplicada à obra e categoria acima. As versões anteriores serão preservadas.</p>
  <fieldset disabled={busy}>
   {rules.map((rule,index)=><div className="pf-draft-item" key={rule.id}>
    <label className="field"><span>Item do inventário</span><select value={rule.item_key} onChange={e=>{const option=options.find(o=>o.id===e.target.value);update(index,{item_key:e.target.value,...(option?{label:option.name.slice(0,180)}:{})});}}>
     {!options.some(o=>o.id===rule.item_key)&&<option value={rule.item_key}>{rule.label} · item ainda não cadastrado neste imóvel</option>}
     {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
    </select></label>
    <label className="field"><span>Descrição da regra</span><input required value={rule.label} maxLength={180} onChange={e=>update(index,{label:e.target.value})}/></label>
    <label className="field"><span>Quantidade mínima por imóvel</span><input required type="number" min={0} max={100000} step={1} value={rule.minimum} onChange={e=>update(index,{minimum:e.target.value})}/></label>
    <label className="confirm"><input type="checkbox" checked={rule.blocking} onChange={e=>update(index,{blocking:e.target.checked})}/><span>Esta regra é impeditiva da vaga. Desmarcada: melhoria de conforto, sem bloqueio.</span></label>
    <button type="button" className="button secondary" onClick={()=>{changed();setRules(rows=>rows.filter((_,i)=>i!==index));}}>Remover regra desta nova versão</button>
   </div>)}
   <button type="button" className="button secondary" disabled={!options.length||rules.length>=100} onClick={()=>{changed();setRules(rows=>[...rows,{id:crypto.randomUUID(),item_key:options[0].id,label:options[0].name.slice(0,180),minimum:'',blocking:false}]);}}>Adicionar regra</button>
   {!options.length&&<p>Cadastre o item correspondente na mobília antes de definir uma regra.</p>}
   <label className="confirm"><input type="checkbox" checked={acceptance} onChange={e=>{changed();setAcceptance(e.target.checked);}}/><span>Exigir aceite do cliente após a revisão da ocorrência impeditiva.</span></label>
   <label className="confirm"><input required type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>Conferi obra, categoria, mínimos e efeito impeditivo de cada regra.</span></label>
  </fieldset>
  {error&&<p role="alert">{error} As regras do rascunho foram mantidas.</p>}
  <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" className="button" disabled={busy||!confirmed}>{busy?'Salvando…':'Fixar nova versão para a obra e categoria'}</button></div>
 </form>;
}
