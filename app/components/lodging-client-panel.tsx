'use client';

import {useState, type FormEvent} from 'react';
import type {LodgingClientReport} from '../../lib/lodging-client-report';
import {useLodgingQuery, useLodgingWrite} from './lodging-requests';
import PasswordSignOut from './password-sign-out';
import '../occupancy.css';
import '../occupancy.dark.css';

const viewPath = '/api/lodging/client';
const statusLabels = {available: 'Disponíveis', reserved: 'Reservadas', occupied: 'Ocupadas', blocked: 'Bloqueadas'} as const;
const statusKeys = Object.keys(statusLabels) as (keyof typeof statusLabels)[];
const toLocalTime = (value: string) => new Date(value).toLocaleString('pt-BR', {timeZone: 'America/Belem'});
const orderStatus: Record<string, string> = {open: 'Aberta', in_progress: 'Em andamento', paused: 'Suspensa', completed: 'Concluída'};
type Worksite = {id: string; name: string};
type Incident = LodgingClientReport['incidents'][number];
type AccessData = {worksites: Worksite[]; members: {user_id: string; display_name: string}[];
  grants: {worksite_id: string; user_id: string}[]};

function WorksiteAccess() {
  const [open, setOpen] = useState(false);
  const url = '/api/lodging/client-access';
  const query = useLodgingQuery<AccessData>(open ? url : null);
  const [worksiteId, setWorksiteId] = useState('');
  const [userId, setUserId] = useState('');
  const [notice, setNotice] = useState('');
  const write = useLodgingWrite(url, () => {query.refresh(); setNotice('Acesso por obra atualizado.');});
  const alreadyGranted = query.data?.grants.some(grant => grant.worksite_id === worksiteId && grant.user_id === userId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    void write.save({action: alreadyGranted ? 'revoke' : 'grant', worksite_id: worksiteId, user_id: userId});
  }

  return <details className="occ-panel lodging-action-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Gerenciar acesso do cliente à obra</summary>
    {query.loading && <p role="status">Carregando contas e obras…</p>}
    {query.error && <p className="error" role="alert">{query.error}</p>}
    {query.data && (query.data.members.length ? <form onSubmit={submit}>
      <fieldset className="correction-fields" disabled={write.pending || query.loading}>
        <div className="two-col">
          <label className="field"><span>Conta de cliente</span><select value={userId} onChange={event => setUserId(event.target.value)} required>
            <option value="">Selecione</option>
            {query.data.members.map(member => <option key={member.user_id} value={member.user_id}>{member.display_name}</option>)}
          </select></label>
          <label className="field"><span>Obra autorizada</span><select value={worksiteId} onChange={event => setWorksiteId(event.target.value)} required>
            <option value="">Selecione</option>
            {query.data.worksites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}
          </select></label>
        </div>
        <label className="confirm"><input type="checkbox" key={worksiteId + ':' + userId + ':' + alreadyGranted} required/>
          <span>{alreadyGranted ? 'Confirmo a retirada de acesso a esta obra.' : 'Confirmo o acesso do cliente a esta obra.'}</span>
        </label>
        <button className="button secondary" type="submit">{alreadyGranted ? 'Retirar acesso' : 'Vincular acesso'}</button>
      </fieldset>
    </form> : <p>Cadastre a conta com a função Cliente · Hospedagem por obra na <a href="/equipe">área Equipe</a>.</p>)}
    {notice && <p role="status">{notice}</p>}
    {write.error && <p role="alert" className="error">{write.error}</p>}
  </details>;
}

