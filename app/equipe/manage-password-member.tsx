'use client';

import {useId, useRef, useState, type FormEvent} from 'react';
import {Copy} from 'lucide-react';
import {MEMBER_ROLES, isMemberRole, type MemberRole} from '../../lib/member-roles';

type Props = {
  userId: string;
  email: string;
  role: MemberRole;
  revision: number;
  canChangeRole: boolean;
  canResetPassword: boolean;
  canSendLink: boolean;
  disabled: boolean;
  onUpdated: () => Promise<void>;
};

type Action = {kind: 'role' | 'password' | 'link'; revision: number};

export default function ManagePasswordMember({
  userId, email, role, revision, canChangeRole, canResetPassword, canSendLink, disabled, onUpdated,
}: Props) {
  const id = useId();
  const submitting = useRef(false);
  const [action, setAction] = useState<Action | null>(null);
  const [selectedRole, setSelectedRole] = useState<MemberRole>(role);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [password, setPassword] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

  function showForm(kind: Action['kind']) {
    setAction({kind, revision});
    setSelectedRole(role);
    setConfirmed(false);
    setError('');
    setMessage('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || submitting.current || disabled || !confirmed || action.revision !== revision) return;
    const resetting = action.kind === 'password';
    const sending = action.kind === 'link';
    if (sending ? !canSendLink : resetting ? !canResetPassword : !canChangeRole || selectedRole === role) return;

    submitting.current = true;
    setBusy(true);
    setError('');
    const fallback = sending ? 'Não foi possível confirmar o pedido de envio. Confira o e-mail antes de tentar novamente.' : resetting
      ? 'Não foi possível confirmar a redefinição. Atualize a lista antes de tentar novamente.'
      : 'Não foi possível confirmar a alteração do perfil. Atualize a lista e tente novamente.';
    try {
      const response = await fetch(resetting || sending ? '/api/password-members' : '/api/members', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          action: sending ? 'send_password_link' : resetting ? 'reset_password' : 'set_role',
          user_id: userId,
          revision: action.revision,
          confirmed: true,
          ...(resetting || sending ? {} : {role: selectedRole}),
        }),
      });
      const result = await response.json().catch(() => null) as {
        ok?: boolean; error?: string; email?: string; temporary_password?: string; role?: string;
      } | null;
      if (!response.ok || result?.ok !== true) throw new Error(result?.error || fallback);
      if (sending) {
        setMessage('Envio solicitado ao Supabase. Peça à pessoa que confira a caixa de entrada e o spam.');
      } else if (resetting) {
        if (result.email?.toLowerCase() !== email.toLowerCase() || !result.temporary_password) throw new Error(fallback);
        setPassword(result.temporary_password);
        setCopyStatus('');
        setMessage('Senha redefinida.');
      } else {
        if (result.role !== selectedRole) throw new Error(fallback);
        setMessage(`Perfil atualizado para ${MEMBER_ROLES[selectedRole]}.`);
      }
      setAction(null);
      if (!sending) await onUpdated();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : fallback);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password);
      setCopyStatus('Senha copiada.');
    } catch {
      setCopyStatus('Selecione a senha exibida para copiar manualmente.');
    }
  }

  const roleOpen = action?.kind === 'role' && canChangeRole;
  const resetOpen = action?.kind === 'password' && canResetPassword;
  const linkOpen = action?.kind === 'link' && canSendLink;
  const stale = !!action && action.revision !== revision;
  if (!canChangeRole && !canResetPassword && !canSendLink && !message) return null;

  return <>
    {message && <p className="visit-success" role="status">{message}</p>}
    {password ? <div className="visit-code no-print">
      <span>Senha temporária de {email}</span>
      <code style={{overflowWrap: 'anywhere'}}>{password}</code>
      <small>Repasse a senha diretamente à pessoa titular da conta. O Mobiliza pedirá uma nova senha no próximo acesso.</small>
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={() => void copyPassword()}><Copy size={16} aria-hidden="true"/>Copiar senha</button>
        <button type="button" className="button secondary" onClick={() => {setPassword(''); setCopyStatus('');}}>Ocultar senha</button>
      </div>
      {copyStatus && <small role="status">{copyStatus}</small>}
    </div> : <>
      <div className="form-actions">
        {canChangeRole&&<button type="button" className="button secondary" disabled={busy||disabled}
          aria-label={`Alterar perfil de ${email}`} aria-expanded={roleOpen} aria-controls={roleOpen ? id : undefined}
          onClick={() => showForm('role')}>Alterar perfil</button>}
        {canResetPassword&&<button type="button" className="button secondary" disabled={busy||disabled}
          aria-label={`Redefinir senha de ${email}`} aria-expanded={resetOpen} aria-controls={resetOpen ? id : undefined}
          onClick={() => showForm('password')}>Redefinir senha</button>}
        <button type="button" className="button secondary" disabled={busy||disabled||!canSendLink}
          aria-label={`Enviar link de redefinição para ${email}`} aria-expanded={linkOpen} aria-controls={linkOpen ? id : undefined}
          onClick={() => showForm('link')}>Enviar link de redefinição</button>
      </div>
      {!canSendLink&&<p className="muted">Recuperação por e-mail indisponível. Confira a configuração e a confirmação da caixa de entrada.</p>}
      {(roleOpen||resetOpen||linkOpen)&&<form id={id} onSubmit={submit} className="clean-inset no-print" aria-busy={busy}>
        <fieldset disabled={busy||disabled}>
          <legend>{linkOpen ? 'Enviar link de redefinição' : roleOpen ? 'Alterar perfil de acesso' : 'Redefinir senha'}</legend>
          <p>Conta <strong>{email}</strong></p>
          {roleOpen&&<>
            <label className="field">
              <span>Nível de acesso</span>
              <select value={selectedRole} onChange={event => {
                if (isMemberRole(event.target.value)) setSelectedRole(event.target.value);
                setConfirmed(false);
              }}>
                {Object.entries(MEMBER_ROLES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {selectedRole==='admin'&&<p className="muted">Este perfil tem acesso administrativo, incluindo a gestão de usuários.</p>}
            {selectedRole==='maintenance_lead'&&<p className="muted">Este perfil tem acesso operacional restrito ao Pará.</p>}
          </>}
          <label className="confirm">
            <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required/>
            <span>{linkOpen ? 'Conferi o endereço e autorizo o envio do link. A senha atual continua válida até a troca.' : roleOpen
              ? 'Confirmo a mudança de perfil. A pessoa precisará entrar de novo.'
              : 'Confirmo o encerramento das sessões e a geração de uma senha temporária para esta conta.'}</span>
          </label>
          {stale&&<p className="error" role="alert">O cadastro mudou. Abra novamente a ação para revisar os dados.</p>}
          {error&&<p className="error" role="alert">{error}</p>}
          <div className="form-actions">
            <button type="submit" className="button" disabled={stale||!confirmed||(roleOpen&&selectedRole===role)}>
              {busy ? 'Aguarde…' : linkOpen ? 'Enviar link' : roleOpen ? 'Salvar perfil' : 'Gerar senha temporária'}
            </button>
            <button type="button" className="button secondary" onClick={() => {setAction(null); setError('');}}>Cancelar</button>
          </div>
        </fieldset>
      </form>}
    </>}
  </>;
}
