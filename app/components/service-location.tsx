'use client';
import {CompanyAvatar,IdentityAvatar} from './identity-avatar';
import {uppercasePropertyText} from '../../lib/property-text';
import './property-text.css';
import PropertyFrontPhotoCard from './property-front-photo-card';
import {propertyNumber} from '../../lib/property-number';
import {useEffect,useRef,useState} from 'react';
import {ExternalLink,MapPin,Navigation,X} from 'lucide-react';
import CorrectionButton from './correction-button';
import PropertyMap from './property-map';
import {validMapPoint} from '../../lib/google-maps-browser';
export function ServiceLocationField({disabled=false}:{disabled?:boolean}){
 const [point,setPoint]=useState<Record<string,any>>({status:'not_informed'}),[busy,setBusy]=useState(false);const generation=useRef(0);useEffect(()=>()=>{generation.current++;},[]);
 function skip(){generation.current++;setBusy(false);setPoint({status:'not_informed'});}
 function capture(){const current=++generation.current;setPoint({status:'not_informed'});if(!navigator.geolocation){setPoint({status:'unavailable'});return;}setBusy(true);navigator.geolocation.getCurrentPosition(position=>{if(current!==generation.current)return;setBusy(false);setPoint({status:'provided',latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy_m:position.coords.accuracy,captured_at:new Date(position.timestamp).toISOString(),consent:true});},error=>{if(current!==generation.current)return;setBusy(false);setPoint({status:error.code===1?'denied':'unavailable'});},{enableHighAccuracy:true,timeout:12000,maximumAge:0});}
 return <fieldset className="clean-inset service-location"><legend>Localização pontual (opcional)</legend><input type="hidden" name="service_location" value={JSON.stringify(point)}/><p className="muted">Ao tocar no botão, você autoriza uma consulta à posição deste dispositivo. Se permitir, coordenadas, precisão e horário serão salvos junto deste registro, visíveis apenas a Proprietário de exemplo e aos gestores aprovados. Não há acompanhamento contínuo. Você pode negar ou continuar sem informar.</p><div className="form-actions"><button type="button" className="button secondary" disabled={disabled||busy} onClick={capture}><Navigation size={17}/>{busy?'Consultando posição…':'Registrar minha localização'}</button>{(busy||point.status!=='not_informed')&&<button type="button" className="text-button" disabled={disabled} onClick={skip}><X size={16}/>{busy?'Continuar sem localização':'Remover localização deste registro'}</button>}</div><p className="location-status" role="status">{point.status==='provided'?`${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)} · precisão aproximada: ${Math.round(point.accuracy_m)} m`:point.status==='denied'?'Permissão negada. Você pode salvar o serviço normalmente.':point.status==='unavailable'?'Posição indisponível. Você pode salvar o serviço normalmente.':busy?'Aguarde a resposta do navegador ou continue sem localização.':'Localização não informada.'}</p>{point.status==='provided'&&<small>Capturada em {new Date(point.captured_at).toLocaleString('pt-BR',{timeZone:'America/Belem'})} (Belém). Não comprova presença nem execução; pode ser removida antes de salvar.</small>}</fieldset>;
}
export function LocationHistory({value}:{value?:Record<string,any>}){if(!value)return <p className="muted location-status"><MapPin size={14}/>Este registro não possui informação de localização.</p>;return <div className="location-history"><strong><MapPin size={15}/>Localização do registro · gestão</strong>{value.status==='provided'?<><p>{Number(value.latitude).toFixed(6)}, {Number(value.longitude).toFixed(6)}</p><small>Precisão aproximada: {Math.round(value.accuracy_m)} m · captura informada em {new Date(value.captured_at).toLocaleString('pt-BR',{timeZone:'America/Belem'})} (Belém)</small><p className="muted">Posição informada pelo dispositivo, sem verificação de presença. O horário da captura é separado do horário declarado do serviço.</p></>:<p>{{denied:'Permissão negada na captura.',unavailable:'Localização indisponível no dispositivo.',not_informed:'Localização não informada.'}[value.status as string]||'Localização não informada.'}</p>}</div>;}
export function PropertyLocation({propertyId,onChanged,title="Ficha do imóvel",showFurnitureLink=true,facadeTargetId}:{propertyId:string;onChanged?:()=>void|Promise<void>;title?:string;showFurnitureLink?:boolean;facadeTargetId?:string}){
 const [details,setData]=useState<Record<string,any>|null>(null),[edit,setEdit]=useState(false),[mapOpen,setMapOpen]=useState(false);
 const [latitude,setLatitude]=useState(''),[longitude,setLongitude]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const loadGeneration=useRef(0),pointRequest=useRef(crypto.randomUUID()),saving=useRef(false);
 const data=details?.id===propertyId?details:null;
 async function load(){
  const generation=++loadGeneration.current;
  setError('');setNotice('');
  try{
   const r=await fetch('/api/property-location?id='+encodeURIComponent(propertyId),{cache:'no-store'});
   const d=await r.json() as Record<string,any>;
   if(generation!==loadGeneration.current)return;
   if(!r.ok||d.id!==propertyId)throw new Error(d.error||'Não foi possível consultar a ficha.');
   setData(d);setLatitude(String(d.latitude??''));setLongitude(String(d.longitude??''));
   return d;
  }catch(e){
   if(generation===loadGeneration.current){setData(null);setError((e as Error).message||'Não foi possível consultar a ficha.');}
  }
 }
 useEffect(()=>{
  setData(null);setEdit(false);setMapOpen(false);setBusy(false);saving.current=false;
  void load();
  return()=>{loadGeneration.current++;pointRequest.current=crypto.randomUUID();};
 },[propertyId]);
 async function save(latValue=latitude,lonValue=longitude,accuracy:number|null=null){
  if(saving.current||!data||data.canEdit===false)return false;
  const requestId=pointRequest.current;
  let confirmed=false;
  saving.current=true;setBusy(true);setError('');setNotice('');
  try{
   const lat=latValue.trim()===''?null:Number(latValue.replace(',','.'));
   const lon=lonValue.trim()===''?null:Number(lonValue.replace(',','.'));
   if((lat===null)!==(lon===null)||lat!==null&&lon!==null&&!validMapPoint({latitude:lat,longitude:lon,accuracy_m:accuracy})){
    throw new Error('Confira a latitude e a longitude ou deixe as duas em branco para remover o ponto.');
   }
   const r=await fetch('/api/property-location',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({property_id:propertyId,expected_revision:data.revision,request_id:requestId,latitude:lat,longitude:lon,accuracy_m:accuracy})});
   const d=await r.json() as {id?:string;error?:string};
   if(requestId!==pointRequest.current)return false;
   if(!r.ok||d.id!==propertyId)throw new Error(d.error||'Não foi possível confirmar a gravação. Confira a ficha antes de tentar novamente.');
   confirmed=true;
   setEdit(false);setMapOpen(false);
   const saved=await load();
   if(requestId!==pointRequest.current)return false;
   if(!saved)setError('O ponto foi salvo, mas a ficha não pôde ser consultada. Atualize a ficha para conferir.');
   else if(saved.latitude!==lat||saved.longitude!==lon)setError('A localização foi alterada novamente. Confira o ponto atual na ficha.');
   else setNotice(lat===null?'Ponto removido. Sem localização cadastrada.':'Ponto salvo e conferido na ficha.');
   try{await onChanged?.();}catch{if(saved&&requestId===pointRequest.current)setError('A localização foi salva. Atualize o painel para conferir os demais dados.');}
   return true;
  }catch(e){
   if(requestId===pointRequest.current)setError(e instanceof TypeError?'Não foi possível confirmar o salvamento. Confira a conexão e tente novamente com o mesmo ponto.':(e as Error).message);
   return false;
  }finally{
   if(requestId===pointRequest.current){
    if(confirmed)pointRequest.current=crypto.randomUUID();
    saving.current=false;setBusy(false);
   }
  }
 }
 const hasPoint=validMapPoint(data);
 const query=hasPoint?data!.latitude+','+data!.longitude:data?.address?.trim();
 const map=query?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(query):'';
 const name=data?.name?.trim()||'',address=data?.address?.trim()||'';
 const displayName=name&&address.toLocaleLowerCase('pt-BR').startsWith(name.toLocaleLowerCase('pt-BR'))?'':name;
 return <section className="panel property-location no-print">
  <div className="section-heading property-sheet-heading"><div><h2>{title}</h2>{data&&<p className="muted">{propertyNumber(data.control_number)?'IMÓVEL '+propertyNumber(data.control_number):''}{displayName?' · '+uppercasePropertyText(displayName):''}</p>}<p className="property-address-line">{uppercasePropertyText(address)}</p></div>{data&&data.canEdit!==false&&<CorrectionButton entity="property" id={propertyId} label="Editar imóvel" iconOnly={false} ariaLabel="Editar imóvel, endereço, tipo, quartos e banheiros" onSaved={async()=>{await load();await onChanged?.();}}/>}</div>
  {data&&<>
   {showFurnitureLink&&<a className="text-button property-furniture-link" href={'/imoveis/'+encodeURIComponent(propertyId)+'#mobilia'}>Ver mobília e fotos do imóvel</a>}
   <div className="property-catalog-summary"><dl><div><dt>Empresa</dt><dd className="property-identity-value"><CompanyAvatar name={data.client_name||''}/><span>{uppercasePropertyText(data.client_name||'Não informada')}</span></dd></div><div><dt>Centro de custo / obra</dt><dd>{uppercasePropertyText(data.cost_center_name||'Não informado')}</dd></div><div><dt>Zelador responsável</dt><dd className="property-identity-value"><IdentityAvatar name={data.caretaker_name||''} src={data.caretaker_photo_path}/><span>{uppercasePropertyText(data.caretaker_name||'Não informado')}{data.caretaker_status==='archived'?' · ARQUIVADO':''}</span></dd></div></dl>{data.can_edit_caretaker&&<CorrectionButton entity="property_caretaker" id={propertyId} label="Escolher zelador" iconOnly={false} onSaved={async()=>{await load();}}/>}</div>
   <PropertyFrontPhotoCard key={propertyId} data={data} facadeTargetId={facadeTargetId} onSaved={async()=>{await load();await onChanged?.();}}/>
   <p className="location-status" role="status"><MapPin size={17} aria-hidden="true"/>{notice||(hasPoint?'Localização cadastrada.':'Sem localização cadastrada.')}</p>
   <div className="property-map-actions">
    {data.canEdit!==false&&<button type="button" className="button secondary" onClick={()=>{setError('');setNotice('');setMapOpen(true);}} disabled={busy}><MapPin size={17}/>{hasPoint?'Ajustar localização':'Escolher ponto no mapa'}</button>}
    {map&&<a className="text-button" href={map} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink size={16} aria-hidden="true"/>{hasPoint?'Abrir no Google Maps':'Pesquisar endereço no Google Maps'}</a>}
   </div>
   {map&&<small className="property-map-notice">{hasPoint?'Ao abrir o Google Maps, as coordenadas cadastradas são enviadas ao Google.':'A pesquisa externa envia apenas o endereço ao Google. O resultado é aproximado e não salva um ponto na ficha.'}</small>}
   <details className="property-location-details"><summary>Detalhes da localização</summary>
    <p className="muted">{hasPoint?`${Number(data.latitude).toFixed(6)}, ${Number(data.longitude).toFixed(6)}${data.accuracy_m==null?'':' · precisão aproximada: '+Math.round(data.accuracy_m)+' m'}`:'Ponto ainda não informado.'}</p><small>Coordenadas cadastradas ficam restritas à gestão autorizada.</small>
    {data.canEdit!==false&&<><div className="property-detail-actions"><CorrectionButton entity="property_point" id={propertyId} label="Histórico da localização" iconOnly={false} onSaved={async()=>{await load();await onChanged?.();}}/><button type="button" className="text-button coordinate-toggle" onClick={()=>setEdit(!edit)} disabled={busy}>{edit?'Fechar edição manual':'Editar coordenadas manualmente'}</button></div>
     {edit&&<div className="clean-inset"><div className="two-col"><label className="field"><span>Latitude</span><input type="text" disabled={busy} autoComplete="off" spellCheck={false} value={latitude} onChange={e=>setLatitude(e.target.value)} placeholder="-90 a 90"/></label><label className="field"><span>Longitude</span><input type="text" disabled={busy} autoComplete="off" spellCheck={false} value={longitude} onChange={e=>setLongitude(e.target.value)} placeholder="-180 a 180"/></label></div><p className="muted">Deixe os dois campos vazios para remover o ponto. O endereço permanece no cadastro.</p><button type="button" className="button" disabled={busy} onClick={()=>save()}>{busy?'Salvando…':'Salvar coordenadas'}</button></div>}
    </>}
   </details>
  </>}
  {error&&!mapOpen&&<p className="error" role="alert">{error}</p>}
  {!data&&error&&<button type="button" className="button secondary" onClick={()=>void load()} disabled={busy}>Atualizar ficha</button>}
  {mapOpen&&data&&<PropertyMap key={propertyId} propertyId={propertyId} initial={hasPoint?{latitude:data!.latitude,longitude:data!.longitude,accuracy_m:data!.accuracy_m}:null} busy={busy} error={error} onClose={()=>setMapOpen(false)} onSave={p=>save(String(p.latitude),String(p.longitude),p.accuracy_m??null)}/>}
 </section>;
}
