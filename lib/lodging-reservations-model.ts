export type LodgingReservationStatus='reserved'|'checked_in'|'checked_out'|'cancelled';
export type LodgingReservationAction='reserve'|'transfer'|'check_in'|'check_out'|'cancel'|'confirm_orientation'|'update_reception';
export type LodgingReception={profile_id:string|null;name:string;role:string;contact:string;contact_is_corporate:boolean;duty:string};
export type LodgingReservation={
 id:string;person_profile_id:string;person:{id:string;display_name:string;job_title:string};
 property_id:string;room_id:string;slot_number:number;state_code:string;worksite_id:string|null;scope_version:number;
 property:{id:string;name:string;address:string;control_number:number|null;room_name:string};
 starts_on:string;ends_on:string;expected_arrival_on:string;reception:LodgingReception|null;notes:string;
 status:LodgingReservationStatus;stay_id:string|null;revision:number;allocation_version:number;
 property_revision:number;person_revision:number|null;room_revision:number|null;
 needs_relocation:boolean;orientation_ready:boolean;orientation_confirmed_version:number|null;orientation_confirmed_at:string|null;created_at:string;updated_at:string;
};
export type LodgingReservationEvent={id:string;reservation_id:string;action:LodgingReservationAction;revision:number;before:unknown;after:unknown;reason:string;actor_name:string;created_at:string};
export type LodgingReservationData={reservations:LodgingReservation[];events:LodgingReservationEvent[];reception_options:{id:string;display_name:string;job_title:string}[];today:string};
export type LodgingReceptionInput={profile_id?:string|null;name?:string;role?:string;contact:string;contact_is_corporate:boolean;duty:string}|null;
export type LodgingDestination={property_id:string;property_revision:number;room_id:string;room_revision:number;slot_number:number;starts_on:string;ends_on:string;reception?:LodgingReceptionInput};
type Confirmed={request_id:string;confirmed:true};
export type LodgingReservationInput=Confirmed&(
 | {action:'reserve';person_profile_id:string;person_revision:number;property_id:string;property_revision:number;room_id:string;room_revision:number;slot_number:number;starts_on:string;ends_on:string;reception:LodgingReceptionInput;notes?:string}
 | {action:'transfer';id:string;expected_revision:number;property_revision:number;destination:LodgingDestination;reason:string;transfer_on?:string}
 | {action:'check_in';id:string;expected_revision:number;property_revision:number;person_revision:number;entry_on:string;shift?:string}
 | {action:'cancel';id:string;expected_revision:number;property_revision:number;reason:string}
 | {action:'confirm_orientation';id:string;expected_revision:number;property_revision:number;allocation_version:number}
 | {action:'update_reception';id:string;expected_revision:number;property_revision:number;reception:LodgingReceptionInput}
);
