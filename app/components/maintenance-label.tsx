'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ImageIcon,ScanLine} from 'lucide-react';
import {belemToday} from '../../lib/dashboard-period';
import {labelDisplayDate,labelNextDate} from '../../lib/label-data';
import {propertyNumber} from '../../lib/property-number';
import {prepareDocumentPhoto} from '../../lib/document-photo';
import type {MaintenanceLabel} from '../../lib/maintenance-label';
import PhotoFileControls from './photo-file-controls';
import './maintenance-label.css';

type Equipment={id:string;name:string;property_name:string;property_control_number?:number;location:string;serial?:string;revision:number;last_service_date?:string;due_date?:string};
export type SavedLabel={id:string;service_date:string;due_date:string;services:string;technician?:string;actor_name:string;scheduleUpdated:boolean};
type Props={
 equipment?:Equipment;items:Equipment[];lastDate?:string;lastDue?:string;busy:boolean;
 setBusy:(value:boolean)=>void;onClose:()=>void;onSaved:(notice:string)=>void;
};
const empty={performedOn:'',nextOn:'',services:'',technician:''};
const keys=Object.keys(empty) as (keyof typeof empty)[];
const fields={performedOn:'data do serviço',nextOn:'próxima manutenção',services:'serviços executados',technician:'responsável'};
const caption=(item:Equipment)=>[propertyNumber(item.property_control_number),item.property_name,item.location,item.name,item.id.slice(0,8).toUpperCase()].filter(Boolean).join(' · ');

