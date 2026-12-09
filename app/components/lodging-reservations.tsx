'use client';

import {useState, type FormEvent} from 'react';
import type {LodgingReception, LodgingReceptionInput, LodgingReservation, LodgingReservationData} from '../../lib/lodging-reservations-model';
import type {OccupancyDetail, OccupancyPropertySummary} from '../../lib/occupancy';
import {occupancyDate} from '../occupancy-model';
import {useLodgingQuery, useLodgingWrite} from './lodging-requests';

const path = '/api/lodging/reservations';
const statuses = {reserved: 'Reservada', checked_in: 'Chegada confirmada', checked_out: 'Check-out concluído', cancelled: 'Cancelada'};
const actions: Record<string, string> = {
  reserve: 'Reserva', transfer: 'Troca de alojamento', check_in: 'Chegada confirmada',
  check_out: 'Saída registrada', cancel: 'Cancelamento', confirm_orientation: 'Orientação confirmada', update_reception: 'Recepção atualizada',
};
type ReceptionOptions = LodgingReservationData['reception_options'];
type Destination = {property_id: string; property_revision: number; room_id: string; room_revision: number; slot_number: number};
type BedSelection = {roomId: string; slot: string};
const emptyBedSelection: BedSelection = {roomId: '', slot: ''};

function ReceptionFields({options, initial}: {options: ReceptionOptions; initial?: LodgingReception | null}) {
  return <fieldset className="clean-inset">
    <legend>Recepção da Mobíliza</legend>
    <label className="field"><span>Pessoa designada</span><select name="receiver" defaultValue={initial?.profile_id || ''}>
      <option value="">Designação pendente</option>
      {options.map(person => <option key={person.id} value={person.id}>{person.display_name} · {person.job_title || 'Função a confirmar'}</option>)}
    </select></label>
    <div className="two-col">
      <label className="field"><span>Contato corporativo da recepção</span><input name="contact" maxLength={160} defaultValue={initial?.contact_is_corporate ? initial.contact : ''}/></label>
      <label className="field"><span>Plantão de contingência</span><input name="duty" maxLength={240} defaultValue={initial?.duty}/></label>
    </div>
    <label className="confirm"><input type="checkbox" name="corporate" defaultChecked={initial?.contact_is_corporate}/><span>O contato informado é corporativo e pode constar na orientação.</span></label>
  </fieldset>;
}

function receptionInput(form: FormData): LodgingReceptionInput {
  const profile = String(form.get('receiver') ?? '');
  if (!profile) return null;
  return {
    profile_id: profile, contact: String(form.get('contact') ?? ''), duty: String(form.get('duty') ?? ''),
    contact_is_corporate: form.has('corporate'),
  };
}

