'use client';
import {useCallback,useEffect,useRef,useState,useId,type FormEvent} from 'react';
import {BedDouble,X} from 'lucide-react';
import type {OccupancyDetail} from '../../lib/occupancy';

const key=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pt-BR');
type Row={name:string;capacity:string};
type BatchProperty=Pick<OccupancyDetail['property'],'id'|'name'|'address'|'revision'|'archived_at'|'state_code'|'worksite_id'|'worksite_name'> & {scope_version:number};
type Catalog={property:BatchProperty;rooms:{property_id:string;name:string}[]};
function validCatalog(value:unknown,propertyId:string):value is Catalog{
 const result=value as Partial<Catalog>|null,p=result?.property;
 return !!p&&p.id===propertyId&&p.archived_at===null&&typeof p.name==='string'&&typeof p.address==='string'
  &&Number.isSafeInteger(p.revision)&&p.revision>=0&&Number.isSafeInteger(p.scope_version)&&p.scope_version>=0
  &&Array.isArray(result?.rooms)&&result.rooms.every(r=>r?.property_id===propertyId&&typeof r.name==='string');
}
function capacity(s:string){return s===''?null:/^\d+$/.test(s)&&Number(s)<=200?Number(s):undefined;}

export default function OccupancyRoomBatch({data,onClose,onSaved}:{data:OccupancyDetail;onClose:()=>void;onSaved:(count:number)=>void}){
 const [quantity,setQuantity]=useState(''),[defaultCapacity,setDefaultCapacity]=useState(''),[rows,setRows]=useState<Row[]>([]);
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),pending=useRef<AbortController|null>(null),request=useRef<{fingerprint:string;body:string}|null>(null);
 const title=useId(),propertyId=data.property.id;
 const [catalog,setCatalog]=useState<Catalog|null>(null),[checking,setChecking]=useState(true);
 const [notice,setNotice]=useState('');
 const lookup=useRef<AbortController|null>(null),draftScope=useRef<BatchProperty|null>(null);
 const refresh=useCallback(async(message='')=>{
  lookup.current?.abort();
  const ctrl=new AbortController();lookup.current=ctrl;
  setChecking(true);setCatalog(null);setConfirmed(false);setError('');setNotice('');
  try{
   const res=await fetch('/api/occupancy?property_id='+encodeURIComponent(propertyId)+'&catalog=room_batch',{
    cache:'no-store',credentials:'same-origin',signal:ctrl.signal,
   });
   const result=await res.json() as unknown;
   if(ctrl.signal.aborted)return;
   if(!res.ok){
    const issue=(result as {error?:unknown}|null)?.error;
    throw new Error(typeof issue==='string'?issue:'Não foi possível conferir o cadastro do imóvel.');
   }
   if(!validCatalog(result,propertyId))throw new Error('Não foi possível confirmar o imóvel e os quartos ativos.');
   const prior=draftScope.current,p=result.property;
   if(prior&&(p.id!==prior.id||p.state_code!==prior.state_code||p.worksite_id!==prior.worksite_id||p.scope_version!==prior.scope_version)){
    throw new Error('A UF ou a obra mudou. Feche este lote e confira o vínculo do imóvel antes de iniciar outro.');
   }
   setCatalog(result);setNotice(message);
  }catch(e){
   if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Não foi possível consultar o imóvel.');
  }finally{if(!ctrl.signal.aborted){lookup.current=null;setChecking(false);}}
 },[propertyId]);
 useEffect(()=>{
  const el=dialog.current;el?.showModal();void refresh();
  return ()=>{lookup.current?.abort();pending.current?.abort();el?.close();};
 },[refresh]);
 const current=catalog?.property.id===propertyId?catalog:null;
 const limit=current?Math.max(0,Math.min(30,200-current.rooms.length)):0;
 const existing=new Set(current?.rooms.map(r=>key(r.name)));
 const collation=new Set(existing);
 const rowIssues=rows.map(row=>{const name=key(row.name);const issue=!name?'Informe o nome.':name.length>100?'Use até 100 caracteres.':collation.has(name)?'Nome já usado neste imóvel ou no lote.':capacity(row.capacity)===undefined?'Use de 0 a 200.':'';collation.add(name);return issue;});
 const total=rows.reduce((sum,row)=>sum+(capacity(row.capacity)??0),0), unknown=rows.filter(row=>row.capacity==='').length;
 function close(){if(pending.current)return;if(uncertain&&!window.confirm('O envio não foi confirmado. Fechar e atualizar para conferir os quartos salvos?'))return;
  if(!uncertain&&rows.length&&!window.confirm('Fechar sem salvar os quartos deste lote?'))return;onClose();}
 function generate(){
  if(pending.current||lookup.current||uncertain||!current||limit<2)return;
  const n=Number(quantity);
  if(!/^\d+$/.test(quantity)||n<2||n>limit){setError('Informe de 2 a '+limit+' quartos por lote.');return;}
  if(capacity(defaultCapacity)===undefined){setError('Informe de 0 a 200 vagas por quarto ou deixe em branco.');return;}
  if(rows.length&&!window.confirm('Substituir a lista em revisão por uma nova?'))return;
  const next:Row[]=[];
  for(let i=1;next.length<n;i++){const name='Quarto '+String(i).padStart(2,'0');if(!existing.has(key(name)))next.push({name,capacity:defaultCapacity});}
  draftScope.current=current.property;
  setRows(next);setConfirmed(false);setError('');setNotice('');
 }
 function edit(index:number,field:keyof Row,value:string){if(pending.current||uncertain)return;setRows(items=>items.map((row,i)=>i===index?{...row,[field]:value}:row));setConfirmed(false);setError('');}
 async function submit(e:FormEvent){
  e.preventDefault();if(pending.current||lookup.current||!current)return;
  if(rows.length<2||rows.length>limit||rowIssues.some(Boolean)||!confirmed){setError('Revise a lista e confirme os dados para salvar.');return;}
  const fingerprint=JSON.stringify({action:'room_create_batch',property_id:current.property.id,property_revision:current.property.revision,confirmed:true,rooms:rows.map(r=>({name:r.name,capacity:capacity(r.capacity)}))});
  if(request.current?.fingerprint!==fingerprint)request.current={fingerprint,body:JSON.stringify({...JSON.parse(fingerprint),request_id:crypto.randomUUID()})};
  const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setError('');let rejected=false;
  try{
   const res=await fetch('/api/occupancy',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',signal:ctrl.signal,body:request.current.body});
   rejected=[400,401,403,404,413,422,429].includes(res.status);
   const parsed:unknown=await res.json();
   const result=parsed&&typeof parsed==='object'?parsed as Record<string,unknown>:null;
   if(ctrl.signal.aborted)return;
   // Only a definite rejection can start a new confirmation. An uncertain write
   // must be retried with the original body and idempotency key.
   if(res.status===409&&(result?.code==='property_changed'||result?.code==='batch_conflict')){
    request.current=null;setUncertain(false);
    void refresh('Cadastro atualizado. Mantivemos os nomes e as vagas. Revise o lote e confirme novamente.');
    return;
   }
   if(!res.ok||typeof result?.id!=='string'||result?.revision!==1)throw new Error(typeof result?.error==='string'?result.error:'Não foi possível confirmar o salvamento do lote.');
   if(!ctrl.signal.aborted)onSaved(rows.length);
  }catch(cause){if(!ctrl.signal.aborted){setUncertain(!rejected);setError(cause instanceof Error?cause.message:'Não foi possível salvar os quartos.');}}
  finally{pending.current=null;if(!ctrl.signal.aborted)setBusy(false);}
 }
 return <dialog ref={dialog} className="occ-editor" aria-labelledby={title} onCancel={e=>{e.preventDefault();close();}}>
  <div className="occ-section-heading"><div><span className="occ-kicker">{current?.property.name??data.property.name}</span><h2 id={title}>Cadastrar quartos em lote</h2></div><button type="button" className="button icon-edit" disabled={busy} onClick={close} aria-label="Fechar"><X size={21} aria-hidden="true"/></button></div>
  <form onSubmit={submit} noValidate>
   {current&&<p className="occ-help">{[current.property.address,current.property.state_code,current.property.worksite_name].filter(Boolean).join(' · ')}</p>}
   {checking&&!rows.length&&<p role="status">Conferindo o imóvel e os quartos…</p>}
   <fieldset className="occ-form-fields" disabled={busy||uncertain||!current||limit<2}>
    <p className="occ-help">Gere vários quartos para este imóvel e ajuste só os que forem diferentes.</p>
    <label className="field"><span>Quantidade de quartos</span><input type="number" min={2} max={limit} step={1} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="Ex.: 6"/></label>
    <label className="field"><span>Vagas por quarto</span><input type="number" min={0} max={200} step={1} inputMode="numeric" value={defaultCapacity} onChange={e=>setDefaultCapacity(e.target.value)} placeholder="A confirmar"/><small>Em branco: capacidade a confirmar. Zero: sem vagas.</small></label>
    <button type="button" className="button secondary" disabled={!current||limit<2} onClick={generate}>Gerar lista de quartos</button>
    {rows.length>0&&<>
     <div className="occ-form-context"><BedDouble size={19} aria-hidden="true"/><div><strong>{rows.length} quartos · {total} vagas informadas</strong>{unknown>0&&<span>{unknown} com capacidade a confirmar</span>}</div></div>
     {rows.map((row,i)=><fieldset key={i} className="occ-form-fields"><legend>Quarto do lote {i+1}</legend>
      <label className="field"><span>Nome</span><input maxLength={100} value={row.name} onChange={e=>edit(i,'name',e.target.value)}/></label>
      <label className="field"><span>Vagas</span><input type="number" min={0} max={200} step={1} inputMode="numeric" value={row.capacity} placeholder="A confirmar" onChange={e=>edit(i,'capacity',e.target.value)}/></label>
      {!!rowIssues[i]&&<p className="occ-help">{rowIssues[i]}</p>}
     </fieldset>)}
     {checking&&<p role="status">Atualizando o cadastro sem apagar o lote…</p>}
     {notice&&<div className="occ-info" role="status">{notice} <strong>{current?.property.name}</strong> · {current?.property.address}</div>}
     {rowIssues.some(Boolean)&&<p className="occ-error" role="alert">Revise os quartos com aviso antes de confirmar o lote.</p>}
     <label className="occ-check occ-final-check"><input type="checkbox" checked={confirmed} disabled={!current||rows.length>limit||rowIssues.some(Boolean)} onChange={e=>{setConfirmed(e.target.checked);setNotice('');}}/><span>Conferi os nomes e as vagas informadas deste lote.</span></label>
    </>}
   </fieldset>
   {current&&(limit<2||rows.length>limit)&&<p className="occ-error" role="alert">{limit<2?'O limite de 200 quartos não permite outro lote.':'Este imóvel aceita mais '+limit+' quartos. Reduza a quantidade e gere a lista novamente.'}</p>}
   {error&&<div className="occ-error" role="alert"><p>{error}</p>{uncertain&&<p>Tente novamente para conferir o mesmo lote, sem duplicar.</p>}
    {!current&&!checking&&<button type="button" className="button secondary" onClick={()=>void refresh(rows.length?'Lote preservado. Revise os dados e confirme novamente.':'')}>Atualizar cadastro</button>}
   </div>}
   <div className="occ-form-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>{uncertain?'Fechar e atualizar':'Cancelar'}</button><button type="submit" className="button" disabled={busy||!current||!confirmed||!rows.length||rows.length>limit||rowIssues.some(Boolean)}>{busy?'Salvando…':uncertain?'Tentar novamente':'Salvar '+(rows.length||'os')+' quartos'}</button></div>
  </form>
 </dialog>;
}
