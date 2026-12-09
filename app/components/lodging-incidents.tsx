'use client';

import {useState, type FormEvent} from 'react';
import type {OccupancyDetail} from '../../lib/occupancy';
import {occupancyDate} from '../occupancy-model';
import {useLodgingQuery, useLodgingWrite} from './lodging-requests';

type Incident = {
  id: string;
  room_name: string;
  slot_numbers: number[] | null;
  reason: string;
  responsible: string;
  due_on: string;
  work_order_id: string;
  work_order_status: string;
  impedes: boolean;
  needs_relocation: boolean;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  test_result: string | null;
  needs_client_acceptance: boolean;
  client_accepted_at: string | null;
  client_accepted_by_name: string | null;
  revision: number;
};
type History = {incident_id: string; action: string; actor_name: string; created_at: string; reason: string | null; work_order_id: string};
type IncidentData = {
  property_id: string;
  can_review: boolean;
  incidents: Incident[];
  orders: {id: string; status: string; description: string}[];
  rules: {id: string; label: string; blocking: boolean}[];
  history: History[];
};
const path = '/api/lodging/incidents';
const eventLabels: Record<string, string> = {create: 'Registrada', review: 'Conferida pela Mobíliza', client_accept: 'Aceita pelo cliente'};
const moment = (value: string) => new Date(value).toLocaleString('pt-BR', {timeZone: 'America/Belem'});

function IncidentReview({propertyId, incident, onSaved}: {propertyId: string; incident: Incident; onSaved: () => void}) {
  const [opened, setOpened] = useState(false);
  const attachments = useLodgingQuery<{photos: {id: string; uploaded_at: string}[]}>(opened ? '/api/work-orders?id=' + encodeURIComponent(incident.work_order_id) : null);
  const write = useLodgingWrite(path, onSaved);
  const photos = attachments.data?.photos ?? [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void write.save({action: 'review', property_id: propertyId, incident_id: incident.id,
      expected_revision: incident.revision, before_photo_id: form.get('before'), after_photo_id: form.get('after'),
      test_passed: form.has('passed'), test_result: form.get('test_result'), client_evidence_allowed: form.has('client_evidence')});
  }

  return <details className="clean-inset" onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>Conferir reparo</summary>
    {attachments.error && <p role="alert">{attachments.error}</p>}
    {attachments.loading && <p role="status">Carregando evidências da OS…</p>}
    {attachments.data && photos.length < 2 && <p>Inclua na OS duas evidências distintas, de antes e depois do reparo.</p>}
    {photos.length >= 2 && <form onSubmit={submit}>
      <fieldset disabled={write.pending || attachments.loading} className="correction-fields">
        <div className="two-col">
          {(['before', 'after'] as const).map(phase => <label key={phase} className="field">
            <span>{phase === 'before' ? 'Evidência antes' : 'Evidência depois'}</span>
            <select name={phase} required defaultValue="">
              <option value="">Selecione uma foto da OS</option>
              {photos.map((photo, index) => <option key={photo.id} value={photo.id}>
                Foto {index + 1} · {moment(photo.uploaded_at)}
              </option>)}
            </select>
          </label>)}
        </div>
        <ul className="lodging-evidence-links">{photos.map((photo, index) => <li key={photo.id}>
          <a href={'/api/work-order-photos/' + encodeURIComponent(photo.id)} target="_blank" rel="noopener noreferrer">Conferir foto {index + 1}</a>
        </li>)}</ul>
        <label className="field"><span>Resultado do teste</span><textarea required maxLength={1200} name="test_result" rows={3}/></label>
        <label className="confirm"><input required type="checkbox" name="passed"/><span>Conferi o reparo e o teste foi aprovado.</span></label>
        <label className="confirm"><input type="checkbox" name="client_evidence"/><span>Conferi as imagens e autorizo a consulta nesta obra.</span></label>
        <button className="button" type="submit">{write.pending ? 'Registrando…' : 'Registrar conferência'}</button>
      </fieldset>
      {write.error && <p role="alert" className="error">{write.error}</p>}
    </form>}
  </details>;
}