function BedFields({detail, value, onChange}: {
  detail?: OccupancyDetail;
  value: BedSelection;
  onChange: (value: BedSelection) => void;
}) {
  const rooms = detail?.rooms.filter(room => room.capacity_confirmed && room.capacity) ?? [];
  const room = rooms.find(item => item.id === value.roomId) ?? rooms[0];
  const roomId = room?.id ?? '';
  const capacity = room?.capacity ?? 0;
  const slot = value.roomId === roomId && Number(value.slot) <= capacity ? value.slot : '';

  return <>
    <div className="two-col">
      <label className="field"><span>Quarto</span><select name="room" value={roomId} disabled={!room} required
        onChange={event => onChange({roomId: event.target.value, slot: ''})}>
        {!room && <option value="">Selecione</option>}
        {rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label className="field"><span>Leito</span><select name="slot" value={slot} disabled={!room} required
        onChange={event => onChange({roomId, slot: event.target.value})}>
        <option value="">Selecione</option>
        {Array.from({length: capacity}, (_, index) => <option value={index + 1} key={index}>Leito {index + 1}</option>)}
      </select></label>
    </div>
    {detail && !room && <p className="occ-help">Confirme a capacidade de um quarto para escolher um leito.</p>}
  </>;
}

function bedInput(detail: OccupancyDetail, selection: BedSelection): Destination | null {
  const room = detail.rooms.find(item => item.id === selection.roomId && item.capacity_confirmed);
  const slot = Number(selection.slot);
  if (!room || !Number.isSafeInteger(slot) || slot < 1 || slot > (room.capacity ?? 0)) return null;
  return {property_id: detail.property.id, property_revision: detail.property.revision,
    room_id: room.id, room_revision: room.revision, slot_number: slot};
}

function ReservationTransfer({reservation, current, onSaved}: {reservation: LodgingReservation; current: OccupancyDetail; onSaved: () => void}) {
  const [open, setOpen] = useState(false);
  const [destinationId, setDestinationId] = useState(current.property.id);
  const [bedSelection, setBedSelection] = useState(emptyBedSelection);
  const catalog = useLodgingQuery<{properties: OccupancyPropertySummary[]}>(open ? '/api/occupancy' : null);
  const destination = useLodgingQuery<OccupancyDetail>(
    open && destinationId !== current.property.id ? '/api/occupancy?' + new URLSearchParams({property_id: destinationId}) : null,
  );
  const receiver = useLodgingQuery<LodgingReservationData>(open ? path + '?' + new URLSearchParams({property_id: destinationId}) : null);
  const write = useLodgingWrite(path, onSaved);
  const candidate = destinationId === current.property.id ? current : destination.data;
  const property = candidate?.property.id === destinationId ? candidate : undefined;
  const busy = write.pending || catalog.loading || destination.loading || receiver.loading;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!property || busy) return;
    const form = new FormData(event.currentTarget);
    const bed = bedInput(property, bedSelection);
    if (!bed) return;
    void write.save({action: 'transfer', id: reservation.id, expected_revision: reservation.revision,
      property_revision: reservation.property_revision, reason: form.get('reason'),
      destination: {...bed, starts_on: form.get('starts_on'), ends_on: form.get('ends_on'), reception: receptionInput(form)},
      ...(reservation.status === 'checked_in' ? {transfer_on: form.get('starts_on')} : {})});
  };
  return <details className="clean-inset" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Trocar leito ou alojamento</summary>
    <form onSubmit={submit}>
      <fieldset className="correction-fields" disabled={busy}>
        <label className="field"><span>Imóvel de destino</span><select value={destinationId} onChange={event => {
          setDestinationId(event.target.value);
          setBedSelection(emptyBedSelection);
        }}>
          <option value={current.property.id}>{current.property.name}</option>
          {catalog.data?.properties.filter(item => item.id !== current.property.id && item.state_code === current.property.state_code && !item.archived_at)
            .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {destination.loading && <p className="occ-help" role="status">Carregando quartos do destino…</p>}
        <BedFields detail={property} value={bedSelection} onChange={setBedSelection}/>
        <div className="two-col">
          <label className="field"><span>{reservation.status === 'checked_in' ? 'Data da troca efetiva' : 'Chegada prevista no destino'}</span>
            <input type="date" name="starts_on" required defaultValue={reservation.status === 'checked_in' ? current.today : reservation.starts_on}
              max={reservation.status === 'checked_in' ? current.today : undefined}/></label>
          <label className="field"><span>Saída prevista no destino</span>
            <input type="date" name="ends_on" required defaultValue={reservation.ends_on}/></label>
        </div>
        <ReceptionFields key={destinationId} options={receiver.data?.reception_options ?? []}/>
        <label className="field"><span>Motivo da troca</span><textarea name="reason" maxLength={1200} required rows={2}/></label>
        <label className="confirm"><input type="checkbox" required/><span>Conferi o destino e as datas.</span></label>
        <button className="button" type="submit" disabled={!property?.rooms.some(room => room.capacity_confirmed && room.capacity)}>
          {write.pending ? 'Registrando…' : 'Registrar troca'}
        </button>
      </fieldset>
      {(write.error || destination.error || catalog.error || receiver.error) &&
        <p role="alert" className="error">{write.error || destination.error || catalog.error || receiver.error}</p>}
    </form>
  </details>;
}

