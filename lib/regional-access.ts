import {WORKSITE_APPROVAL_SQL} from './worksite-revision';
import {regionalVisibility} from './operational-visibility';
import {AsyncLocalStorage} from 'node:async_hooks';
import {RequestError} from './http-security';
import {SITE_OWNER_ID} from './owner-access';
import {isSupabaseMemberId} from './member-roles';
// This restriction supplements the app's existing owner, operator and bearer authorization.
// The platform supplies these identity headers; no email or region is accepted from forms.
export const REGIONAL_EMAIL='manutencao@example.invalid';
export const REGION_POLICY={states:['PA'],allWorksites:false} as const;
const REGIONAL_MEMBER_SQL = "role='maintenance_lead' AND (email='manutencao@example.invalid' OR user_id LIKE 'supabase:%')";
// A financial allocation or UF assignment is not an authorization. The server
// supplies a read-only policy bound to the member's effective approval revision.
type WorksitePolicy=Pick<Cloudflare.Env,'MOBILIZA_MAINTENANCE_WORKSITES'>;
function approvedWorksites(policy:WorksitePolicy,memberId:string,revision:number):string[]{
 if(!Number.isSafeInteger(revision)||revision<0)return [];
 try{
  const map=JSON.parse(policy.MOBILIZA_MAINTENANCE_WORKSITES||'{}');
  if(!map||typeof map!=='object'||Array.isArray(map)||!Object.hasOwn(map,memberId))return [];
  const member=map[memberId],ids:unknown=member?.worksite_ids;
  if(member?.revision!==revision||!Array.isArray(ids)||!ids.length||
     !ids.every(x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x)))return [];
  return [...new Set<string>(ids)];
 }catch{return [];}
}
type RegionalContext={worksites:string[];regional:boolean;permitted:boolean;epoch:number;memberId:string|null;revision:number};
const context=new AsyncLocalStorage<RegionalContext>();
export const isRegionalRequest=()=>context.getStore()?.regional===true;
export function requireAssignedWorksite(id:string|null){
 const c=context.getStore();
 if(c?.regional&&(!c.permitted||!id||!c.worksites.includes(id)))
  throw new RequestError('Escolha uma obra atribuída a este acesso.',403);
}
export function regionalWriteGuard(){const c=context.getStore();if(!c?.regional)return {sql:'1',args:[] as unknown[]};return {sql:c.permitted?'EXISTS(SELECT 1 FROM regional_epoch WHERE id=1 AND version=?)':'0',args:c.permitted?[c.epoch]:[]};}
export function requireGlobalCatalog(){if(isRegionalRequest())throw new RequestError('Este cadastro é administrado pela gestão com acesso geral.',403);}
export function forbidRegionalMove(original:string,next:string){if(isRegionalRequest()&&original!==next)throw new RequestError('A transferência de imóvel deve ser feita pela gestão com acesso geral.',403);}
export async function runWithRegionalAccess<T>(request:Request,db:D1Database,run:()=>T,policy:WorksitePolicy):Promise<Awaited<T>>{
 const uid=request.headers.get('oai-authenticated-user-id'),email=(request.headers.get('oai-authenticated-user-email')||'').toLowerCase();
 let member:any=null;
 // Email only selects the restrictive path. Operational access still requires the bound approved ID.
 if(uid&&uid!==SITE_OWNER_ID)member=await db.prepare(`SELECT user_id,email,status,role,revision,password_change_required,
   ${WORKSITE_APPROVAL_SQL} AS approval_revision FROM app_members WHERE user_id=? AND (email=? OR role='maintenance_lead')`).bind(uid,REGIONAL_EMAIL).first();
 const activeGlobalAdmin=member?.role==='admin'&&member.status==='active'&&isSupabaseMemberId(member.user_id);
 const regional=!activeGlobalAdmin&&(email===REGIONAL_EMAIL||member?.email===REGIONAL_EMAIL||
  member?.role==='maintenance_lead');
 if(!regional)return await context.run({regional:false,worksites:[],permitted:false,epoch:-1,memberId:null,revision:-1},run);
 const permitted=!!(member&&member.role==='maintenance_lead'&&member.status==='active'&&member.password_change_required===0&&
  (member.email===REGIONAL_EMAIL||isSupabaseMemberId(member.user_id)));
 const epoch=permitted?await db.prepare('SELECT version FROM regional_epoch WHERE id=1').first<{version:number}>():null;
 // A missing binding or an omitted argument must never restore state-wide access.
 const worksites=permitted?approvedWorksites(policy??{},member.user_id,member.approval_revision):[];
 const c={regional:true,worksites,permitted:permitted&&!!epoch&&worksites.length>0,epoch:epoch?.version??-1,memberId:member?.user_id??null,revision:member?.revision??-1};
 return await context.run(c,async()=>{
  // A signed-in manager uses the management forms. Bearer write routes must never bypass live scope guards.
  const p=new URL(request.url).pathname;
  if(!c.permitted&&p.startsWith('/api/')&&p!=='/api/password-session')
   return Response.json({error:'Nenhuma obra autorizada neste acesso. Consulte a administração.'},{status:403,headers:{'Cache-Control':'private, no-store'}}) as Awaited<T>;
  if(request.method!=='GET'&&request.method!=='HEAD'&&(p.startsWith('/api/visits/')||p==='/api/cleaning/visit'))return Response.json({error:'Use a área de gestão da sua conta para registrar o serviço.'},{status:403,headers:{'Cache-Control':'private, no-store'}}) as Awaited<T>;
  return await run();
 });
}
export function ensureRegionalContext(email:string,userId?:string,role?:string){
 if(((role!=='admin'&&email===REGIONAL_EMAIL)||role==='maintenance_lead')&&!isRegionalRequest())
  throw new RequestError('Não foi possível validar o escopo do acesso. Atualize a página.',403);
}
export function scopedSelect(sql:string):string{
 const c=context.getStore();if(!c?.regional)return sql;
 const syntax=sql.replace(/'(?:''|[^'])*'/g,"''");
 const sources=[...syntax.matchAll(/\b(?:FROM|JOIN)\s+([A-Za-z_]\w*)/gi)].map(m=>m[1].toLowerCase());
 const known=new Set(['property_return_notices','inspection_pdf_imports','ksi_visits','ksi_visit_events','properties','equipment','maintenance','photos','maintenance_schedule','cleaning_locations','cleaning_records','cleaning_photos','cleaning_page_opens','clients','cost_centers','housing_handovers','work_orders','work_order_events','work_order_photos','property_geolocations','record_geolocations','equipment_changes','correction_events','operation_plans','service_reviews','operation_events','visit_grants','visit_sessions','visit_rate_limits','cleaning_grants','cleaning_sessions','app_members','regional_epoch','regional_snapshots','regional_assignments','archive_events','person_profiles','person_number_counters','person_photo_assets','guest_document_assets','person_profile_events','service_attributions','execution_acceptances','property_front_photo_assets','mobilizations','mobilization_events','mobilization_photos','property_furniture','property_furniture_events','property_furniture_photos','property_inspections','property_inspection_events','property_inspection_photos','property_inspection_signatures','property_creation_requests','vehicles','vehicle_events','occupancy_property_scopes','occupancy_rooms','occupancy_room_photos','occupancy_stays','occupancy_events','occupancy_imports','mural_documents','mural_document_versions','mural_document_events','equipment_public_events','service_providers','service_provider_events','property_services','property_service_events','property_service_files','property_service_schedule','guest_channels','guest_channel_events','guest_channel_sessions','guest_submissions','guest_submission_events','guest_submission_photos','request_form_sessions','request_intakes','request_intake_events','request_intake_files','archived_operational_tests','json_each']);
 if(!/^\s*SELECT\b/i.test(syntax)||/["`\[\]]|\bmain\s*\.|;|--|\/\*/i.test(syntax)||sources.some(t=>!known.has(t)))throw new RequestError('Consulta indisponível para este escopo.',403);
 return regionCTEs(c.permitted)+sql;
}
// CTEs shadow only known application tables. The immutable record snapshot and current
// property must both be in scope, so moving a parent cannot disclose another state's history.
export function scopedReadArgs(args:unknown[]){const c=context.getStore();return c?.regional?[c.memberId??'',c.revision,JSON.stringify(c.worksites),...args]:args;}
function regionCTEs(permitted:boolean){
 const state="t.state_code='PA' AND EXISTS(SELECT 1 FROM __regional_auth)";
 const list:string[]=[`__regional_auth AS (SELECT user_id FROM main.app_members WHERE user_id=? AND revision=? AND status='active' AND password_change_required=0 AND ${REGIONAL_MEMBER_SQL}${permitted?'':' AND 0'})`];const add=(name:string,where:string,cols='t.*')=>list.push(`${name} AS (SELECT t.rowid AS rowid,${cols} FROM main.${name} t WHERE ${where})`);
 list.push('archived_operational_tests AS (SELECT owner_id,item_type,item_id FROM main.archived_operational_tests WHERE 0)'); const snap=(type:string,id='t.id')=>`EXISTS(SELECT 1 FROM regional_snapshots rs WHERE rs.entity_type='${type}' AND rs.entity_id=${id})`;
 list.push(`__allowed_sites AS (SELECT DISTINCT cc.id,cc.owner_id FROM main.cost_centers cc
   JOIN main.clients c ON c.owner_id=cc.owner_id AND c.id=cc.client_id
   JOIN main.properties p ON p.owner_id=cc.owner_id AND p.worksite_id=cc.id AND p.state_code='PA'
   JOIN json_each(?) assigned ON assigned.value=cc.id
   CROSS JOIN __regional_auth
   WHERE cc.archived_at IS NULL AND c.archived_at IS NULL)`);
 const site=' AND t.worksite_id IN(SELECT id FROM __allowed_sites)';
 const center=' AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM __allowed_sites))';
 // __allowed_sites already joins the live, approved member.
 add('regional_snapshots',"t.state_code='PA'"+site+(' AND (t.previous_worksite_id IS NULL OR t.previous_worksite_id IN(SELECT id FROM __allowed_sites))')+" AND (previous_state_code IS NULL OR previous_state_code='PA')");
 add('properties',"t.state_code='PA'"+site);
 add('occupancy_imports',`t.actor_user_id IN (SELECT user_id FROM __regional_auth)
  AND CASE WHEN json_valid(t.plan) THEN json_array_length(t.plan,'$.houses')>0 AND NOT EXISTS (
    SELECT 1 FROM json_each(t.plan,'$.houses') h WHERE NOT EXISTS (
     SELECT 1 FROM properties p WHERE p.owner_id=t.owner_id AND p.id=json_extract(h.value,'$.property_id')
       AND p.worksite_id=json_extract(h.value,'$.worksite_id'))) ELSE 0 END`);
 add('property_creation_requests',"1"+site+" AND t.state_code='PA' AND EXISTS(SELECT 1 FROM properties p WHERE p.id=t.property_id AND p.owner_id=t.owner_id)");
 add('property_front_photo_assets',"1"+site+" AND t.state_code='PA' AND t.property_id IN(SELECT id FROM properties)");
 // Resolve both visibility flags once per item to stay within SQLite's nested-view limit.
 list.push(`equipment AS (SELECT t.rowid AS rowid,t.id,t.owner_id,t.public_history_enabled,t.public_history_revision,t.archived_at,t.archive_event_id,t.property_id,t.name,t.location,t.brand_model,t.serial,CASE WHEN history.identification THEN t.identification_photo_key END identification_photo_key,CASE WHEN history.identification THEN t.identification_photo_type END identification_photo_type,CASE WHEN history.identification THEN t.identification_photo_size END identification_photo_size,CASE WHEN history.identification THEN t.identification_photo_created_at END identification_photo_created_at,CASE WHEN history.baseline THEN t.baseline_date END baseline_date,t.checklist,t.revision,t.last_change_id,t.created_at
  FROM main.equipment t LEFT JOIN (
    SELECT entity_id,MAX(entity_type='identification') identification,MAX(entity_type='baseline') baseline
    FROM regional_snapshots WHERE entity_type IN ('identification','baseline') GROUP BY entity_id
  ) history ON history.entity_id=t.id
  WHERE t.property_id IN(SELECT id FROM properties))`);
 add('equipment_public_events','0');
 add('cleaning_locations','t.property_id IN(SELECT id FROM properties)');
 add('maintenance',"t.equipment_id IN(SELECT id FROM equipment) AND "+snap('maintenance')+" AND "+regionalVisibility('maintenance'));
 add('photos','t.maintenance_id IN(SELECT id FROM maintenance)');
 add('cleaning_records',"t.location_id IN(SELECT id FROM cleaning_locations) AND "+snap('cleaning_record'));
 add('cleaning_photos','t.record_id IN(SELECT id FROM cleaning_records)');
 add('housing_handovers',"t.property_id IN(SELECT id FROM properties) AND "+snap('handover')+center);
 add('mobilizations',"t.state_code='PA' AND t.property_id IN(SELECT id FROM properties) AND "+snap('mobilization')+center+site);
 add('mobilization_events',"t.mobilization_id IN(SELECT id FROM mobilizations) AND "+snap('mobilization_event'));
 add('mobilization_photos','t.mobilization_id IN(SELECT id FROM mobilizations) AND t.event_id IN(SELECT id FROM mobilization_events)');
 add('property_furniture',"t.state_code='PA' AND EXISTS(SELECT 1 FROM properties p WHERE p.id=t.property_id AND p.owner_id=t.owner_id AND p.state_code IS t.state_code AND p.worksite_id IS t.worksite_id)");
 add('property_furniture_events',"t.furniture_id IN(SELECT id FROM property_furniture) AND t.state_code='PA'");
 add('property_furniture_photos','t.furniture_id IN(SELECT id FROM property_furniture) AND t.event_id IN(SELECT id FROM property_furniture_events)');
 add('property_inspections',"t.state_code='PA' AND t.property_id IN(SELECT id FROM properties) AND "+snap('property_inspection')+site);
 add('property_inspection_events',"t.inspection_id IN(SELECT id FROM property_inspections) AND t.property_id IN(SELECT id FROM properties) AND "+snap('property_inspection_event'));
 add('property_inspection_photos','t.inspection_id IN(SELECT id FROM property_inspections) AND t.event_id IN(SELECT id FROM property_inspection_events) AND t.property_id IN(SELECT id FROM properties)');
 add('property_inspection_signatures','t.inspection_id IN(SELECT id FROM property_inspections) AND t.event_id IN(SELECT id FROM property_inspection_events) AND t.property_id IN(SELECT id FROM properties)');
 // Occupancy uses a monotonic property scope generation. A PA -> MG -> PA move never
 // makes an earlier generation visible again, including on direct event/stay reads.
 add('occupancy_property_scopes','t.property_id IN(SELECT id FROM properties)');
 const occupancyScope="t.state_code='PA' AND EXISTS(SELECT 1 FROM properties p WHERE p.id=t.property_id AND p.owner_id=t.owner_id AND p.state_code IS t.state_code AND p.worksite_id IS t.worksite_id AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=t.scope_version)";
 const muralScope="t.property_id IS NOT NULL AND t.state_code='PA' AND EXISTS(SELECT 1 FROM properties p WHERE p.id=t.property_id AND p.owner_id=t.owner_id AND p.state_code IS t.state_code AND p.worksite_id IS t.worksite_id AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=t.scope_version)";
 add('guest_channels',muralScope,"t.id,t.owner_id,t.property_id,NULL token_hash,NULL token_value,t.enabled,t.revision,t.state_code,t.worksite_id,t.scope_version,t.last_event_id,t.created_at,t.updated_at");
 add('guest_channel_events','0');add('guest_channel_sessions','0');
 add('guest_submissions',muralScope);
 add('guest_submission_events',muralScope+' AND t.submission_id IN(SELECT id FROM guest_submissions)');
 add('guest_submission_photos','t.submission_id IN(SELECT id FROM guest_submissions)');
 add('request_form_sessions','0');
 add('request_intakes',regionalVisibility('request_intake')+site+" AND t.assigned_at IS NOT NULL AND t.state_code='PA' AND EXISTS(SELECT 1 FROM __regional_auth) AND (t.property_id IS NULL OR EXISTS(SELECT 1 FROM properties p WHERE p.id=t.property_id AND p.owner_id=t.owner_id AND p.state_code IS t.state_code AND p.worksite_id IS t.worksite_id AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=t.scope_version)) AND (t.client_id IS NULL OR t.client_id IN(SELECT id FROM clients)) AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM cost_centers))");
 add('request_intake_events',"t.state_code='PA' AND t.intake_id IN(SELECT id FROM request_intakes)");
 add('request_intake_files','t.intake_id IN(SELECT id FROM request_intakes)');
 add('service_providers',"EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(t.scope_states) THEN t.scope_states ELSE '[]' END) ps WHERE ps.value='PA')"+' AND EXISTS(SELECT 1 FROM __regional_auth)');
 add('service_provider_events','0');
 add('property_return_notices',muralScope);
 add('inspection_pdf_imports',muralScope);
 add('ksi_visits',muralScope);
 add('ksi_visit_events',muralScope);
 add('property_services',muralScope);
 add('property_service_events',muralScope+' AND t.record_id IN(SELECT id FROM property_services)');
 add('property_service_files',muralScope+' AND t.record_id IN(SELECT id FROM property_services)');
 add('property_service_schedule',muralScope+' AND t.record_id IN(SELECT id FROM property_services)');
 add('mural_documents',muralScope);
 add('mural_document_versions',muralScope+' AND t.document_id IN(SELECT id FROM mural_documents)');
 add('mural_document_events',muralScope+' AND t.document_id IN(SELECT id FROM mural_documents)');
 add('occupancy_rooms',occupancyScope);
 add('occupancy_room_photos',occupancyScope+' AND t.room_id IN(SELECT id FROM occupancy_rooms)');
 add('occupancy_stays',occupancyScope+' AND t.room_id IN(SELECT id FROM occupancy_rooms)',"t.id,t.owner_id,t.property_id,t.room_id,t.state_code,t.worksite_id,t.scope_version,t.room_name,t.slot_number,t.person_profile_id,t.person_name,t.person_title,t.shift,t.entry_on,t.exit_on,t.revision,t.last_event_id,t.request_id,t.request_fingerprint,t.actor_user_id,t.actor_name,t.created_at,t.updated_at,t.planned_exit_on,t.assignment_captured_at,CASE WHEN (t.client_id IS NULL OR t.client_id IN(SELECT id FROM clients)) AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM cost_centers)) THEN t.client_id END client_id,CASE WHEN (t.client_id IS NULL OR t.client_id IN(SELECT id FROM clients)) AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM cost_centers)) THEN t.client_name END client_name,CASE WHEN (t.client_id IS NULL OR t.client_id IN(SELECT id FROM clients)) AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM cost_centers)) THEN t.cost_center_id END cost_center_id,CASE WHEN (t.client_id IS NULL OR t.client_id IN(SELECT id FROM clients)) AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM cost_centers)) THEN t.cost_center_name END cost_center_name,CASE WHEN (t.client_id IS NULL OR t.client_id IN(SELECT id FROM clients)) AND (t.cost_center_id IS NULL OR t.cost_center_id IN(SELECT id FROM cost_centers)) THEN 0 ELSE 1 END assignment_unavailable");
 add('occupancy_events',occupancyScope+' AND t.room_id IN(SELECT id FROM occupancy_rooms) AND (t.stay_id IS NULL OR t.stay_id IN(SELECT id FROM occupancy_stays))',"t.id,t.owner_id,t.property_id,t.room_id,t.stay_id,t.state_code,t.worksite_id,t.scope_version,t.action,t.revision,t.actor_user_id,t.actor_name,t.request_id,t.request_fingerprint,t.created_at,json_remove(t.before_snapshot,'$.client_id','$.client_name','$.cost_center_id','$.cost_center_name') before_snapshot,json_remove(t.after_snapshot,'$.client_id','$.client_name','$.cost_center_id','$.cost_center_name') after_snapshot");
 add('work_orders',"t.property_id IN(SELECT id FROM properties) AND "+snap('work_order')+center);
 add('work_order_events',"t.work_order_id IN(SELECT id FROM work_orders) AND "+snap('work_order_event'));
 add('work_order_photos','t.work_order_id IN(SELECT id FROM work_orders) AND t.event_id IN(SELECT id FROM work_order_events)');
 add('maintenance_schedule',"t.equipment_id IN(SELECT id FROM equipment) AND (t.cycle_id IN(SELECT id FROM maintenance WHERE is_test=0 AND completion_status='completed') OR EXISTS(SELECT 1 FROM equipment e WHERE e.id=t.equipment_id AND e.baseline_date IS NOT NULL AND t.cycle_id='baseline:'||e.id||':'||e.baseline_date))");
 add('property_geolocations',"t.property_id IN(SELECT id FROM properties) AND "+snap('property_point','t.property_id'));
 add('record_geolocations',"(t.record_type='maintenance' AND t.record_id IN(SELECT id FROM maintenance)) OR (t.record_type='cleaning' AND t.record_id IN(SELECT id FROM cleaning_records))");
 add('cleaning_page_opens',"t.location_id IN(SELECT id FROM cleaning_locations) AND "+snap('cleaning_open'));
 add('cost_centers','t.id IN(SELECT id FROM __allowed_sites)');
 add('clients','t.id IN(SELECT client_id FROM cost_centers)');
 add('equipment_changes',"t.equipment_id IN(SELECT id FROM equipment) AND CASE WHEN json_valid(t.before_snapshot) AND json_valid(t.after_snapshot) THEN json_extract(t.before_snapshot,'$.baseline_date') IS NULL AND json_extract(t.after_snapshot,'$.baseline_date') IS NULL AND json_type(t.after_snapshot,'$.maintenance_label') IS NULL ELSE 0 END AND "+snap('equipment_change'));
 // Corrections can contain arbitrary earlier snapshots. They remain available to global managers.
 add('correction_events','0');
 const current="(t.item_type='air' AND t.item_id IN(SELECT id FROM equipment)) OR (t.item_type='cleaning' AND t.item_id IN(SELECT id FROM cleaning_locations)) OR (t.item_type IN('work_order','order') AND t.item_id IN(SELECT id FROM work_orders)) OR (t.item_type='maintenance' AND t.item_id IN(SELECT id FROM maintenance)) OR (t.item_type='cleaning_record' AND t.item_id IN(SELECT id FROM cleaning_records))";
 add('operation_plans',`(${current}) AND ${snap('operation_plan')}`);add('service_reviews',`(${current}) AND ${snap('service_review')}`);
 add('operation_events',`((t.kind='plan' AND t.entity_id IN(SELECT id FROM operation_plans)) OR (t.kind='review' AND t.entity_id IN(SELECT id FROM service_reviews))) AND ${snap('operation_event')}`);
 add('visit_grants','t.equipment_id IN(SELECT id FROM equipment)');add('visit_sessions','t.grant_id IN(SELECT id FROM visit_grants)');
 add('cleaning_grants','t.location_id IN(SELECT id FROM cleaning_locations)');add('cleaning_sessions','t.grant_id IN(SELECT id FROM cleaning_grants)');
 add('vehicles',state);
 add('vehicle_events',"t.state_code='PA' AND t.vehicle_id IN(SELECT id FROM vehicles) AND (json_type(t.before_snapshot)='null' OR t.previous_state_code='PA')");
 // Only a membership check is needed here. Avoid expanding the masked stay
 // projections and nested client catalogs into every caretaker/photo query.
 add('person_profiles',state+` AND (t.cost_center_id IN(SELECT id FROM __allowed_sites)
  OR (t.cost_center_id IS NULL AND (t.app_member_user_id IN(SELECT user_id FROM __regional_auth)
    OR EXISTS (SELECT 1 FROM main.occupancy_stays s JOIN occupancy_rooms r
      ON r.id=s.room_id AND r.owner_id=s.owner_id AND r.property_id=s.property_id
      AND r.state_code=s.state_code AND r.worksite_id=s.worksite_id AND r.scope_version=s.scope_version
      WHERE s.owner_id=t.owner_id AND s.person_profile_id=t.id AND s.exit_on IS NULL))))`);add('person_number_counters','0');
 add('service_attributions',"((t.entity_type='maintenance' AND t.entity_id IN(SELECT id FROM maintenance)) OR (t.entity_type='cleaning_record' AND t.entity_id IN(SELECT id FROM cleaning_records)) OR (t.entity_type='work_order' AND t.entity_id IN(SELECT id FROM work_orders)) OR (t.entity_type='handover' AND t.entity_id IN(SELECT id FROM housing_handovers))) AND "+snap('service_attribution'));
 add('execution_acceptances','t.attribution_id IN(SELECT id FROM service_attributions)');
 add('guest_document_assets',"t.state_code='PA' AND EXISTS(SELECT 1 FROM person_profiles p WHERE p.id=t.profile_id AND p.owner_id=t.owner_id AND p.state_code='PA' AND p.directory='guest')");
 add('person_photo_assets',`t.profile_id IN(SELECT id FROM person_profiles) OR t.id IN(SELECT executor_photo_asset_id FROM service_attributions) OR t.id IN(SELECT actor_photo_asset_id FROM service_attributions) OR t.id IN(SELECT json_extract(actor_snapshot,'$.photo_asset_id') FROM service_reviews WHERE actor_snapshot IS NOT NULL)`);
 add('person_profile_events',"t.profile_id IN(SELECT id FROM person_profiles) AND json_extract(t.after_snapshot,'$.state_code')='PA' AND (json_type(t.before_snapshot)='null' OR json_extract(t.before_snapshot,'$.state_code')='PA')");
 add('regional_assignments','0');
 add('archive_events',"((t.entity_type='property' AND t.entity_id IN(SELECT id FROM properties)) OR (t.entity_type='equipment' AND t.entity_id IN(SELECT id FROM equipment)) OR (t.entity_type='cleaning_location' AND t.entity_id IN(SELECT id FROM cleaning_locations))) AND "+snap('archive_event'));
 return 'WITH '+list.join(',')+' ';
}

// Call only AFTER the target was read through the scoped facade. This returns no audit content.
export async function regionalCorrectionReplay(db:D1Database,owner:string,entity:string,id:string,requestId:string){
 const c=context.getStore();if(!c?.regional||!c.permitted)return null;
 return db.prepare(`SELECT id,request_fingerprint FROM correction_events WHERE owner_id=? AND entity_type=? AND entity_id=? AND request_id=? AND actor_user_id=? AND EXISTS(SELECT 1 FROM app_members WHERE user_id=? AND revision=? AND ${REGIONAL_MEMBER_SQL} AND status='active') AND EXISTS(SELECT 1 FROM regional_epoch WHERE id=1 AND version=?)`).bind(owner,entity,id,requestId,c.memberId,c.memberId,c.revision,c.epoch).first();
}
