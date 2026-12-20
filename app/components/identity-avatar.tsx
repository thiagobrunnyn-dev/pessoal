'use client';
import {useState} from 'react';
import {companyLogo,identityInitials} from '../../lib/company-identity';
import './identity-avatar.css';

/** Decorative image beside a visible name. Failed or unavailable photos stay readable. */
export function IdentityAvatar({name,src,kind='person'}:{name:string;src?:string|null;kind?:'person'|'company'}) {
  const [failedSource,setFailedSource]=useState<string|null>(null);
  return <span className={'identity-avatar identity-avatar--'+kind} aria-hidden="true">
    {src && failedSource!==src ? <img key={src} src={src} alt="" width={40} height={40} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailedSource(src)}/> : <span>{identityInitials(name)}</span>}
  </span>;
}
export function CompanyAvatar({name}:{name:string}) {
  return <IdentityAvatar name={name} src={companyLogo(name)} kind="company"/>;
}