function ReservationActions({reservation, detail, options, onSaved}: {
  reservation: LodgingReservation; detail: OccupancyDetail; options: ReceptionOptions; onSaved: () => void;
}) {
  const write = useLodgingWrite(path, onSaved);
  const base = {id: reservation.id, expected_revision: reservation.revision, property_revision: reservation.property_revision};
  if (reservation.status !== 'reserved' && reservation.status !== 'checked_in') return null;
  return <>
    <details className="clean-inset">
      <summary>Atualizar responsável pela recepção</summary>
      <form onSubmit={event => {
        event.preventDefault();
        void write.save({...base, action: 'update_reception', reception: receptionInput(new FormData(event.currentTarget))});
      }}>
        <fieldset className="correction-fields" disabled={write.pending}>
          <ReceptionFields options={options} initial={reservation.reception}/>
          <label className="confirm"><input type="checkbox" required/><span>Conferi a designação e os dados de contato.</span></label>
          <button className="button secondary" type="submit">Salvar recepção</button>
        </fieldset>
      </form>
    </details>
    {reservation.status === 'reserved' && <>
      {reservation.orientation_ready && reservation.orientation_confirmed_version !== reservation.allocation_version && <form
        onSubmit={event => {event.preventDefault(); void write.save({...base, action: 'confirm_orientation', allocation_version: reservation.allocation_version});}}>
        <fieldset className="correction-fields" disabled={write.pending || reservation.needs_relocation}>
          <label className="confirm"><input type="checkbox" required/><span>Conferi a orientação atual e os contatos corporativos.</span></label>
          <button className="button secondary" type="submit">Confirmar orientação</button>
        </fieldset>
      </form>}
      <details className="clean-inset">
        <summary>Confirmar chegada efetiva</summary>
        <form onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          if (reservation.person_revision === null) return;
          void write.save({...base, action: 'check_in', person_revision: reservation.person_revision, entry_on: form.get('entry_on'), shift: form.get('shift')});
        }}>
          <fieldset className="correction-fields" disabled={write.pending || reservation.needs_relocation || reservation.person_revision === null}>
            <label className="field"><span>Data da chegada</span><input name="entry_on" type="date" min={reservation.starts_on} max={detail.today} defaultValue={detail.today} required/></label>
            <label className="field"><span>Turno</span><input name="shift" maxLength={80}/></label>
            <label className="confirm"><input type="checkbox" required/><span>Confirmei presencialmente a chegada.</span></label>
            <button className="button" type="submit">Registrar check-in</button>
          </fieldset>
        </form>
      </details>
      <details>
        <summary>Cancelar reserva</summary>
        <form onSubmit={event => {event.preventDefault(); const form = new FormData(event.currentTarget);
          void write.save({...base, action: 'cancel', reason: form.get('reason')});}}>
          <fieldset className="correction-fields" disabled={write.pending}>
            <label className="field"><span>Motivo do cancelamento</span><input name="reason" maxLength={1200} required/></label>
            <label className="confirm"><input type="checkbox" required/><span>Confirmo o cancelamento desta reserva.</span></label>
            <button className="button secondary" type="submit">Registrar cancelamento</button>
          </fieldset>
        </form>
      </details>
    </>}
    <ReservationTransfer reservation={reservation} current={detail} onSaved={onSaved}/>
    {write.error && <p role="alert" className="error">{write.error}</p>}
  </>;
}

