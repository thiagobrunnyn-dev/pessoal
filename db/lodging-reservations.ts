import {sql} from 'drizzle-orm';
import {sqliteTable,text,integer,index,uniqueIndex,check} from 'drizzle-orm/sqlite-core';
import {properties,occupancyRooms,occupancyStays,personProfiles} from './schema';

export const lodgingReservations=sqliteTable('lodging_reservations',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),personProfileId:text('person_profile_id').notNull().references(()=>personProfiles.id),
 propertyId:text('property_id').notNull().references(()=>properties.id),roomId:text('room_id').notNull().references(()=>occupancyRooms.id),slotNumber:integer('slot_number').notNull(),
 stateCode:text('state_code').notNull(),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),startsOn:text('starts_on').notNull(),endsOn:text('ends_on').notNull(),
 receptionJson:text('reception_json'),propertyJson:text('property_json').notNull(),personJson:text('person_json').notNull(),notes:text('notes').notNull().default(''),
 status:text('status').notNull().default('reserved'),stayId:text('stay_id').references(()=>occupancyStays.id),revision:integer('revision').notNull().default(1),allocationVersion:integer('allocation_version').notNull().default(1),orientationConfirmedVersion:integer('orientation_confirmed_version'),orientationConfirmedAt:text('orientation_confirmed_at'),
 lastAction:text('last_action').notNull(),lastReason:text('last_reason').notNull().default(''),lastEventId:text('last_event_id').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull(),
 actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[
 index('idx_lodging_reservation_property').on(t.ownerId,t.propertyId,t.status,t.startsOn),
 index('idx_lodging_reservation_slot_interval').on(t.ownerId,t.roomId,t.slotNumber,t.startsOn,t.endsOn),
 index('idx_lodging_reservation_person_interval').on(t.ownerId,t.personProfileId,t.startsOn,t.endsOn),
 uniqueIndex('idx_lodging_reservation_stay').on(t.ownerId,t.stayId).where(sql`${t.stayId} IS NOT NULL`),
 check('lodging_reservation_status',sql`${t.status} IN ('reserved','checked_in','checked_out','cancelled')`),
 check('lodging_reservation_slot',sql`typeof(${t.slotNumber})='integer' AND ${t.slotNumber} BETWEEN 1 AND 200`),
 check('lodging_reservation_interval',sql`${t.startsOn}<${t.endsOn} AND length(${t.startsOn})=10 AND length(${t.endsOn})=10 AND date(${t.startsOn},'+0 days') IS ${t.startsOn} AND date(${t.endsOn},'+0 days') IS ${t.endsOn}`),
 check('lodging_reservation_json',sql`json_valid(${t.propertyJson}) AND json_valid(${t.personJson}) AND (${t.receptionJson} IS NULL OR json_valid(${t.receptionJson}))`),
]);

export const lodgingReservationEvents=sqliteTable('lodging_reservation_events',{
 id:text('id').primaryKey(),reservationId:text('reservation_id').notNull().references(()=>lodgingReservations.id),ownerId:text('owner_id').notNull(),
 propertyId:text('property_id').notNull().references(()=>properties.id),roomId:text('room_id').notNull().references(()=>occupancyRooms.id),stateCode:text('state_code').notNull(),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),
 action:text('action').notNull(),revision:integer('revision').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull(),
 actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull(),
},t=>[
 uniqueIndex('idx_lodging_reservation_event_request').on(t.ownerId,t.requestId),index('idx_lodging_reservation_event_history').on(t.ownerId,t.reservationId,t.createdAt),
 check('lodging_reservation_event_action',sql`${t.action} IN ('reserve','transfer','check_in','check_out','cancel','confirm_orientation','update_reception')`),
]);
