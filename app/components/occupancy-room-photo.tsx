'use client';
import {useRef,useState} from 'react';
import {BedDouble,Camera} from 'lucide-react';
import type {OccupancyRoom} from '../../lib/occupancy';

export function RoomPhotoThumbnail({room}:{room:OccupancyRoom}){
  const [failed,setFailed]=useState(false);
  const asset=room.photo_asset_id;
  return <span className="occ-room-icon" aria-hidden="true">{asset&&!failed
    ? <img src={'/api/occupancy/room-photo?'+new URLSearchParams({room_id:room.id,asset_id:asset})} width={44} height={44} loading="lazy" referrerPolicy="no-referrer" alt="" onError={()=>setFailed(true)}/>
    : <BedDouble size={22}/>}</span>;
}

export function RoomPhotoEditor({room,disabled,onSaved}:{room:OccupancyRoom;disabled:boolean;onSaved:(asset:string)=>void}){
  const [file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const input=useRef<HTMLInputElement|null>(null),pending=useRef(false);
  function reset(){if(input.current)input.current.value='';setFile(null);setError('');}
  async function save(){
    if(!file||disabled||pending.current)return;
    pending.current=true;setBusy(true);setError('');
    try{
      const form=new FormData();
      form.set('room_id',room.id);form.set('property_id',room.property_id);form.set('room_revision',String(room.revision));
      form.set('asset_id',room.photo_asset_id||'');form.set('front_photo',file);
      const res=await fetch('/api/occupancy/room-photo',{method:'POST',body:form,credentials:'same-origin',cache:'no-store'});
      const result=await res.json() as {asset_id?:unknown;error?:unknown};
      if(!res.ok||typeof result?.asset_id!=='string')throw new Error(typeof result?.error==='string'?result.error:'Não foi possível confirmar. Atualize o quarto antes de tentar novamente.');
      reset();onSaved(result.asset_id);
    }catch(e){setError(e instanceof Error&&e.message!=='Load failed'&&e.message!=='Failed to fetch'?e.message:'Sem confirmação do envio. Atualize o quarto antes de tentar novamente.');}
    finally{pending.current=false;setBusy(false);}
  }
  return <div className="occ-room-photo-editor">
    <input ref={input} type="file" aria-label={'Arquivo de foto de '+room.name} accept="image/jpeg,image/png,image/webp" hidden
      onChange={event=>{const candidate=event.target.files?.[0];reset();if(!candidate)return;
        if(candidate.size>4*1024*1024||!['image/jpeg','image/png','image/webp'].includes(candidate.type)){setError('Use JPG, PNG ou WebP de até 4 MB.');return;}
        setFile(candidate);
      }}/>
    {file?<><small className="occ-room-photo-name">{file.name}</small><button type="button" className="button secondary" disabled={disabled||busy} onClick={()=>void save()}>{busy?'Salvando…':'Salvar foto'}</button><button type="button" className="button secondary" disabled={busy} onClick={reset}>Cancelar foto</button></>
      : <button type="button" className="button secondary" disabled={disabled||busy} onClick={()=>input.current?.click()}><Camera size={16} aria-hidden="true"/>{room.photo_asset_id?'Trocar foto':'Adicionar foto'}</button>}
    {error&&<small role="alert" className="occ-room-photo-error">{error}</small>}
  </div>;
}