export default function LodgingReservations({detail, disabled, onChanged}: {detail: OccupancyDetail; disabled: boolean; onChanged: () => void}) {
  const propertyId = detail.property.id;
  const [bedSelection, setBedSelection] = useState(emptyBedSelection);
  const query = useLodgingQuery<LodgingReservationData>(path + '?' + new URLSearchParams({property_id: propertyId}), detail.vacancies);
  const updated = () => {query.refresh(); onChanged();};
  const write = useLodgingWrite(path, updated);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const person = detail.people.find(item => item.id === form.get('person'));
    const bed = bedInput(detail, bedSelection);
    if (!person || !bed) return;
    const saved = await write.save({action: 'reserve', ...bed, person_profile_id: person.id, person_revision: person.revision,
      starts_on: form.get('starts_on'), ends_on: form.get('ends_on'), reception: receptionInput(form)});
    if (saved) {
      element.reset();
      setBedSelection(emptyBedSelection);
    }
  }

  return <section className="occ-panel lodging-action-panel" aria-labelledby="lodging-reservations-title">
    <div className="occ-section-heading"><h2 id="lodging-reservations-title">Reservas e recepção</h2>
      <a href="/ocupacao?intent=guest" className="text-button">Pré-cadastrar hóspede</a>
    </div>
    {query.loading && <p role="status">Carregando reservas…</p>}
    {query.error && <p className="error" role="alert">{query.error} <button className="button secondary" type="button" onClick={query.refresh}>Atualizar</button></p>}
    {query.data && <>
      <details className="clean-inset">
        <summary>Reservar leito</summary>
        <form onSubmit={submit}>
          <fieldset className="correction-fields" disabled={disabled || write.pending || query.loading}>
            <label className="field"><span>Hóspede cadastrado</span><select name="person" required defaultValue="">
              <option value="">Selecione</option>
              {detail.people.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
            </select></label>
            <BedFields detail={detail} value={bedSelection} onChange={setBedSelection}/>
            <div className="two-col">
              <label className="field"><span>Chegada prevista</span><input type="date" name="starts_on" min={detail.today} defaultValue={detail.today} required/></label>
              <label className="field"><span>Saída prevista</span><input type="date" name="ends_on" required/></label>
            </div>
            <ReceptionFields options={query.data.reception_options}/>
            <label className="confirm"><input type="checkbox" required/><span>Conferi o hóspede, o leito e o período.</span></label>
            <button className="button" type="submit" disabled={!detail.rooms.some(room => room.capacity_confirmed && room.capacity)}>
              {write.pending ? 'Reservando…' : 'Registrar reserva'}
            </button>
          </fieldset>
          {write.error && <p role="alert" className="error">{write.error}</p>}
        </form>
      </details>
      {query.data.reservations.length === 0 && <p className="occ-help">Nenhuma reserva neste imóvel.</p>}
      {query.data.reservations.map(reservation => <article className="clean-inset lodging-occurrence" key={reservation.id}>
        <h3>{reservation.person.display_name}</h3>
        <span className="pill neutral">{statuses[reservation.status]}</span>
        <p>{reservation.property.name} · {reservation.property.room_name} · Leito {reservation.slot_number}</p>
        <p>{reservation.property.address || 'Endereço a confirmar'}</p>
        <p>Chegada prevista {occupancyDate(reservation.expected_arrival_on)} · Saída prevista {occupancyDate(reservation.ends_on)}</p>
        {reservation.reception?.name && <p>{reservation.reception.name} · {reservation.reception.role}
          {reservation.reception.contact_is_corporate && reservation.reception.contact && ' · ' + reservation.reception.contact}
          {reservation.reception.duty && ' · Plantão ' + reservation.reception.duty}</p>}
        {reservation.needs_relocation && <p className="occ-info" role="status">Realocação necessária. Confira os impedimentos antes de confirmar a chegada.</p>}
        {!reservation.orientation_ready && reservation.status === 'reserved' && <p className="occ-info" role="status">
          Complete o endereço e a recepção, incluindo responsável, função, contato corporativo e plantão, antes de confirmar a orientação.
        </p>}
        {reservation.orientation_confirmed_version === reservation.allocation_version &&
          <p>Orientação {reservation.allocation_version} confirmada</p>}
        {!disabled && !query.loading && <ReservationActions key={reservation.revision} reservation={reservation} detail={detail}
          options={query.data!.reception_options} onSaved={updated}/>}
        <details>
          <summary>Histórico de orientações e movimentações</summary>
          <ul>{query.data!.events.filter(event => event.reservation_id === reservation.id).map(event => <li key={event.id}>
            <strong>{actions[event.action] || event.action}</strong> · {event.actor_name} · {new Date(event.created_at).toLocaleString('pt-BR', {timeZone: 'America/Belem'})}
            {event.reason && <p>{event.reason}</p>}
            <PreviousOrientation action={event.action} snapshot={event.before}/>
          </li>)}</ul>
        </details>
      </article>)}
    </>}
  </section>;
}

function PreviousOrientation({action, snapshot}: {action: string; snapshot: unknown}) {
  if (!snapshot || typeof snapshot !== 'object' || !['transfer', 'update_reception'].includes(action)) return null;
  const previous = snapshot as Partial<LodgingReservation>;
  if (!previous.property?.name) return null;
  return <details>
    <summary>Orientação anterior</summary>
    <p>{previous.property.name} · {previous.property.room_name} · Leito {previous.slot_number}</p>
    {previous.property.address && <p>{previous.property.address}</p>}
    {previous.starts_on && <p>Chegada prevista {occupancyDate(previous.starts_on)}</p>}
    {previous.reception?.name && <p>{previous.reception.name} · {previous.reception.role}
      {previous.reception.contact_is_corporate && previous.reception.contact && ' · ' + previous.reception.contact}
      {previous.reception.duty && ' · Plantão ' + previous.reception.duty}</p>}
  </details>;
}