export default function MaintenanceLabelForm({equipment,items,lastDate,lastDue,busy,setBusy,onClose,onSaved}:Props){
 const [id,setId]=useState(equipment?.id||'');
 const target=equipment||items.find(i=>i.id===id);
 const [photo,setPhoto]=useState<File>(),[preview,setPreview]=useState(''),[draft,setDraft]=useState(empty);
 const [read,setRead]=useState(''),[message,setMessage]=useState(''),[code,setCode]=useState('');
 const [error,setError]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [update,setUpdate]=useState(false),[extend,setExtend]=useState(false);
 const previous=lastDate||target?.last_service_date;
 const due=lastDue||target?.due_date;
 const older=!!previous&&!!draft.performedOn&&previous>draft.performedOn;
 const canUpdate=!!target&&!!photo&&!!draft.performedOn&&draft.performedOn<=belemToday()&&draft.nextOn>draft.performedOn&&!older;
 const extended=canUpdate&&draft.nextOn>labelNextDate(draft.performedOn);
 const current=useRef<AbortController|null>(null),sending=useRef(false),requestId=useRef('');
 const suggestions=useRef<Partial<typeof empty>>({});
 useEffect(()=>()=>current.current?.abort(),[]);
 useEffect(()=>{
  if(!photo)return;
  const url=URL.createObjectURL(photo);setPreview(url);
  return ()=>URL.revokeObjectURL(url);
 },[photo]);
 function changed(){setConfirmed(false);setUpdate(false);setExtend(false);requestId.current='';setError('');}
 function edit(key:keyof typeof empty,value:string){
  changed();delete suggestions.current[key];setDraft({...draft,[key]:value});
 }
 function manual(){
  current.current?.abort();current.current=null;setRead('');
  setMessage('Foto mantida. Preencha os campos manualmente.');
 }
 async function prepare(file:File,replace:boolean){
  if(current.current||sending.current)return;
  const controller=new AbortController();current.current=controller;
  changed();setRead(replace?'Preparando foto…':'Lendo etiqueta…');
  const values={...draft};
  let preparingPhoto=replace;
  try{
   if(replace){
    const ready=await prepareDocumentPhoto(file,controller.signal);
    if(controller.signal.aborted)return;
    for(const key of keys)if(suggestions.current[key]===values[key])values[key]='';
    suggestions.current={};setDraft({...values});setCode('');setPhoto(ready);file=ready;
   }
   preparingPhoto=false;
   setRead('Lendo os dados da etiqueta…');setMessage('');
   const {readMaintenanceLabelPhoto}=await import('../../lib/service-photo-ocr');
   const label:MaintenanceLabel=await readMaintenanceLabelPhoto(file,controller.signal);
   if(controller.signal.aborted)return;
   setCode(label.equipmentCode||'');
   const filled:string[]=[];
   for(const key of keys){
    const value=label[key];
    if(!value||values[key].trim()||label.conflicts.includes(key))continue;
    if(key==='performedOn'&&value>belemToday())continue;
    if(key==='nextOn'&&values.performedOn&&value<=values.performedOn)continue;
    suggestions.current[key]=values[key]=value;
    filled.push(fields[key]);
   }
   setDraft(values);
   const missing=keys.filter(k=>!values[k].trim()&&k!=='technician').map(k=>fields[k]);
   setMessage([filled.length?'Confira as sugestões de '+filled.join(', ')+'.':'Foto mantida. Nenhum novo campo preenchido.',
    label.conflicts.length?'Há informações conflitantes na etiqueta. Confira a foto.':'',
    missing.length?'Preencha '+missing.join(', ')+'.':''].filter(Boolean).join(' '));
  }catch(e){
   if(!controller.signal.aborted){
    if(preparingPhoto)setError((e as Error).message);
    else setMessage('Não foi possível ler a etiqueta. A foto foi mantida. Preencha os dados ou tente a leitura novamente.');
   }
  }finally{if(current.current===controller){current.current=null;setRead('');}}
 }
 async function save(event:FormEvent){
  event.preventDefault();
  if(current.current||sending.current||busy||!photo||!target||!confirmed)return;
  if(update&&(!canUpdate||extended&&!extend))return;
  if(!draft.services.trim()||!draft.performedOn||draft.performedOn>belemToday()||draft.nextOn<=draft.performedOn){
   setError('Confira os serviços e as datas. A próxima manutenção deve ser posterior à execução.');return;
  }
  sending.current=true;setBusy(true);setError('');
  try{
   const form=new FormData();
   requestId.current ||= crypto.randomUUID();
   const payload={action:'maintenance_label',equipment_id:target.id,equipment_revision:String(target.revision),
    request_id:requestId.current,service_date:draft.performedOn,due_date:draft.nextOn,
    services:draft.services,technician:draft.technician,confirmed:'yes'};
   for(const [key,value] of Object.entries(payload))form.set(key,value);
   if(update){
    form.set('update_schedule','yes');
    form.set('expected_service_date',previous||'');
    form.set('expected_due_date',due||'');
    if(extended&&extend)form.set('extend_interval','yes');
   }
   form.set('label_photo',photo);
   const response=await fetch('/api/control',{method:'POST',body:form});
   const saved=await response.json() as {id?:string;error?:string;alreadySaved?:boolean;scheduleUpdated?:boolean;scheduleNotice?:string};
   if(!response.ok||!saved?.id){setError(saved?.error||'Não foi possível confirmar o registro. Confira a ficha.');return;}
   onSaved(saved.alreadySaved?'Esta etiqueta já consta na ficha.':saved.scheduleNotice?saved.scheduleNotice:saved.scheduleUpdated?
    'Etiqueta salva. Próxima manutenção em '+labelDisplayDate(draft.nextOn)+'.':'Etiqueta incluída no histórico. A programação atual foi mantida.');
  }catch{setError('Sem confirmação do servidor. Mantenha a foto e tente salvar novamente.');}
  finally{sending.current=false;setBusy(false);}
 }
 const differentCode=code&&target&&![target.id,target.id.slice(0,8),target.serial].some(v=>v?.toUpperCase()===code.toUpperCase());
 return <form onSubmit={save} className="ac-label-form">
  <p className="muted">Fotografe a etiqueta de manutenção inteira, de frente e sem reflexo. Confira os campos antes de salvar.</p>
  {equipment?<p className="inline-note">{caption(equipment)}</p>:<label className="field"><span>Equipamento</span>
   <select required value={id} disabled={busy} onChange={e=>{changed();setId(e.target.value);}}>
    <option value="">Selecione o imóvel e o aparelho</option>
    {items.map(item=><option key={item.id} value={item.id}>{caption(item)}</option>)}
   </select></label>}
  <div className="ac-label-capture">
   {preview&&<img src={preview} alt="Foto da etiqueta de manutenção para conferência"/>}
   <PhotoFileControls cameraLabel={photo?'Tirar outra foto':'Tirar foto da etiqueta'} fileLabel="Escolher foto"
    accept="image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={busy||!!read}
    onSelect={input=>{const file=input.files?.[0];input.value='';if(file)return prepare(file,true);}}/>
   {read?<div className="form-actions"><span role="status">{read}</span>{read.startsWith('Lendo')&&<button type="button" className="text-button" onClick={manual}>Preencher à mão</button>}</div>:
    photo&&<button type="button" className="text-button" disabled={busy} onClick={()=>prepare(photo,false)}><ScanLine size={16}/>Ler novamente</button>}
   {!read&&message&&<p role="status" className="muted">{message}</p>}
   {code&&<p className="inline-note">Código lido na etiqueta · {code}{differentCode?' — difere do cadastro. Confira se escolheu o aparelho certo.':''}</p>}
  </div>
  <fieldset disabled={busy||!!read}>
   <label className="field"><span>Serviços executados</span><textarea required rows={3} maxLength={4000} value={draft.services} onChange={e=>edit('services',e.target.value)}/></label>
   <div className="two-col">
    <label className="field"><span>Data do serviço</span><input required type="date" max={belemToday()} value={draft.performedOn} onChange={e=>edit('performedOn',e.target.value)}/></label>
    <label className="field"><span>Próxima manutenção</span><input required type="date" value={draft.nextOn} onChange={e=>edit('nextOn',e.target.value)}/></label>
   </div>
   {!draft.nextOn&&draft.performedOn&&labelNextDate(draft.performedOn)&&<button type="button" className="text-button" onClick={()=>edit('nextOn',labelNextDate(draft.performedOn))}>Usar intervalo padrão de 90 dias</button>}
   <label className="field"><span>Responsável pelo serviço (opcional)</span><input maxLength={120} autoComplete="off" value={draft.technician} onChange={e=>edit('technician',e.target.value)}/></label>
   <p className="muted">{older?'O aparelho já tem um serviço mais recente. Esta etiqueta ficará apenas no histórico.':'Por padrão, a foto e os dados ficam no histórico e a agenda é mantida.'} Para uma nova limpeza com fotos e checklist, use “Registrar limpeza”.</p>
   {canUpdate&&<>
    <label className="ac-label-confirm"><input type="checkbox" checked={update} onChange={e=>{changed();setUpdate(e.target.checked);}}/>
     <span>Usar esta limpeza como referência da agenda<br/><small>Vencimento atual · {labelDisplayDate(due||'')}<br/>Na etiqueta · {labelDisplayDate(draft.nextOn)}</small></span>
    </label>
    {update&&<p className="inline-note">Confirme apenas se houve limpeza. Um novo ciclo pode exigir indicar novamente o responsável pelo próximo serviço. A limpeza confirmada no mesmo dia tem prioridade.</p>}
    {update&&extended&&<label className="ac-label-confirm"><input type="checkbox" required checked={extend} onChange={e=>{requestId.current='';setConfirmed(false);setExtend(e.target.checked);}}/>Conferi que o intervalo até {labelDisplayDate(draft.nextOn)} supera os 90 dias do padrão.</label>}
   </>}
   <label className="ac-label-confirm"><input type="checkbox" required disabled={!photo||!target} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Conferi o aparelho, os serviços e as datas da etiqueta.</label>
  </fieldset>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="form-actions">
   <button className="button secondary" type="button" onClick={onClose} disabled={busy}>Cancelar</button>
   <button className="button" type="submit" disabled={busy||!!read||!photo||!target||!confirmed||update&&(!canUpdate||extended&&!extend)}>{busy?'Salvando…':update?'Salvar e atualizar agenda':'Salvar no histórico'}</button>
  </div>
 </form>;
}

export function MaintenanceLabelHistory({equipmentId,labels,onView,currentId}:{equipmentId:string;labels:SavedLabel[];onView:(url:string)=>void;currentId?:string}){
 if(!labels.length)return null;
 return <section className="panel history"><div className="section-heading"><h2>Etiquetas de manutenção</h2><span className="count">{labels.length}</span></div>
  {labels.map(row=><article key={row.id} className="history-item ac-label-record">
   <div><h3>{labelDisplayDate(row.service_date)}{row.technician?' · '+row.technician:''}</h3>
    <p>{row.services}</p><p>Próxima manutenção indicada · {labelDisplayDate(row.due_date)}</p>
    <p className="muted">{row.id===currentId?'Referência da agenda':'Histórico'}{row.actor_name?' · Registrada por '+row.actor_name:''}</p>
   </div>
   <button className="button secondary" type="button" onClick={()=>onView('/api/equipment-photo/'+encodeURIComponent(equipmentId)+'?label='+encodeURIComponent(row.id))}><ImageIcon size={17}/>Ver etiqueta</button>
  </article>)}
 </section>;
}
