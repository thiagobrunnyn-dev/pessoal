// Correlated anti-joins keep the audit trail and idempotency keys intact. Only
// hard-coded SQL aliases are permitted here. Do not pass request parameters.
type Ref = 't' | 'm' | 'r' | 'a' | 'i' | 'maintenance' | 'request_intakes' | 'photos' | 'service_reviews';
type Key = 'id' | 'entity_id' | 'item_id' | 'maintenance_id';
function visible(type:'maintenance'|'request_intake', ref:Ref, key:Key, regionalSource:boolean) {
  const table = regionalSource ? 'main.archived_operational_tests' : 'archived_operational_tests';
  return `NOT EXISTS(SELECT 1 FROM ${table} trash WHERE trash.owner_id=${ref}.owner_id AND trash.item_type='${type}' AND trash.item_id=${ref}.${key})`;
}
export const activeMaintenance = (ref:Ref, key:Key='id') => visible('maintenance',ref,key,false);
export const activeIntake = (ref:Ref) => visible('request_intake',ref,'id',false);
export const regionalVisibility = (type:'maintenance'|'request_intake') => visible(type,'t','id',true);
export const activeNotice = (ref:'n'|'request_notices') =>
  `(${ref}.source<>'intake' OR NOT EXISTS(SELECT 1 FROM archived_operational_tests trash WHERE trash.owner_id=${ref}.owner_id AND trash.item_type='request_intake' AND trash.item_id=${ref}.source_id))`;
