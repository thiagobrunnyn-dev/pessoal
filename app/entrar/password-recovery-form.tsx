'use client';

import {useEffect, useRef, useState, type FormEvent} from 'react';

const endpoint = '/api/password-session/recovery';

export default function PasswordRecoveryForm({finish, enabled, loginHref}: {finish: boolean; enabled: boolean; loginHref: string}) {
  const code = useRef('');
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!finish) return;
    if (!code.current) {
      const keys = new URL(window.location.href).searchParams.getAll('code');
      try {
        window.history.replaceState(window.history.state, '', '/entrar?redefinir=1');
      } catch {
        window.location.replace('/entrar?redefinir=1');
        return;
      }
      if (enabled && keys.length === 1 && /^[a-zA-Z0-9_-]{20,256}$/.test(keys[0])) code.current = keys[0];
      else setInvalid(true);
    }
    // A restored page may preserve both the form fields and the in-memory code.
    const clear = () => {
      code.current = '';
      formRef.current?.reset();
      setInvalid(true);
    };
    window.addEventListener('pagehide', clear);
    return () => window.removeEventListener('pagehide', clear);
  }, [finish, enabled]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || invalid || success || !enabled) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get('email') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    if (finish) {
      if (!code.current) { setInvalid(true); return; }
      if ([...password].length < 12 || new TextEncoder().encode(password).length > 72) {
        setError('Use pelo menos 12 caracteres e no máximo 72 bytes.');
        return;
      }
      if (password !== fields.get('confirm_password')) {
        setError('As senhas precisam ser iguais.');
        return;
      }
    }

    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(finish ? {action: 'finish', email, password, code: code.current} : {action: 'request', email}),
      });
      const result = await response.json() as {ok?: boolean; error?: string};
      if (!response.ok || result?.ok !== true) {
        setError(result?.error || 'Não foi possível concluir agora. Tente novamente.');
        return;
      }
      code.current = '';
      form.reset();
      setSuccess(true);
    } catch {
      setError('Confira sua conexão. Se já enviou a nova senha, tente entrar antes de pedir outro link.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <>
    <h1 id="access-title">{finish ? 'Criar nova senha' : 'Recuperar acesso'}</h1>
    {!enabled ? <p className="ml-intro" role="status">A recuperação por e-mail está indisponível. Peça uma senha temporária ao administrador da equipe.</p>
      : success ? <p className="ml-intro" role="status">{finish ? 'Senha alterada. Entre novamente com a nova senha.'
        : 'Se a conta estiver habilitada, você receberá um link por e-mail. Confira também o spam. Se precisar de ajuda, procure o administrador.'}</p>
      : invalid ? <p className="error" role="alert">Link incompleto ou expirado. Solicite outro para continuar.</p>
      : <form ref={formRef} method="post" action={endpoint} onSubmit={submit} aria-busy={busy}>
        <p className="ml-intro">{finish
          ? 'Confirme seu e-mail e escolha uma nova senha em até 5 minutos após abrir o link.'
          : 'Informe o e-mail cadastrado no Mobíliza para receber o link de redefinição.'}</p>
        <label className="field">
          <span>E-mail</span>
          <input type="email" name="email" autoCapitalize="none" autoComplete="username" maxLength={254} required disabled={busy}/>
        </label>
        {finish && <>
          <label className="field">
            <span>Nova senha</span>
            <input type="password" name="password" autoComplete="new-password" minLength={12} required disabled={busy} aria-describedby="recovery-hint"/>
          </label>
          <p id="recovery-hint" className="muted">Use pelo menos 12 caracteres e no máximo 72 bytes.</p>
          <label className="field">
            <span>Confirme a nova senha</span>
            <input type="password" name="confirm_password" autoComplete="new-password" minLength={12} required disabled={busy}/>
          </label>
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="button" type="submit" disabled={busy}>{busy ? 'Aguarde…' : finish ? 'Salvar nova senha' : 'Enviar link de redefinição'}</button>
        <noscript>Ative o JavaScript para recuperar sua senha.</noscript>
      </form>}
    {finish && !success && enabled && <a className="ml-back ml-recover" href="/entrar?esqueci=1">Solicitar outro link</a>}
    <a href={loginHref} className="ml-back ml-recover">Voltar ao login</a>
  </>;
}
