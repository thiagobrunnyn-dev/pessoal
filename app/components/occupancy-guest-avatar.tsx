'use client';
import {useState} from 'react';
/** Current private profile photo only. Failure never prevents occupancy actions. */
export default function GuestAvatar({name,assetId}:{name:string;assetId?:string|null}){
 const [failed,setFailed]=useState(false);
 const parts=name.trim().split(/\s+/).filter(Boolean);
 const initials=(parts.length>1?parts[0][0]+parts[parts.length-1][0]:parts[0]?.[0]||'?').toLocaleUpperCase('pt-BR');
 return <span className="occ-guest-avatar" aria-hidden="true">{assetId&&!failed?<img src={'/api/people/photos/'+encodeURIComponent(assetId)} alt="" width={48} height={48} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:initials}</span>;
}
