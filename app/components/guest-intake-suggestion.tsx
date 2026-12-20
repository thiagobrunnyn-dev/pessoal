'use client';

import {useEffect,useState} from 'react';
import type {GuestWhatsappSuggestion} from '../../lib/guest-whatsapp-suggestion';

export function GuestIntakeSuggestion({id,disabled,onSelect}:{id:string;disabled:boolean;onSelect:(propertyId:string)=>void}){
 const [suggestion,setSuggestion]=useState<GuestWhatsappSuggestion|null>(null);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/request-intake-guest-suggestion?id='+encodeURIComponent(id),{cache:'no-store',signal:controller.signal})
   .then(response=>response.ok?response.json() as Promise<{suggestion:GuestWhatsappSuggestion|null}>:null)
   .then(result=>{if(!controller.signal.aborted)setSuggestion(result?.suggestion||null);})
   .catch(()=>{});
  return ()=>controller.abort();
 },[id]);
 if(!suggestion)return null;
 return <div className="gr-declared">
  <p>O número corresponde ao WhatsApp confirmado de {suggestion.guest_name}. Confira o solicitante e o imóvel da estadia, <strong>{suggestion.property_name}</strong>, antes de vincular.</p>
  <button type="button" className="button secondary" disabled={disabled} onClick={()=>onSelect(suggestion.property_id)}>Usar imóvel sugerido</button>
 </div>;
}
