import type {OccupancyRoom} from './occupancy';

export type VacancyStatus = 'available' | 'reserved' | 'occupied' | 'blocked';
export type VacancyClaim = {
  room_id: string;
  slot_number: number;
  status: Exclude<VacancyStatus, 'available'>;
};
export type VacancyBed = {slot_number: number; status: VacancyStatus};
export type VacancyRoom = {
  id: string;
  name: string;
  beds: VacancyBed[] | null;
};
export type VacancyOverview = {
  rooms: VacancyRoom[];
  totals: Record<VacancyStatus, number>;
  unconfirmed_rooms: number;
};

const statusPriority = {reserved: 1, occupied: 2, blocked: 3} as const;

export type VacancyBlock = {room_id: string; slot_numbers: string | null};

export function blockedVacancyClaims(rooms: OccupancyRoom[], blocks: VacancyBlock[]): VacancyClaim[] {
  const capacities = new Map(rooms.filter(room => room.capacity_confirmed && room.capacity !== null)
    .map(room => [room.id, room.capacity!]));
  return blocks.flatMap(block => {
    const capacity = capacities.get(block.room_id);
    if (capacity === undefined) return [];
    const slots: unknown = block.slot_numbers === null
      ? Array.from({length: capacity}, (_, index) => index + 1)
      : JSON.parse(block.slot_numbers);
    if (!Array.isArray(slots) || slots.some(slot => !Number.isInteger(slot) || slot < 1 || slot > 200)) {
      throw Error('Não foi possível confirmar os leitos bloqueados.');
    }
    return slots.map(slot => ({room_id: block.room_id, slot_number: slot, status: 'blocked' as const}));
  });
}

/** Bed identity is the existing room ID plus its operational slot number. */
export function buildVacancyOverview(rooms: OccupancyRoom[], claims: VacancyClaim[]): VacancyOverview {
  const indexed = new Map<string, Map<number, VacancyClaim['status']>>();
  for (const claim of claims) {
    let slots = indexed.get(claim.room_id);
    if (!slots) {
      slots = new Map();
      indexed.set(claim.room_id, slots);
    }
    const current = slots.get(claim.slot_number);
    if (!current || statusPriority[claim.status] > statusPriority[current]) {
      slots.set(claim.slot_number, claim.status);
    }
  }

  const totals: VacancyOverview['totals'] = {available: 0, reserved: 0, occupied: 0, blocked: 0};
  let unconfirmedRooms = 0;
  const currentRooms = rooms.filter(room => !room.scope_changed).map(({id, name, capacity, capacity_confirmed}) => {
    if (!capacity_confirmed || capacity === null) {
      unconfirmedRooms++;
      return {id, name, beds: null};
    }
    const beds = Array.from({length: capacity}, (_, index) => {
      const slot_number = index + 1;
      const status: VacancyStatus = indexed.get(id)?.get(slot_number) ?? 'available';
      totals[status]++;
      return {slot_number, status};
    });
    return {id, name, beds};
  });
  return {rooms: currentRooms, totals, unconfirmed_rooms: unconfirmedRooms};
}
