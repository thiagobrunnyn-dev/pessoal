'use client';
import PropertyCapacitySummary from './property-capacity-summary';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Camera,X} from 'lucide-react';
import {PropertyFrontPhotoPicker} from './property-details-fields';
import {prepareProfilePhoto} from '../pessoas/profile-photo';
import {propertyCountLabel} from '../../lib/property-details';
import {propertyTypeLabel} from '../../lib/property-type';
import './property-detail-facade.css';
type Row=Record<string,any>;
export default function PropertyFrontPhotoCard({data,onSaved,facadeTargetId}:{data:Row;onSaved:()=>void|Promise<void>;facadeTargetId?:string}){
 const [editing,setEditing]=useState(false),[file,setFile]=useState<File|null>(null),[preparing,setPreparing]=useState(false),[busy,setBusy]=useState(false),[reason,setReason]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [facadeTarget,setFacadeTarget]=useState<HTMLElement|null|undefined>(undefined);
 useEffect(()=>{setFacadeTarget(facadeTargetId?document.getElementById(facadeTargetId):null);},[facadeTargetId]);
 const pending=useRef<{requestId:string;propertyId:string}|null>(null);
 const sending=useRef(false),alive=useRef(true),request=useRef(crypto.randomUUID()),expected=useRef<number>(data.revision),latest=useRef(data),dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);latest.current=data;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{if(editing&&dialog.current&&!dialog.current.open)dialog.current.showModal();},[editing]);
 useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(file||busy||preparing){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[file,busy,preparing]);
 function pick(next:File|null){pending.current=null;setFile(next);setError('');setNotice('');request.current=crypto.randomUUID();expected.current=latest.current.revision;}
 function finish(){dialog.current?.close();setEditing(false);trigger.current?.focus();}
 function close(){if(busy)return;if((file||preparing)&&!confirm('Fechar sem enviar a foto selecionada?'))return;finish();pick(null);setPreparing(false);setReason('');}
 // Only resume a submission explicitly started by the user in this open card.
 // Never replay a permission error or a stale revision on reconnection.
 useEffect(()=>{
  function online(){
   const queued=pending.current;
   if(!queued||!alive.current||sending.current||!editing||!file||!data.can_edit_photo||
    queued.propertyId!==data.id||queued.requestId!==request.current)return;
   pending.current=null;
   void save();
  }
  window.addEventListener('online',online);
  return ()=>window.removeEventListener('online',online);
 },[editing,file,preparing,busy,data.id,data.can_edit_photo,reason]);
 async function save(){
  if(!file||busy||preparing||sending.current||!data.can_edit_photo)return;
  pending.current=null;
  sending.current=true;
  setBusy(true);setError('');
  const form=new FormData();form.set('property_id',data.id);form.set('expected_revision',String(expected.current));form.set('request_id',request.current);form.set('front_photo',file);form.set('reason',reason);form.set('confirmed','yes');
  try{const r=await fetch('/api/property-front-photo',{method:'POST',body:form});
   const result=await r.json().catch(()=>null) as Row|null;
   if(!r.ok)throw new Error(result?.error||'Não foi possível salvar a foto. Confira o acesso e os dados.');
   if(!result?.front_photo?.id)throw new SyntaxError('Resposta sem confirmação da foto.');
   if(result.id!==data.id)throw new Error('A confirmação não corresponde a este imóvel. Confira a ficha antes de tentar de novo.');
   if(!alive.current||latest.current.id!==data.id)return;setFile(null);finish();setReason('');setNotice(result.alreadySaved?'Sincronizado. Envio já registrado. A ficha será atualizada.':'Sincronizado. Foto da fachada salva.');request.current=crypto.randomUUID();
   try{await onSaved();}catch{if(alive.current)setNotice('Sincronizado. Reabra a ficha para ver a nova foto.');}}
  catch(e){
   if(!alive.current||latest.current.id!==data.id)return;
   if(e instanceof TypeError||e instanceof SyntaxError){
    pending.current={requestId:request.current,propertyId:data.id};
    setError('Pendente de confirmação. Mantenha a ficha aberta. Ao reconectar, o envio será retomado. Você também pode tentar salvar de novo.');
   }else setError('Erro no envio. '+(e as Error).message);
  }
  finally{sending.current=false;if(alive.current)setBusy(false);}
 }
 const PhotoHeading=facadeTarget?'h2':'h3';
 const photo=<>
  <div className="property-facade-heading"><PhotoHeading>Foto da fachada</PhotoHeading>
  {data.can_edit_photo&&<button ref={trigger} type="button" className="button secondary" onClick={()=>{expected.current=data.revision;setNotice('');setEditing(true);}}><Camera size={17}/>{data.front_photo?'Trocar foto da fachada':'Adicionar foto da fachada'}</button>}
  </div>
  {data.front_photo?<><a href={data.front_photo.path} target="_blank" rel="noopener noreferrer" aria-label="Ampliar foto privada da fachada"><img src={data.front_photo.path} alt="Foto da frente do imóvel" width={240} height={160} loading={facadeTarget?'eager':'lazy'} decoding="async" style={{maxWidth:'100%',objectFit:'contain'}}/></a><p className="muted">Foto registrada em {new Date(data.front_photo.created_at).toLocaleString('pt-BR',{timeZone:'America/Belem'})} (Belém).</p></>:<>{!data.can_edit_photo&&<p className="muted">Foto da fachada indisponível.</p>}</>}
  {notice&&<p className="visit-success" role="status">{notice}</p>}
 </>;
 return <div className="clean-inset no-print">
  {facadeTarget?createPortal(<section className="panel property-detail-facade-panel no-print" aria-label="Foto da fachada">{photo}</section>,facadeTarget):facadeTargetId&&facadeTarget===undefined?null:photo}
  <h3>Características do imóvel</h3><dl className="property-characteristics"><div><dt>Tipo</dt><dd>{propertyTypeLabel(data.property_type)}</dd></div><div><dt>Quartos</dt><dd>{propertyCountLabel(data.bedrooms??null)}</dd></div><div><dt>Banheiros</dt><dd>{propertyCountLabel(data.bathrooms??null)}</dd></div></dl>
  <PropertyCapacitySummary data={data}/>
  {editing&&createPortal(<dialog ref={dialog} className="modal facade-dialog no-print" aria-label="Foto privada da fachada" onCancel={e=>{e.preventDefault();close();}}>
   <header><div><h2>Foto da fachada</h2><p className="muted">{data.name}</p></div><button type="button" className="close" disabled={busy} onClick={close} aria-label="Fechar foto da fachada"><X size={22}/></button></header>
   <PropertyFrontPhotoPicker file={file} onChange={pick} onPreparingChange={setPreparing} preparePhoto={prepareProfilePhoto} disabled={busy||!data.can_edit_photo}/>
   <p className="muted">A foto fica privada para a gestão autorizada. Evite pessoas e documentos; metadados pessoais de localização são removidos. Escolher a imagem não envia o arquivo.</p>
   {/* A revisão fica vinculada à seleção da foto. Mudar o motivo só renova a chave de envio. */}
   <label className="field"><span>{data.front_photo?'Motivo da troca da foto':'Observação da foto (opcional)'}</span><input value={reason} maxLength={1000} disabled={busy} onChange={e=>{pending.current=null;setError('');setReason(e.target.value);request.current=crypto.randomUUID();}}/></label>
   {file&&!error&&<p className="muted" role="status">{busy?'Sincronizando foto…':'Pendente de envio. Mantenha esta janela aberta até confirmar.'}</p>}
   {error&&<p className="error" role="alert">{error} A foto selecionada foi mantida. Se a ficha mudou, cancele a seleção, atualize os dados e confira novamente.</p>}
   <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>Cancelar</button><button type="button" className="button" disabled={busy||preparing||!file||!data.can_edit_photo||!!data.front_photo&&!reason.trim()} onClick={save}>{busy?'Enviando foto…':'Salvar foto da fachada'}</button></div>
  </dialog>,document.body)}
 </div>;
}