function ClientIncident({incident, worksite, canAccept, onSaved}: {incident: Incident; worksite: string; canAccept: boolean; onSaved: () => void}) {
  const write = useLodgingWrite('/api/lodging/incidents', onSaved);
  const photoLink = (id: string) => viewPath + '?' + new URLSearchParams({worksite_id: worksite, photo_id: id});
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void write.save({action: 'client_accept', property_id: incident.property_id, incident_id: incident.id, expected_revision: incident.revision});
  };
  return <article className="clean-inset lodging-occurrence">
    <h4>{incident.room_name} · {incident.slot_numbers ? 'Leitos ' + incident.slot_numbers.join(', ') : 'Quarto inteiro'}</h4>
    {incident.work_order_id && <p>OS {incident.work_order_id.slice(0, 8)} · {orderStatus[incident.work_order_status ?? ''] || 'Registrada'}</p>}
    {incident.impedes && !incident.reviewed_at && <span className="pill warning">Bloqueio ativo</span>}
    {incident.reviewed_at
      ? <p>Reparo conferido pela Mobíliza · {incident.reviewed_by_name} · {toLocalTime(incident.reviewed_at)}</p>
      : <p>Conferência da Mobíliza pendente</p>}
    {incident.needs_client_acceptance && <p>{incident.client_accepted_at
      ? 'Aceite registrado · ' + incident.client_accepted_by_name + ' · ' + toLocalTime(incident.client_accepted_at)
      : 'Aceite do cliente pendente'}</p>}
    {(incident.before_photo_id || incident.after_photo_id) && <ul className="lodging-evidence-links">
      {incident.before_photo_id && <li><a href={photoLink(incident.before_photo_id)} target="_blank" rel="noopener noreferrer">Evidência antes</a></li>}
      {incident.after_photo_id && <li><a href={photoLink(incident.after_photo_id)} target="_blank" rel="noopener noreferrer">Evidência depois</a></li>}
    </ul>}
    {canAccept && incident.needs_client_acceptance && incident.reviewed_at && !incident.client_accepted_at && <form onSubmit={submit}>
      <fieldset className="correction-fields" disabled={write.pending}>
        <label className="confirm"><input type="checkbox" required/><span>Conferi a ocorrência e confirmo o aceite.</span></label>
        <button className="button secondary" type="submit">{write.pending ? 'Registrando…' : 'Registrar aceite'}</button>
      </fieldset>
    </form>}
    {write.error && <p className="error" role="alert">{write.error}</p>}
  </article>;
}

export default function LodgingClientPanel() {
  const [selected, setSelected] = useState('');
  const catalog = useLodgingQuery<{worksites: Worksite[]; can_manage: boolean}>(viewPath);
  const worksite = catalog.data?.worksites.find(item => item.id === selected) ?? catalog.data?.worksites[0];
  const detail = useLodgingQuery<LodgingClientReport>(worksite ? viewPath + '?' + new URLSearchParams({worksite_id: worksite.id}) : null);
  return <>
    <header className="topbar"><div className="brand"><img src="/mobiliza-logo-0cff20bedde7.jpeg" alt="Mobíliza Facilities"/></div><PasswordSignOut/></header>
    <main className="shell lodging-client-view">
      <section className="page-title"><div><h1>Hospedagem por obra</h1><p>Consulte a situação dos leitos, as ocorrências e os reparos.</p></div></section>
      {catalog.data?.can_manage && <WorksiteAccess/>}
      {(catalog.error || detail.error) && <p className="error" role="alert">{catalog.error || detail.error}</p>}
      {(catalog.loading || detail.loading) && <p role="status">Atualizando a hospedagem…</p>}
      {catalog.data && !worksite && <p>Nenhuma obra liberada para esta consulta.</p>}
      {worksite && <label className="field occ-panel"><span>Obra</span><select value={worksite.id} onChange={event => setSelected(event.target.value)}>
        {catalog.data!.worksites.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
      {worksite && !detail.loading && detail.data?.properties.map(property => <section className="occ-panel lodging-action-panel" key={property.id}>
        <h2>{property.name}</h2>
        <dl className="occ-vacancy-totals">{statusKeys.map(status => <div key={status}>
          <dt>{statusLabels[status]}</dt><dd>{property.vacancies.totals[status]}</dd>
        </div>)}</dl>
        {property.vacancies.unconfirmed_rooms > 0 && <p>Quartos com capacidade a confirmar · {property.vacancies.unconfirmed_rooms}</p>}
        <details>
          <summary>Quartos e leitos</summary>
          <ul>{property.vacancies.rooms.map(room => <li key={room.id}><strong>{room.name}</strong>
            <ul>{room.beds ? room.beds.map(bed => <li key={bed.slot_number}>Leito {bed.slot_number} · {statusLabels[bed.status]}</li>)
              : <li>Capacidade a confirmar</li>}</ul>
          </li>)}</ul>
        </details>
        <h3>Ocorrências</h3>
        {detail.data!.incidents.filter(item => item.property_id === property.id).map(incident =>
          <ClientIncident key={incident.id + ':' + incident.revision} incident={incident} worksite={worksite.id}
            canAccept={detail.data!.can_accept} onSaved={detail.refresh}/>)}
      </section>)}
      {detail.data?.properties.length === 0 && <p>Nenhum imóvel em uso nesta obra.</p>}
    </main>
  </>;
}
