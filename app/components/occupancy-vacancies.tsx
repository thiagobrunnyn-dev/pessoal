'use client';

import {useState} from 'react';
import type {VacancyOverview, VacancyStatus} from '../../lib/occupancy-vacancies';
import type {OccupancyStay} from '../../lib/occupancy';
import GuestAvatar from './occupancy-guest-avatar';

const statuses: Record<VacancyStatus, {label: string; tone: string}> = {
  available: {label: 'Disponível', tone: 'ok'},
  reserved: {label: 'Reservada', tone: 'warning'},
  occupied: {label: 'Ocupada', tone: 'neutral'},
  blocked: {label: 'Bloqueada', tone: 'warning'},
};
const statusKeys = Object.keys(statuses) as VacancyStatus[];

export default function OccupancyVacancies({overview, activeStays, disabled, onCheckIn, onConfirmCapacity}: {
  overview: VacancyOverview;
  activeStays: OccupancyStay[];
  disabled: boolean;
  onCheckIn: (roomId: string, slot: number, trigger: HTMLButtonElement) => void;
  onConfirmCapacity: (roomId: string, trigger: HTMLButtonElement) => void;
}) {
  const [roomId, setRoomId] = useState('');
  const room = overview.rooms.find(item => item.id === roomId) ?? overview.rooms[0];
  const occupants = new Map(activeStays.filter(stay => stay.current_bed_occupant && stay.room_id === room?.id)
    .map(stay => [stay.slot_number, stay]));

  return <section className="occ-panel occ-vacancy-panel" aria-labelledby="controle-vagas">
    <div className="occ-section-heading">
      <div><h2 id="controle-vagas">Controle de vagas</h2><p>Situação dos leitos na capacidade confirmada do imóvel.</p></div>
    </div>
    <dl className="occ-vacancy-totals">
      {statusKeys.map(status => <div key={status}>
        <dt>{statuses[status].label}</dt><dd>{overview.totals[status]}</dd>
      </div>)}
    </dl>
    {overview.unconfirmed_rooms > 0 && <p className="occ-info">
      Capacidade a confirmar em {overview.unconfirmed_rooms} {overview.unconfirmed_rooms === 1 ? 'quarto' : 'quartos'}.
    </p>}
    {room ? <>
      <label className="field">
        <span>Quarto no controle de vagas</span>
        <select value={room.id} onChange={event => setRoomId(event.target.value)}>
          {overview.rooms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {room.beds === null ? <button type="button" className="button secondary" disabled={disabled} onClick={event => onConfirmCapacity(room.id, event.currentTarget)}>
        Confirmar capacidade do quarto
      </button> : room.beds.length === 0 ? <p className="occ-help">Quarto sem leitos operacionais.</p> :
        <ul className="occ-vacancy-beds" aria-label={`Leitos de ${room.name}`}>
          {room.beds.map(bed => {
            const occupant = bed.status === 'occupied' || bed.status === 'blocked' ? occupants.get(bed.slot_number) : undefined;
            return <li key={bed.slot_number}>
              <div className="occ-vacancy-bed-heading">
                <strong>Leito {bed.slot_number}</strong>
                <span className={`pill ${statuses[bed.status].tone}`}>{statuses[bed.status].label}</span>
              </div>
              {occupant && <div className="occ-vacancy-occupant">
                <GuestAvatar key={occupant.person_photo_asset_id || occupant.person_profile_id} name={occupant.person_name} assetId={occupant.person_photo_asset_id}/>
                <div><strong>{occupant.person_name}</strong>{occupant.person_name_pending && <small>Nome a conferir</small>}</div>
              </div>}
              {bed.status === 'available' && <button type="button" className="button secondary" disabled={disabled} onClick={event => onCheckIn(room.id, bed.slot_number, event.currentTarget)} aria-label={`Registrar check-in no leito ${bed.slot_number}`}>
                Registrar check-in
              </button>}
            </li>;
          })}
        </ul>}
    </> : <p className="occ-help">Cadastre um quarto nesta seção para consultar os leitos.</p>}
  </section>;
}