export default function LodgingIncidents({detail, disabled, onChanged}: {
  detail: OccupancyDetail;
  disabled: boolean;
  onChanged: () => void;
}) {
  const propertyId = detail.property.id;
  const query = useLodgingQuery<IncidentData>(path + '?' + new URLSearchParams({property_id: propertyId}), detail.vacancies);
  const [roomId, setRoomId] = useState('');
  const [wholeRoom, setWholeRoom] = useState(true);
  const room = detail.rooms.find(item => item.id === roomId) ?? detail.rooms[0];
  const write = useLodgingWrite(path, () => {query.refresh(); onChanged();});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!room || !query.data) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const saved = await write.save({action: 'create', property_id: propertyId, room_id: room.id,
      slot_numbers: wholeRoom ? null : form.getAll('slots').map(Number),
      reason: form.get('reason'), responsible: form.get('responsible'), due_on: form.get('due_on'),
      rule_id: form.get('rule_id') || null, work_order_id: form.get('work_order_id') || null});
    if (saved) element.reset();
  }

  return <section className="occ-panel lodging-action-panel" aria-labelledby="lodging-incidents-title">
    <div className="occ-section-heading">
      <h2 id="lodging-incidents-title">Ocorrências e ordens de serviço</h2>
      {query.data?.can_review && <a className="text-button" href="/hospedagem/cliente">Visão do cliente</a>}
    </div>
    {query.loading && <p role="status">Carregando ocorrências…</p>}
    {query.error && <p className="error" role="alert">{query.error} <button className="button secondary" type="button" onClick={query.refresh}>Atualizar</button></p>}
    {query.data && <>
      {room && <details className="clean-inset">
        <summary>Registrar ocorrência</summary>
        <form onSubmit={submit}>
          <fieldset disabled={disabled || write.pending || query.loading} className="correction-fields">
            <div className="two-col">
              <label className="field"><span>Quarto</span><select value={room.id} onChange={event => setRoomId(event.target.value)}>
                {detail.rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select></label>
              <label className="field"><span>Regra aplicável</span><select name="rule_id" defaultValue="">
                <option value="">Acompanhamento sem bloqueio</option>
                {query.data.rules.map(rule => <option key={rule.id} value={rule.id}>{rule.label} · {rule.blocking ? 'Impeditiva' : 'Conforto'}</option>)}
              </select></label>
            </div>
            <label className="confirm">
              <input type="checkbox" checked={wholeRoom} onChange={event => setWholeRoom(event.target.checked)}/>
              <span>Ocorrência afeta o quarto inteiro</span>
            </label>
            {!wholeRoom && <fieldset className="clean-inset" key={room.id}>
              <legend>Leitos afetados</legend>
              {room.capacity_confirmed && room.capacity ? Array.from({length: room.capacity}, (_, index) => <label key={index} className="confirm">
                <input type="checkbox" name="slots" value={index + 1}/><span>Leito {index + 1}</span>
              </label>) : <p>Confirme a capacidade do quarto para selecionar leitos.</p>}
            </fieldset>}
            <label className="field"><span>Motivo</span><textarea name="reason" rows={3} maxLength={1200} required/></label>
            <div className="two-col">
              <label className="field"><span>Responsável</span><input name="responsible" maxLength={120} required/></label>
              <label className="field"><span>Prazo</span><input name="due_on" type="date" defaultValue={detail.today} required/></label>
            </div>
            <label className="field"><span>Ordem de serviço</span><select name="work_order_id" defaultValue="">
              <option value="">Abrir OS ao registrar a ocorrência</option>
              {query.data.orders.map(order => <option key={order.id} value={order.id}>{order.description}</option>)}
            </select></label>
            <label className="confirm"><input type="checkbox" required/><span>Conferi a regra e os leitos afetados.</span></label>
            <button className="button" type="submit">{write.pending ? 'Registrando…' : 'Registrar ocorrência'}</button>
          </fieldset>
          {write.error && <p role="alert" className="error">{write.error}</p>}
        </form>
      </details>}
      {query.data.incidents.length === 0 && <p className="occ-help">Nenhuma ocorrência vinculada a esta hospedagem.</p>}
      {query.data.incidents.map(incident => <article className="clean-inset lodging-occurrence" key={incident.id}>
        <h3>{incident.room_name} · {incident.slot_numbers ? 'Leitos ' + incident.slot_numbers.join(', ') : 'Quarto inteiro'}</h3>
        <p>{incident.reason}</p>
        <p>{incident.responsible} · Prazo {occupancyDate(incident.due_on)}</p>
        <p><a href={'/ordens?id=' + encodeURIComponent(incident.work_order_id)}>Abrir ordem de serviço</a></p>
        {incident.impedes && !incident.reviewed_at && <p className="pill warning">Bloqueio ativo</p>}
        {incident.needs_relocation && <p className="occ-info" role="status">Realocação necessária. Confira as reservas e estadias dos leitos afetados.</p>}
        {incident.reviewed_at ? <p>Conferido por {incident.reviewed_by_name} em {moment(incident.reviewed_at)} · {incident.test_result}</p> :
          incident.work_order_status === 'completed' ? <p>OS concluída. Conferência da Mobíliza pendente.</p> : <p>Reparo em acompanhamento.</p>}
        {incident.needs_client_acceptance && <p>
          {incident.client_accepted_at ? 'Aceite do cliente em ' + moment(incident.client_accepted_at) + ' · ' + incident.client_accepted_by_name : 'Aceite do cliente pendente'}
        </p>}
        {query.data!.can_review && !disabled && !incident.reviewed_at && incident.work_order_status === 'completed' &&
          <IncidentReview propertyId={propertyId} incident={incident} onSaved={() => {query.refresh(); onChanged();}}/>}
        <details>
          <summary>Histórico</summary>
          <ul>{query.data!.history.filter(event => event.incident_id === incident.id).map((event, index) => <li key={event.action + ':' + index}>
            {eventLabels[event.action] || event.action} por {event.actor_name} · {moment(event.created_at)} ·{' '}
            <a href={'/ordens?id=' + encodeURIComponent(event.work_order_id)}>OS vinculada</a>
            {event.reason && <p>{event.reason}</p>}
          </li>)}</ul>
        </details>
      </article>)}
    </>}
  </section>;
}
