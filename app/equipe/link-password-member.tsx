'use client';

import {useRef, useState, type FormEvent} from 'react';
import {MEMBER_ROLES, isMemberRole} from '../../lib/member-roles';

export default function LinkPasswordMember({onLinked}: {onLinked: () => void}) {
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');

  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get('name') || '').trim();
    const email = String(fields.get('email') || '').trim().toLowerCase();
    const providerId = String(fields.get('providerId') || '').trim().toLowerCase();
    const role = fields.get('role');
    if (!name || !email || !providerId || !isMemberRole(role) || !confirmed) {
      setError('Preencha os dados e confirme o perfil de acesso.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError('');
    setResult('');
    try {
      const response = await fetch('/api/password-members/link', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name, email, provider_user_id: providerId, role, confirmed: true}),
      });
      const reply = await response.json().catch(() => null) as {ok?: boolean; error?: string} | null;
      if (!response.ok || reply?.ok !== true) {
        throw new Error(reply?.error || 'Não foi possível confirmar o vínculo. Confira a lista antes de tentar novamente.');
      }
      setResult(`Acesso liberado para ${email} como ${MEMBER_ROLES[role]}.`);
      form.reset();
      setConfirmed(false);
      onLinked();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível vincular a conta.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <details className="clean-inset">
    <summary>Vincular conta existente do Supabase</summary>
    <p className="muted">Informe o ID e o e-mail da conta já criada. O Mobiliza confere a identidade no Supabase e mantém a senha atual.</p>
    <form method="post" action="/api/password-members/link" onSubmit={link} aria-busy={busy}>
      <fieldset disabled={busy} onChange={() => {setConfirmed(false); setResult('');}}>
        <label className="field"><span>Nome da conta</span><input name="name" maxLength={120} required/></label>
        <label className="field"><span>E-mail da conta existente</span><input name="email" type="email" maxLength={254} autoCapitalize="none" required/></label>
        <label className="field"><span>ID do usuário no Supabase</span><input name="providerId" maxLength={36} autoCapitalize="none" spellCheck={false} required/></label>
        <label className="field"><span>Perfil da conta existente</span><select name="role" defaultValue="" required>
          <option value="" disabled>Selecione a função</option>
          {Object.entries(MEMBER_ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="confirm"><input type="checkbox" checked={confirmed} required onChange={event => {event.stopPropagation(); setConfirmed(event.target.checked);}}/><span>Conferi o ID, o e-mail e o perfil. Autorizo liberar esse acesso ao Mobiliza.</span></label>
        <div className="form-actions"><button type="submit" className="button" disabled={busy}>{busy ? 'Vinculando…' : 'Vincular e liberar acesso'}</button></div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      {result && <p className="visit-success" role="status">{result}</p>}
    </form>
  </details>;
}
