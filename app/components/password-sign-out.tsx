'use client';
import {useState} from 'react';
import {LoaderCircle,LogOut} from 'lucide-react';

/** "Sair" for people signed in with e-mail and password. */
export default function PasswordSignOut({iconOnly=false}:{iconOnly?:boolean}={}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function signOut() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch('/api/password-session/logout', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      window.location.replace('/');
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return <div>
    <button className={iconOnly?'hub-header-signout-icon':'text-button'} type="button" disabled={busy} aria-label={busy?'Saindo…':'Sair'} title="Sair" onClick={() => void signOut()}>{iconOnly?(busy?<LoaderCircle size={19} aria-hidden="true"/>:<LogOut size={19} aria-hidden="true"/>):busy?'Saindo…':'Sair'}</button>
    {error && <small role="alert">Não foi possível sair. Tente novamente.</small>}
  </div>;
}
