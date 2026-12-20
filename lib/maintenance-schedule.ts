import {maintenanceEvidenceSql} from './maintenance-evidence';
import {db} from './maintenance';
// Only the last explicit change to a baseline may give it a custom deadline.
// An ordinary edit (including a move) keeps the cycle on the same appliance.
// Never let an unreadable legacy snapshot break recording a completed visit.
export const BASELINE_LABEL_DUE=`(SELECT CASE
    WHEN NOT json_valid(c.after_snapshot) OR NOT json_valid(c.before_snapshot)
    THEN (SELECT s0.due_date FROM maintenance_schedule s0
      WHERE s0.equipment_id=e.id AND s0.owner_id=e.owner_id
      AND s0.cycle_id='baseline:'||e.id||':'||e.baseline_date AND s0.last_service_date=e.baseline_date)
    WHEN json_extract(c.after_snapshot,'$.maintenance_label.scheduleUpdated')=1
      AND json_extract(c.after_snapshot,'$.maintenance_label.service_date')=e.baseline_date
      AND json_extract(c.after_snapshot,'$.maintenance_label.due_date')>e.baseline_date
      AND date(json_extract(c.after_snapshot,'$.maintenance_label.due_date'),'+0 days')=json_extract(c.after_snapshot,'$.maintenance_label.due_date')
    THEN json_extract(c.after_snapshot,'$.maintenance_label.due_date') END
   FROM equipment_changes c WHERE c.equipment_id=e.id AND c.owner_id=e.owner_id
     AND CASE WHEN json_valid(c.after_snapshot) AND json_valid(c.before_snapshot)
       THEN json_extract(c.after_snapshot,'$.maintenance_label.scheduleUpdated')=1
         OR json_extract(c.before_snapshot,'$.baseline_date') IS NOT json_extract(c.after_snapshot,'$.baseline_date')
       ELSE 1 END
   ORDER BY c.revision DESC LIMIT 1)`;
// Run in the same D1 batch as the insert/classification. Candidates are read inside
// that transaction, so concurrent visits cannot be overwritten by a stale JS read.
export function recomputeSchedule(ownerId:string,equipmentId:string,now:string,requiredRecordId?:string,authorization?:{sql:string;args:(string|number)[]}){
 const statement=`WITH candidates AS (
 SELECT service_date last_date,id cycle_id,service_time sort_time,created_at sort_created,1 priority,NULL explicit_due FROM maintenance m WHERE equipment_id=? AND owner_id=? AND is_test=0 AND completion_status='completed' AND ${maintenanceEvidenceSql('m')}
 UNION ALL
 SELECT e.baseline_date,'baseline:'||e.id||':'||e.baseline_date,'','',0,${BASELINE_LABEL_DUE}
 FROM equipment e WHERE e.id=? AND e.owner_id=? AND e.baseline_date IS NOT NULL
 ), chosen AS (SELECT last_date,cycle_id,coalesce(explicit_due,date(last_date,'+90 days')) due
 FROM candidates ORDER BY last_date DESC,priority DESC,sort_time DESC,sort_created DESC,cycle_id DESC LIMIT 1)
 UPDATE maintenance_schedule SET last_service_date=(SELECT last_date FROM chosen),due_date=(SELECT due FROM chosen),
 alert_date=(SELECT date(due,'-5 days') FROM chosen),interval_days=coalesce((SELECT CAST(julianday(due)-julianday(last_date) AS INTEGER) FROM chosen),90),
 cycle_id=(SELECT cycle_id FROM chosen),updated_at=? WHERE equipment_id=? AND owner_id=?${requiredRecordId?' AND EXISTS(SELECT 1 FROM maintenance WHERE id=? AND owner_id=? AND equipment_id=?)':''}${authorization?' AND '+authorization.sql:''}`;
 return db().prepare(statement).bind(equipmentId,ownerId,equipmentId,ownerId,now,equipmentId,ownerId,...(requiredRecordId?[requiredRecordId,ownerId,equipmentId]:[]),...(authorization?.args||[]));
}
