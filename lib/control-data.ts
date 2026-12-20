import {activeMaintenance} from './operational-visibility';
import {CONFIRMED_ROOM_CAPACITY_SQL} from './property-capacity';
import {VALID_SCHEDULE_CYCLE} from './schedule-validity';
import {maintenanceEvidenceSql} from './maintenance-evidence';
import {peopleForRecords} from './service-people';
import {isRegionalRequest} from './regional-access';
import {currentIntegration} from './integration-context';
import {all,first} from './maintenance';
import {equipmentForClient} from './identification-photo';
import {privateRecordLocations} from './service-location';
function splitLabelHistory(rows:any[]){
 const changes=[],labels=[];
 const canRead=!isRegionalRequest()&&!currentIntegration();
 for(const row of rows){
  let before,after;
  try{before=JSON.parse(row.before_snapshot);after=JSON.parse(row.after_snapshot);}catch{continue;}
  if(!before||!after||typeof before!=='object'||typeof after!=='object')continue;
  if(!Object.hasOwn(after,'maintenance_label')){changes.push(row);continue;}
  if(canRead){
   const {id,actor_name,created_at}=row;
   const label=after.maintenance_label;
   if(!label||typeof label.service_date!=='string'||typeof label.due_date!=='string'||
      typeof label.services!=='string'||typeof label.technician!=='string')continue;
   const {service_date,due_date,services,technician,scheduleUpdated}=label;
   labels.push({id,service_date,due_date,services,technician,created_at,actor_name,scheduleUpdated});
  }
 }
 return {changes,labels};
}
export async function controlData(ownerId:string,id?:string|null){
 if(id){const item=await first('SELECT e.*,p.name property_name,p.address,p.control_number property_control_number,p.state_code property_state_code FROM equipment e JOIN properties p ON p.id=e.property_id WHERE e.id=? AND e.owner_id=?',id,ownerId);if(!item)return null;
 const [history,images,schedule,properties,changes,recordLocations]=await Promise.all([all(`SELECT *,${maintenanceEvidenceSql('maintenance')} evidence_complete,(SELECT json_object('id',s.id,'actor_snapshot',s.actor_snapshot,'decision',s.decision,'source_revision',s.source_revision,'actor_name',s.actor_name,'updated_at',s.updated_at) FROM service_reviews s WHERE s.owner_id=maintenance.owner_id AND s.item_type='maintenance' AND s.item_id=maintenance.id) review_summary FROM maintenance WHERE equipment_id=? AND owner_id=? AND ${activeMaintenance('maintenance')} ORDER BY service_date DESC,service_time DESC,created_at DESC,id DESC`,id,ownerId),all(`SELECT ph.id,ph.maintenance_id,ph.position,ph.phase FROM photos ph JOIN maintenance m ON m.id=ph.maintenance_id AND m.owner_id=ph.owner_id WHERE m.equipment_id=? AND ph.owner_id=? AND ${activeMaintenance('m')} ORDER BY ph.position`,id,ownerId),first(`SELECT s.* FROM maintenance_schedule s JOIN equipment e ON e.id=s.equipment_id AND e.owner_id=s.owner_id WHERE s.equipment_id=? AND s.owner_id=? AND ${VALID_SCHEDULE_CYCLE}`,id,ownerId),all('SELECT id,name,address,control_number,state_code FROM properties WHERE owner_id=? AND archived_at IS NULL ORDER BY name',ownerId),all('SELECT id,before_snapshot,after_snapshot,reason,actor_name,revision,created_at FROM equipment_changes WHERE equipment_id=? AND owner_id=? ORDER BY revision DESC',id,ownerId),privateRecordLocations(ownerId,'maintenance',id)]);return {regional:isRegionalRequest(),item:equipmentForClient(item),history:await peopleForRecords(ownerId,'maintenance',history),photos:images,schedule,properties,...splitLabelHistory(changes),recordLocations};}
 const [properties,items]=await Promise.all([all(`SELECT p.id,p.name,p.address,p.control_number,p.state_code,p.worksite_id,p.revision,p.created_at,p.archived_at,p.bedrooms,p.bathrooms,p.property_level,p.declared_slots,${CONFIRMED_ROOM_CAPACITY_SQL} confirmed_room_capacity,a.id front_photo_id,g.latitude,g.longitude FROM properties p LEFT JOIN property_geolocations g ON g.property_id=p.id AND g.owner_id=p.owner_id LEFT JOIN property_front_photo_assets a ON a.id=p.front_photo_asset_id AND a.owner_id=p.owner_id AND a.property_id=p.id WHERE p.owner_id=? AND p.archived_at IS NULL ORDER BY p.name`,ownerId),all(`SELECT e.*,p.name property_name,p.address,p.control_number property_control_number,p.state_code property_state_code,s.last_service_date,s.due_date,s.alert_date FROM equipment e JOIN properties p ON p.id=e.property_id LEFT JOIN maintenance_schedule s ON s.equipment_id=e.id AND s.owner_id=e.owner_id AND ${VALID_SCHEDULE_CYCLE} WHERE e.owner_id=? AND e.archived_at IS NULL AND p.archived_at IS NULL ORDER BY e.created_at DESC`,ownerId)]);
 return {regional:isRegionalRequest(),properties,items:items.map(equipmentForClient)};
}
