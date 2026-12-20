import {sql} from 'drizzle-orm';
import { sqliteTable, text, integer, index, real, uniqueIndex, check, primaryKey } from 'drizzle-orm/sqlite-core';
export const properties = sqliteTable('properties', { id:text('id').primaryKey(),propertyType:text('property_type'),propertyLevel:text('property_level'),declaredSlots:integer('declared_slots'),caretakerProfileId:text('caretaker_profile_id'),bedrooms:integer('bedrooms'),bathrooms:integer('bathrooms'),frontPhotoAssetId:text('front_photo_asset_id'),archivedAt:text('archived_at'),archiveEventId:text('archive_event_id'), ownerId:text('owner_id').notNull(),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'), name:text('name').notNull(), address:text('address').notNull(), stateCode:text('state_code'),worksiteId:text('worksite_id'),controlNumber:integer('control_number'), createdAt:text('created_at').notNull() }, t=>[index('idx_properties_owner').on(t.ownerId),uniqueIndex('idx_properties_control_number').on(t.controlNumber),index('idx_properties_worksite').on(t.worksiteId)]);
export const equipment = sqliteTable('equipment', { id:text('id').primaryKey(),publicHistoryEnabled:integer('public_history_enabled').notNull().default(1),publicHistoryRevision:integer('public_history_revision').notNull().default(0),archivedAt:text('archived_at'),archiveEventId:text('archive_event_id'), ownerId:text('owner_id').notNull(), propertyId:text('property_id').notNull().references(()=>properties.id), name:text('name').notNull(), location:text('location').notNull(), brandModel:text('brand_model').notNull().default(''), serial:text('serial').notNull().default(''), identificationPhotoKey:text('identification_photo_key'), identificationPhotoType:text('identification_photo_type'), identificationPhotoSize:integer('identification_photo_size'), identificationPhotoCreatedAt:text('identification_photo_created_at'), baselineDate:text('baseline_date'), checklist:text('checklist').notNull().default('[]'),revision:integer('revision').notNull().default(0),lastChangeId:text('last_change_id'), createdAt:text('created_at').notNull() },t=>[index('idx_equipment_owner').on(t.ownerId),index('idx_equipment_property').on(t.propertyId)]);
export const visitGrants=sqliteTable('visit_grants',{id:text('id').primaryKey(),personProfileId:text('person_profile_id'),ownerId:text('owner_id').notNull(),equipmentId:text('equipment_id').notNull().references(()=>equipment.id),technicianName:text('technician_name').notNull(),codeHash:text('code_hash').notNull(),codeSalt:text('code_salt').notNull(),createdAt:integer('created_at').notNull(),codeExpiresAt:integer('code_expires_at').notNull(),expiresAt:integer('expires_at').notNull(),revokedAt:integer('revoked_at'),redeemedAt:integer('redeemed_at'),redeemedSessionId:text('redeemed_session_id')},t=>[index('idx_visit_grants_equipment').on(t.equipmentId,t.createdAt)]);
export const visitSessions=sqliteTable('visit_sessions',{id:text('id').primaryKey(),grantId:text('grant_id').notNull().references(()=>visitGrants.id),tokenHash:text('token_hash').notNull().unique(),createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),revokedAt:integer('revoked_at')},t=>[index('idx_visit_sessions_grant').on(t.grantId)]);
export const visitRateLimits=sqliteTable('visit_rate_limits',{id:text('id').primaryKey(),attempts:integer('attempts').notNull(),expiresAt:integer('expires_at').notNull()},t=>[index('idx_visit_rate_expiry').on(t.expiresAt)]);
export const maintenance = sqliteTable('maintenance', { id:text('id').primaryKey(),evidenceVersion:integer('evidence_version').notNull().default(1),evidenceNote:text('evidence_note').notNull().default(''),peopleMetadata:text('people_metadata'), ownerId:text('owner_id').notNull(),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'), equipmentId:text('equipment_id').notNull().references(()=>equipment.id), equipmentSnapshot:text('equipment_snapshot'),serviceDate:text('service_date').notNull(), serviceTime:text('service_time').notNull(), responsible:text('responsible').notNull(), notes:text('notes').notNull().default(''), checklist:text('checklist').notNull(), createdAt:text('created_at').notNull(), photoCount:integer('photo_count').notNull(), requestId:text('request_id').notNull().unique(),recordedByUserId:text('recorded_by_user_id'),isTest:integer('is_test').notNull().default(0),completionStatus:text('completion_status').notNull().default('completed'),recordedVia:text('recorded_via').notNull().default('owner'),visitGrantId:text('visit_grant_id').references(()=>visitGrants.id) },t=>[index('idx_maintenance_equipment_date').on(t.equipmentId,t.serviceDate)]);
export const photos = sqliteTable('photos', { id:text('id').primaryKey(),phase:text('phase'), ownerId:text('owner_id').notNull(), maintenanceId:text('maintenance_id').notNull().references(()=>maintenance.id), objectKey:text('object_key').notNull(), contentType:text('content_type').notNull(), size:integer('size').notNull(), position:integer('position').notNull() },t=>[index('idx_photos_maintenance').on(t.maintenanceId)]);
export const maintenanceSchedule = sqliteTable('maintenance_schedule', { equipmentId:text('equipment_id').primaryKey().references(()=>equipment.id), ownerId:text('owner_id').notNull(), equipmentName:text('equipment_name').notNull(), propertyName:text('property_name').notNull(), address:text('address').notNull(), location:text('location').notNull(), lastServiceDate:text('last_service_date'), dueDate:text('due_date'), alertDate:text('alert_date'), intervalDays:integer('interval_days').notNull().default(90), alertDaysBefore:integer('alert_days_before').notNull().default(5), cycleId:text('cycle_id'), updatedAt:text('updated_at').notNull() },t=>[index('idx_schedule_owner_due').on(t.ownerId,t.dueDate)]);
export const cleaningLocations=sqliteTable('cleaning_locations',{id:text('id').primaryKey(),archivedAt:text('archived_at'),archiveEventId:text('archive_event_id'),ownerId:text('owner_id').notNull(),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'),propertyId:text('property_id').notNull().references(()=>properties.id),name:text('name').notNull(),catalog:text('catalog').notNull(),shareToken:text('share_token'),shareEnabled:integer('share_enabled').notNull().default(0),createdAt:text('created_at').notNull()},t=>[index('idx_cleaning_locations_owner').on(t.ownerId),index('idx_cleaning_locations_share').on(t.shareToken),index('idx_cleaning_locations_property').on(t.propertyId)]);
export const cleaningGrants=sqliteTable('cleaning_grants',{id:text('id').primaryKey(),personProfileId:text('person_profile_id'),ownerId:text('owner_id').notNull(),locationId:text('location_id').notNull().references(()=>cleaningLocations.id),personName:text('person_name').notNull(),role:text('role').notNull(),codeHash:text('code_hash').notNull(),codeSalt:text('code_salt').notNull(),createdAt:integer('created_at').notNull(),codeExpiresAt:integer('code_expires_at').notNull(),expiresAt:integer('expires_at').notNull(),revokedAt:integer('revoked_at'),redeemedAt:integer('redeemed_at'),redeemedSessionId:text('redeemed_session_id')},t=>[index('idx_cleaning_grants_location').on(t.locationId,t.createdAt)]);
export const cleaningSessions=sqliteTable('cleaning_sessions',{id:text('id').primaryKey(),grantId:text('grant_id').notNull().references(()=>cleaningGrants.id),tokenHash:text('token_hash').notNull().unique(),createdAt:integer('created_at').notNull(),expiresAt:integer('expires_at').notNull(),revokedAt:integer('revoked_at')},t=>[index('idx_cleaning_sessions_grant').on(t.grantId)]);
export const cleaningRecords=sqliteTable('cleaning_records',{id:text('id').primaryKey(),peopleMetadata:text('people_metadata'),ownerId:text('owner_id').notNull(),ruleSnapshot:text('rule_snapshot'),locationSnapshot:text('location_snapshot'),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'),locationId:text('location_id').notNull().references(()=>cleaningLocations.id),serviceDate:text('service_date').notNull(),serviceTime:text('service_time').notNull(),responsible:text('responsible').notNull(),frequency:text('frequency').notNull(),checklist:text('checklist').notNull(),notes:text('notes').notNull().default(''),linens:text('linens').notNull().default('{}'),completionStatus:text('completion_status').notNull(),evidenceStatus:text('evidence_status').notNull(),photoCount:integer('photo_count').notNull().default(0),recordedVia:text('recorded_via').notNull(),recordedByUserId:text('recorded_by_user_id'),grantId:text('grant_id').references(()=>cleaningGrants.id),isTest:integer('is_test').notNull().default(0),requestId:text('request_id').notNull().unique(),createdAt:text('created_at').notNull()},t=>[index('idx_cleaning_records_location_date').on(t.locationId,t.serviceDate)]);
export const cleaningPhotos=sqliteTable('cleaning_photos',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),recordId:text('record_id').notNull().references(()=>cleaningRecords.id),objectKey:text('object_key').notNull(),contentType:text('content_type').notNull(),size:integer('size').notNull(),phase:text('phase').notNull(),position:integer('position').notNull(),uploadedAt:text('uploaded_at').notNull()},t=>[index('idx_cleaning_photos_record').on(t.recordId)]);
export const cleaningPageOpens=sqliteTable('cleaning_page_opens',{id:text('id').primaryKey(),locationId:text('location_id').notNull().references(()=>cleaningLocations.id),openedAt:text('opened_at').notNull()},t=>[index('idx_cleaning_opens_location').on(t.locationId,t.openedAt)]);
export const appMembers=sqliteTable('app_members',{userId:text('user_id').primaryKey(),email:text('email').notNull(),displayName:text('display_name').notNull(),role:text('role').notNull(),status:text('status').notNull(),revision:integer('revision').notNull().default(0),requestedAt:text('requested_at').notNull(),approvedAt:text('approved_at'),approvedBy:text('approved_by'),revokedAt:text('revoked_at'),passwordChangeRequired:integer('password_change_required').notNull().default(0),uniformesEnabled:integer('uniformes_enabled').notNull().default(0),worksiteRevision:integer('worksite_revision'),worksiteMemberRevision:integer('worksite_member_revision')},t=>[index('idx_app_members_email_status').on(t.email,t.status)]);

export const propertyGeolocations=sqliteTable('property_geolocations',{propertyId:text('property_id').primaryKey().references(()=>properties.id),ownerId:text('owner_id').notNull(),latitude:real('latitude'),longitude:real('longitude'),accuracyM:real('accuracy_m'),updatedAt:text('updated_at').notNull()});
export const recordGeolocations=sqliteTable('record_geolocations',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),recordType:text('record_type').notNull(),recordId:text('record_id').notNull(),status:text('status').notNull(),latitude:real('latitude'),longitude:real('longitude'),accuracyM:real('accuracy_m'),capturedAt:text('captured_at'),createdAt:text('created_at').notNull()},t=>[index('idx_record_geolocations_owner_record').on(t.ownerId,t.recordType,t.recordId)]);

export const clients=sqliteTable('clients',{id:text('id').primaryKey(),entityType:text('entity_type',{enum:['external_client','internal_unit']}).notNull().default('external_client'),archivedAt:text('archived_at'),archiveEventId:text('archive_event_id'),ownerId:text('owner_id').notNull(),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'),name:text('name').notNull(),requestId:text('request_id').notNull().unique(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_clients_owner').on(t.ownerId)]);
export const costCenters=sqliteTable('cost_centers',{id:text('id').primaryKey(),archivedAt:text('archived_at'),archiveEventId:text('archive_event_id'),ownerId:text('owner_id').notNull(),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'),clientId:text('client_id').notNull().references(()=>clients.id),name:text('name').notNull(),requestId:text('request_id').notNull().unique(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_cost_centers_owner_client').on(t.ownerId,t.clientId)]);
export const utilityBills = sqliteTable('utility_bills', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  utility: text('utility', {enum: ['water', 'electricity']}).notNull(),
  provider: text('provider').notNull(),
  providerKey: text('provider_key').notNull(),
  installation: text('installation').notNull(),
  installationKey: text('installation_key').notNull(),
  competence: text('competence').notNull(),
  dueOn: text('due_on').notNull(),
  amountCents: integer('amount_cents').notNull(),
  propertyId: text('property_id').notNull().references(() => properties.id),
  costCenterId: text('cost_center_id').notNull().references(() => costCenters.id),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
}, t => [
  uniqueIndex('idx_utility_bills_identity').on(t.ownerId, t.utility, t.providerKey, t.installationKey, t.competence),
  index('idx_utility_bills_recent').on(t.ownerId, t.competence, t.dueOn, t.id),
  check('utility_bills_valid_type', sql`${t.utility} IN ('water','electricity')`),
  check('utility_bills_nonnegative_amount', sql`${t.amountCents} >= 0`),
]);
export const housingHandovers=sqliteTable('housing_handovers',{id:text('id').primaryKey(),propertyDetailsSnapshot:text('property_details_snapshot'),peopleMetadata:text('people_metadata'),ownerId:text('owner_id').notNull(),revision:integer('revision').notNull().default(0),lastCorrectionId:text('last_correction_id'),propertyId:text('property_id').notNull().references(()=>properties.id),clientId:text('client_id').notNull().references(()=>clients.id),costCenterId:text('cost_center_id').notNull().references(()=>costCenters.id),propertyName:text('property_name').notNull(),address:text('address').notNull(),clientName:text('client_name').notNull(),costCenterName:text('cost_center_name').notNull(),slots:integer('slots').notNull(),level:text('level').notNull(),deliveredOn:text('delivered_on').notNull(),returnedOn:text('returned_on'),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),returnedBy:text('returned_by'),returnedAt:text('returned_at'),requestId:text('request_id').notNull().unique()},t=>[index('idx_housing_owner_delivery').on(t.ownerId,t.deliveredOn),index('idx_housing_property').on(t.propertyId),uniqueIndex('idx_housing_open_property').on(t.propertyId).where(sql`${t.returnedOn} IS NULL`)]);

export const workOrders=sqliteTable('work_orders',{id:text('id').primaryKey(),peopleMetadata:text('people_metadata'),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),clientId:text('client_id').references(()=>clients.id),costCenterId:text('cost_center_id').references(()=>costCenters.id),propertyName:text('property_name').notNull(),address:text('address').notNull(),clientName:text('client_name'),costCenterName:text('cost_center_name'),description:text('description').notNull(),origin:text('origin').notNull().default(''),responsible:text('responsible').notNull(),priority:text('priority').notNull(),status:text('status').notNull(),openedOn:text('opened_on').notNull(),closedOn:text('closed_on'),pendingNote:text('pending_note').notNull().default(''),version:integer('version').notNull().default(1),lastEventId:text('last_event_id').notNull(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),updatedBy:text('updated_by').notNull(),updatedAt:text('updated_at').notNull()},t=>[index('idx_work_orders_owner_status').on(t.ownerId,t.status),index('idx_work_orders_property').on(t.propertyId)]);
export const workOrderEvents=sqliteTable('work_order_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),workOrderId:text('work_order_id').notNull().references(()=>workOrders.id),action:text('action').notNull(),snapshot:text('snapshot').notNull(),note:text('note').notNull().default(''),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),photoCount:integer('photo_count').notNull().default(0),requestFingerprint:text('request_fingerprint').notNull(),requestId:text('request_id').notNull().unique(),createdAt:text('created_at').notNull()},t=>[index('idx_work_order_events_order').on(t.workOrderId,t.createdAt)]);
export const workOrderPhotos=sqliteTable('work_order_photos',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),workOrderId:text('work_order_id').notNull().references(()=>workOrders.id),eventId:text('event_id').notNull().references(()=>workOrderEvents.id),objectKey:text('object_key').notNull(),contentType:text('content_type').notNull(),size:integer('size').notNull(),position:integer('position').notNull(),uploadedAt:text('uploaded_at').notNull()},t=>[index('idx_work_order_photos_order').on(t.workOrderId)]);

export const equipmentChanges=sqliteTable('equipment_changes',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),equipmentId:text('equipment_id').notNull().references(()=>equipment.id),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),revision:integer('revision').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_equipment_changes_equipment').on(t.equipmentId,t.createdAt)]);

export const correctionEvents=sqliteTable('correction_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),entityType:text('entity_type').notNull(),entityId:text('entity_id').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),revision:integer('revision').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_correction_entity').on(t.ownerId,t.entityType,t.entityId,t.revision)]);

export const operationPlans=sqliteTable('operation_plans',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),itemType:text('item_type').notNull(),itemId:text('item_id').notNull(),routineId:text('routine_id').notNull().default(''),cycleId:text('cycle_id').notNull().default(''),dueDate:text('due_date'),responsible:text('responsible').notNull().default(''),version:integer('version').notNull().default(1),lastEventId:text('last_event_id').notNull(),updatedAt:text('updated_at').notNull()},t=>[uniqueIndex('idx_operation_plan_scope').on(t.ownerId,t.itemType,t.itemId,t.routineId)]);
export const serviceReviews=sqliteTable('service_reviews',{id:text('id').primaryKey(),actorSnapshot:text('actor_snapshot'),ownerId:text('owner_id').notNull(),itemType:text('item_type').notNull(),itemId:text('item_id').notNull(),sourceRevision:integer('source_revision').notNull(),decision:text('decision').notNull(),note:text('note').notNull().default(''),actorName:text('actor_name').notNull(),actorUserId:text('actor_user_id').notNull(),version:integer('version').notNull().default(1),lastEventId:text('last_event_id').notNull(),updatedAt:text('updated_at').notNull()},t=>[uniqueIndex('idx_service_review_scope').on(t.ownerId,t.itemType,t.itemId)]);
export const operationEvents=sqliteTable('operation_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),kind:text('kind').notNull(),entityId:text('entity_id').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_operation_event_entity').on(t.ownerId,t.kind,t.entityId,t.createdAt)]);

export const regionalEpoch=sqliteTable('regional_epoch',{id:integer('id').primaryKey(),version:integer('version').notNull().default(0)});
export const regionalSnapshots=sqliteTable('regional_snapshots',{id:text('id').primaryKey(),entityType:text('entity_type').notNull(),entityId:text('entity_id').notNull(),propertyId:text('property_id'),stateCode:text('state_code'),worksiteId:text('worksite_id'),previousStateCode:text('previous_state_code'),previousWorksiteId:text('previous_worksite_id'),createdAt:text('created_at').notNull()},t=>[index('idx_regional_snapshot_entity').on(t.entityType,t.entityId)]);
export const regionalAssignments=sqliteTable('regional_assignments',{id:text('id').primaryKey(),propertyId:text('property_id').notNull(),previousStateCode:text('previous_state_code'),stateCode:text('state_code').notNull(),reason:text('reason').notNull(),createdAt:text('created_at').notNull()});

export const archiveEvents=sqliteTable('archive_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),entityType:text('entity_type').notNull(),entityId:text('entity_id').notNull(),action:text('action').notNull(),reason:text('reason').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_archive_events_entity').on(t.ownerId,t.entityType,t.entityId)]);

export const propertyNumberCounter=sqliteTable('property_number_counter',{id:integer('id').primaryKey(),lastNumber:integer('last_number').notNull().default(0)});

export const personProfiles=sqliteTable('person_profiles',{id:text('id').primaryKey(),controlNumber:integer('control_number'),clientId:text('client_id').references(()=>clients.id),costCenterId:text('cost_center_id').references(()=>costCenters.id),ownerId:text('owner_id').notNull(),directory:text('directory').notNull(),namePending:integer('name_pending').notNull().default(0),displayName:text('display_name').notNull(),jobTitle:text('job_title').notNull(),sector:text('sector'),privateRg:text('private_rg'),privateCpf:text('private_cpf'),privateContact:text('private_contact'), guestWhatsapp:text('guest_whatsapp'),guestWhatsappVerified:integer('guest_whatsapp_verified').notNull().default(0),stateCode:text('state_code'),city:text('city'),supervisorProfileId:text('supervisor_profile_id'),supervisorAccountUserId:text('supervisor_account_user_id'),appMemberUserId:text('app_member_user_id'),currentPhotoAssetId:text('current_photo_asset_id'),status:text('status').notNull().default('active'),revision:integer('revision').notNull().default(0),lastEventId:text('last_event_id'),createdByUserId:text('created_by_user_id').notNull(),createdAt:text('created_at').notNull(),updatedByUserId:text('updated_by_user_id').notNull(),updatedAt:text('updated_at').notNull()},t=>[check('ck_people_single_supervisor',sql`${t.supervisorAccountUserId} IS NULL OR ${t.supervisorProfileId} IS NULL`),index('idx_people_supervisor_account').on(t.ownerId,t.supervisorAccountUserId).where(sql`${t.supervisorAccountUserId} IS NOT NULL`),index('idx_people_assignment_center').on(t.ownerId,t.costCenterId),index('idx_people_owner_state').on(t.ownerId,t.stateCode),uniqueIndex('idx_people_control_number').on(t.ownerId,t.controlNumber),uniqueIndex('idx_people_member').on(t.ownerId,t.appMemberUserId).where(sql`${t.appMemberUserId} IS NOT NULL`)]);
export const personPhotoAssets=sqliteTable('person_photo_assets',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),profileId:text('profile_id').notNull().references(()=>personProfiles.id),objectKey:text('object_key').notNull(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),createdAt:text('created_at').notNull(),uploadedByUserId:text('uploaded_by_user_id').notNull()},t=>[index('idx_person_photo_assets_profile').on(t.profileId)]);
export const personProfileEvents=sqliteTable('person_profile_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),profileId:text('profile_id').notNull().references(()=>personProfiles.id),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_person_profile_events_profile').on(t.profileId)]);
export const serviceAttributions=sqliteTable('service_attributions',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),entityType:text('entity_type').notNull(),entityId:text('entity_id').notNull(),actKind:text('act_kind').notNull(),sourceRevision:integer('source_revision').notNull(),executorProfileId:text('executor_profile_id').references(()=>personProfiles.id),executorName:text('executor_name').notNull(),executorTitle:text('executor_title').notNull().default(''),executorPhotoAssetId:text('executor_photo_asset_id').references(()=>personPhotoAssets.id),executorUserId:text('executor_user_id'),principalKind:text('principal_kind').notNull(),actorUserId:text('actor_user_id'),grantId:text('grant_id'),actorName:text('actor_name').notNull(),actorTitle:text('actor_title').notNull().default(''),actorProfileId:text('actor_profile_id'),actorPhotoAssetId:text('actor_photo_asset_id'),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_attribution_record_revision').on(t.ownerId,t.entityType,t.entityId,t.actKind,t.sourceRevision)]);
export const executionAcceptances=sqliteTable('execution_acceptances',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),attributionId:text('attribution_id').notNull().references(()=>serviceAttributions.id),entityType:text('entity_type').notNull(),entityId:text('entity_id').notNull(),actKind:text('act_kind').notNull(),sourceRevision:integer('source_revision').notNull(),sourceDigest:text('source_digest').notNull(),actorKind:text('actor_kind').notNull(),actorUserId:text('actor_user_id'),grantId:text('grant_id'),sessionId:text('session_id'),actorName:text('actor_name').notNull(),acceptedAt:text('accepted_at').notNull(),statementVersion:text('statement_version').notNull(),statementText:text('statement_text').notNull(),signatureObjectKey:text('signature_object_key').notNull(),signatureContentType:text('signature_content_type').notNull(),signatureSize:integer('signature_size').notNull(),signatureSha256:text('signature_sha256').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull()},t=>[uniqueIndex('idx_acceptance_attribution').on(t.attributionId)]);

export const propertyFrontPhotoAssets=sqliteTable('property_front_photo_assets',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),createdAt:text('created_at').notNull(),uploadedByUserId:text('uploaded_by_user_id').notNull(),uploadedByName:text('uploaded_by_name').notNull(),reason:text('reason').notNull(),propertyRevision:integer('property_revision').notNull(),previousAssetId:text('previous_asset_id'),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull()},t=>[index('idx_property_front_photos_history').on(t.ownerId,t.propertyId,t.createdAt,t.id)]);

// Append to db/schema.ts; uses its existing sqliteTable/text/integer/index/uniqueIndex imports.
export const mobilizations=sqliteTable('mobilizations',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),clientId:text('client_id').notNull().references(()=>clients.id),costCenterId:text('cost_center_id').notNull().references(()=>costCenters.id),
 propertyName:text('property_name').notNull(),address:text('address').notNull(),clientName:text('client_name').notNull(),costCenterName:text('cost_center_name').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),
 housingType:text('housing_type').notNull(),buildingType:text('building_type').notNull(),environments:text('environments').notNull().default('[]'),responsible:text('responsible').notNull(),dueOn:text('due_on'),plannedSlots:integer('planned_slots'),stage:text('stage').notNull(),equipment:text('equipment').notNull(),checklist:text('checklist').notNull(),notes:text('notes').notNull().default(''),pendingCount:integer('pending_count').notNull().default(0),equipmentShortfallCount:integer('equipment_shortfall_count').notNull().default(0),equipmentUnknownCount:integer('equipment_unknown_count').notNull().default(0),
 handoverId:text('handover_id').references(()=>housingHandovers.id),handoverSnapshot:text('handover_snapshot'),version:integer('version').notNull().default(1),lastEventId:text('last_event_id').notNull(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),updatedBy:text('updated_by').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[index('idx_mobilizations_owner_stage').on(t.ownerId,t.stage,t.updatedAt),index('idx_mobilizations_property').on(t.propertyId),uniqueIndex('idx_mobilizations_handover').on(t.handoverId)]);
export const mobilizationEvents=sqliteTable('mobilization_events',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),mobilizationId:text('mobilization_id').notNull().references(()=>mobilizations.id),action:text('action').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),note:text('note').notNull().default(''),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),photoCount:integer('photo_count').notNull().default(0),requestFingerprint:text('request_fingerprint').notNull(),requestId:text('request_id').notNull().unique(),createdAt:text('created_at').notNull(),
},t=>[index('idx_mobilization_events_history').on(t.ownerId,t.mobilizationId,t.createdAt)]);
export const mobilizationPhotos=sqliteTable('mobilization_photos',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),mobilizationId:text('mobilization_id').notNull().references(()=>mobilizations.id),eventId:text('event_id').notNull().references(()=>mobilizationEvents.id),equipmentItemId:text('equipment_item_id'),equipmentItemSnapshot:text('equipment_item_snapshot'),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),position:integer('position').notNull(),uploadedAt:text('uploaded_at').notNull(),
},t=>[index('idx_mobilization_photos_history').on(t.ownerId,t.mobilizationId,t.uploadedAt),index('idx_mobilization_photos_item').on(t.ownerId,t.mobilizationId,t.equipmentItemId,t.uploadedAt)]);

// Append to db/schema.ts; add check to the existing drizzle-orm/sqlite-core import.
export const propertyImportBatches=sqliteTable('property_import_batches',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),previewRequestId:text('preview_request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull(),documentHash:text('document_hash').notNull(),sourceFormat:text('source_format').notNull(),status:text('status').notNull().default('preview'),reviewHash:text('review_hash').notNull(),catalogSnapshot:text('catalog_snapshot').notNull(),catalogCounter:integer('catalog_counter').notNull(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),commitToken:text('commit_token'),confirmRequestId:text('confirm_request_id'),confirmFingerprint:text('confirm_fingerprint'),confirmedBy:text('confirmed_by'),completedAt:text('completed_at'),selectedRowIdsJson:text('selected_row_ids_json').notNull().default('[]'),selectedCount:integer('selected_count').notNull().default(0),createdCount:integer('created_count').notNull().default(0),
},t=>[uniqueIndex('idx_property_import_preview_request').on(t.ownerId,t.previewRequestId),uniqueIndex('idx_property_import_confirm_request').on(t.ownerId,t.confirmRequestId),index('idx_property_import_owner_created').on(t.ownerId,t.createdAt),check('property_import_batch_status',sql`${t.status} IN ('preview','committing','completed')`),check('property_import_batch_counts',sql`${t.selectedCount} BETWEEN 0 AND 100 AND ${t.createdCount} BETWEEN 0 AND ${t.selectedCount}`),check('property_import_batch_complete',sql`${t.status} != 'completed' OR (${t.createdCount} = ${t.selectedCount} AND ${t.selectedCount} > 0 AND ${t.completedAt} IS NOT NULL AND ${t.confirmedBy} IS NOT NULL AND ${t.commitToken} IS NOT NULL)`)]);
export const propertyImportRows=sqliteTable('property_import_rows',{
 id:text('id').primaryKey(),batchId:text('batch_id').notNull().references(()=>propertyImportBatches.id),position:integer('position').notNull(),sourceKey:text('source_key').notNull(),originalJson:text('original_json').notNull(),normalizedJson:text('normalized_json').notNull(),addressKey:text('address_key').notNull(),stateCode:text('state_code'),status:text('status').notNull(),issuesJson:text('issues_json').notNull(),duplicateJson:text('duplicate_json'),resultStatus:text('result_status').notNull().default('pending'),propertyId:text('property_id').references(()=>properties.id),controlNumber:integer('control_number'),
},t=>[uniqueIndex('idx_property_import_row_position').on(t.batchId,t.position),uniqueIndex('idx_property_import_row_property').on(t.propertyId),check('property_import_row_status',sql`${t.status} IN ('valid','duplicate','invalid')`),check('property_import_result_status',sql`${t.resultStatus} IN ('pending','created','ignored')`),check('property_import_created_result',sql`(${t.resultStatus} = 'created' AND ${t.propertyId} IS NOT NULL AND ${t.controlNumber} IS NOT NULL AND ${t.controlNumber} > 0) OR (${t.resultStatus} != 'created' AND ${t.propertyId} IS NULL AND ${t.controlNumber} IS NULL)`)]);

// Append to db/schema.ts. Uses its existing sqliteTable/text/integer/index/uniqueIndex imports.
export const propertyInspections=sqliteTable('property_inspections',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),inspectionType:text('inspection_type').notNull(),inspectedOn:text('inspected_on').notNull(),inspector:text('inspector').notNull(),snapshot:text('snapshot').notNull(),version:integer('version').notNull().default(1),lastEventId:text('last_event_id').notNull(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),updatedBy:text('updated_by').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[index('idx_property_inspections_property').on(t.ownerId,t.propertyId,t.inspectedOn)]);
export const propertyInspectionEvents=sqliteTable('property_inspection_events',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),inspectionId:text('inspection_id').notNull().references(()=>propertyInspections.id),propertyId:text('property_id').notNull().references(()=>properties.id),version:integer('version').notNull(),action:text('action').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),note:text('note').notNull().default(''),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),photoCount:integer('photo_count').notNull().default(0),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull(),
},t=>[uniqueIndex('idx_property_inspection_event_version').on(t.inspectionId,t.version),index('idx_property_inspection_events_history').on(t.ownerId,t.propertyId,t.inspectionId,t.version)]);
export const propertyInspectionPhotos=sqliteTable('property_inspection_photos',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),inspectionId:text('inspection_id').notNull().references(()=>propertyInspections.id),propertyId:text('property_id').notNull().references(()=>properties.id),eventId:text('event_id').notNull().references(()=>propertyInspectionEvents.id),version:integer('version').notNull(),itemId:text('item_id').notNull(),itemName:text('item_name').notNull(),environmentName:text('environment_name').notNull(),caption:text('caption').notNull().default(''),position:integer('position').notNull(),uploadedAt:text('uploaded_at').notNull(),sourcePhotoId:text('source_photo_id').references(()=>mobilizationPhotos.id),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),
},t=>[index('idx_property_inspection_photos_version').on(t.ownerId,t.propertyId,t.inspectionId,t.version)]);
export const propertyInspectionSignatures=sqliteTable('property_inspection_signatures',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),inspectionId:text('inspection_id').notNull().references(()=>propertyInspections.id),propertyId:text('property_id').notNull().references(()=>properties.id),eventId:text('event_id').notNull().references(()=>propertyInspectionEvents.id),version:integer('version').notNull(),actorUserId:text('actor_user_id').notNull(),actorSnapshot:text('actor_snapshot').notNull(),signedAt:text('signed_at').notNull(),statementVersion:text('statement_version').notNull(),statementText:text('statement_text').notNull(),snapshotSha256:text('snapshot_sha256').notNull(),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),
},t=>[uniqueIndex('idx_property_inspection_signer_version').on(t.inspectionId,t.version,t.actorUserId),index('idx_property_inspection_signatures_version').on(t.ownerId,t.propertyId,t.inspectionId,t.version)]);

export const propertyCreationRequests = sqliteTable('property_creation_requests', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  requestId: text('request_id').notNull(),
  actorUserId: text('actor_user_id').notNull(),
  requestFingerprint: text('request_fingerprint').notNull(),
  propertyId: text('property_id').notNull().references(() => properties.id),
  propertyRevision: integer('property_revision').notNull(),
  stateCode: text('state_code'),
  worksiteId: text('worksite_id'),
  frontPhotoAssetId: text('front_photo_asset_id').references(() => propertyFrontPhotoAssets.id),
  createdAt: text('created_at').notNull(),
}, t => [uniqueIndex('idx_property_creation_requests_owner_request').on(t.ownerId, t.requestId),
  uniqueIndex('idx_property_creation_requests_property').on(t.propertyId)]);

export const propertyFurniture=sqliteTable('property_furniture',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().unique().references(()=>properties.id),propertyName:text('property_name').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),environments:text('environments').notNull(),equipment:text('equipment').notNull(),version:integer('version').notNull().default(1),lastEventId:text('last_event_id').notNull(),createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),updatedBy:text('updated_by').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[index('idx_property_furniture_owner').on(t.ownerId,t.propertyId)]);
export const propertyFurnitureEvents=sqliteTable('property_furniture_events',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),furnitureId:text('furniture_id').notNull().references(()=>propertyFurniture.id),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),action:text('action').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),note:text('note').notNull().default(''),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),photoCount:integer('photo_count').notNull().default(0),requestFingerprint:text('request_fingerprint').notNull(),requestId:text('request_id').notNull().unique(),createdAt:text('created_at').notNull(),
},t=>[index('idx_property_furniture_events_history').on(t.ownerId,t.furnitureId,t.createdAt)]);
export const propertyFurniturePhotos=sqliteTable('property_furniture_photos',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),furnitureId:text('furniture_id').notNull().references(()=>propertyFurniture.id),eventId:text('event_id').notNull().references(()=>propertyFurnitureEvents.id),equipmentItemId:text('equipment_item_id').notNull(),equipmentItemSnapshot:text('equipment_item_snapshot').notNull(),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),position:integer('position').notNull(),uploadedAt:text('uploaded_at').notNull(),
},t=>[index('idx_property_furniture_photos_item').on(t.ownerId,t.furnitureId,t.equipmentItemId,t.uploadedAt)]);

export const vehicles = sqliteTable('vehicles', {
  id: text('id').primaryKey(), ownerId: text('owner_id').notNull(), plate: text('plate').notNull(),
  brand: text('brand'), model: text('model'), year: integer('year'), stateCode: text('state_code'),
  revision: integer('revision').notNull().default(1), archivedAt: text('archived_at'),
  lastEventId: text('last_event_id').notNull(), createdBy: text('created_by').notNull(), createdAt: text('created_at').notNull(),
  updatedBy: text('updated_by').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [uniqueIndex('idx_vehicles_owner_plate').on(table.ownerId, table.plate),
  index('idx_vehicles_owner_state').on(table.ownerId, table.stateCode),
  check('vehicle_plate_valid', sql`length(${table.plate})=7 AND ${table.plate} GLOB '[A-Z][A-Z][A-Z][0-9][A-Z0-9][0-9][0-9]'`),
  check('vehicle_revision_valid', sql`${table.revision} >= 1`),
  check('vehicle_year_valid', sql`${table.year} IS NULL OR (typeof(${table.year})='integer' AND ${table.year} BETWEEN 1886 AND 9999)`),
  check('vehicle_state_valid', sql`${table.stateCode} IS NULL OR ${table.stateCode} IN ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')`),
]);
export const vehicleEvents = sqliteTable('vehicle_events', {
  id: text('id').primaryKey(), ownerId: text('owner_id').notNull(), vehicleId: text('vehicle_id').notNull().references(() => vehicles.id),
  revision: integer('revision').notNull(), action: text('action').notNull(), stateCode: text('state_code'), previousStateCode: text('previous_state_code'),
  beforeSnapshot: text('before_snapshot').notNull(), afterSnapshot: text('after_snapshot').notNull(), reason: text('reason').notNull(),
  actorUserId: text('actor_user_id').notNull(), actorName: text('actor_name').notNull(), requestId: text('request_id').notNull(),
  requestFingerprint: text('request_fingerprint').notNull(), createdAt: text('created_at').notNull(),
}, table => [uniqueIndex('idx_vehicle_events_request').on(table.ownerId, table.requestId),
  uniqueIndex('idx_vehicle_events_revision').on(table.vehicleId, table.revision),
  index('idx_vehicle_events_history').on(table.ownerId, table.vehicleId, table.revision),
  check('vehicle_event_action', sql`${table.action} IN ('create','update','archive','restore')`),
  check('vehicle_event_snapshots', sql`json_valid(${table.beforeSnapshot}) AND json_valid(${table.afterSnapshot})`),
]);

export const occupancyPropertyScopes=sqliteTable('occupancy_property_scopes',{
 propertyId:text('property_id').primaryKey().references(()=>properties.id),version:integer('version').notNull().default(0),
});
export const occupancyRooms=sqliteTable('occupancy_rooms',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),
 name:text('name').notNull(),nameKey:text('name_key').notNull(),capacity:integer('capacity'),capacityConfirmed:integer('capacity_confirmed').notNull().default(0),revision:integer('revision').notNull().default(1),lastEventId:text('last_event_id').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[uniqueIndex('idx_occupancy_room_name').on(t.ownerId,t.propertyId,t.scopeVersion,t.nameKey),index('idx_occupancy_rooms_property').on(t.ownerId,t.propertyId,t.scopeVersion),check('occupancy_room_capacity',sql`(${t.capacity} IS NULL AND ${t.capacityConfirmed}=0) OR (typeof(${t.capacity})='integer' AND ${t.capacity} BETWEEN 0 AND 200 AND ${t.capacityConfirmed}=1)`)]);
export const occupancyRoomPhotos=sqliteTable('occupancy_room_photos',{
 roomId:text('room_id').primaryKey().references(()=>occupancyRooms.id),propertyId:text('property_id').notNull().references(()=>properties.id),ownerId:text('owner_id').notNull(),
 stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),assetId:text('asset_id').notNull().unique(),objectKey:text('object_key').notNull(),
 contentType:text('content_type').notNull(),updatedAt:text('updated_at').notNull(),actorUserId:text('actor_user_id').notNull(),
},t=>[check('occupancy_room_photo_mime',sql`${t.contentType} IN ('image/jpeg','image/png','image/webp')`)]);
export const occupancyStays=sqliteTable('occupancy_stays',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),roomId:text('room_id').notNull().references(()=>occupancyRooms.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),roomName:text('room_name').notNull(),slotNumber:integer('slot_number').notNull(),personProfileId:text('person_profile_id').notNull().references(()=>personProfiles.id),personName:text('person_name').notNull(),personTitle:text('person_title').notNull().default(''),shift:text('shift').notNull().default(''),entryOn:text('entry_on'),exitOn:text('exit_on'),plannedExitOn:text('planned_exit_on'),clientId:text('client_id'),clientName:text('client_name'),costCenterId:text('cost_center_id'),costCenterName:text('cost_center_name'),assignmentCapturedAt:text('assignment_captured_at'),revision:integer('revision').notNull().default(1),lastEventId:text('last_event_id').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[uniqueIndex('idx_occupancy_active_slot').on(t.ownerId,t.roomId,t.slotNumber).where(sql`${t.exitOn} IS NULL`),uniqueIndex('idx_occupancy_active_person').on(t.ownerId,t.personProfileId).where(sql`${t.exitOn} IS NULL`),index('idx_occupancy_stays_property').on(t.ownerId,t.propertyId,t.entryOn),index('idx_occupancy_stays_person_interval').on(t.ownerId,t.personProfileId,t.entryOn,t.exitOn),index('idx_occupancy_stays_slot_interval').on(t.ownerId,t.roomId,t.slotNumber,t.entryOn,t.exitOn)]);
export const occupancyEvents=sqliteTable('occupancy_events',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),roomId:text('room_id').notNull().references(()=>occupancyRooms.id),stayId:text('stay_id').references(()=>occupancyStays.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),action:text('action').notNull(),revision:integer('revision').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull(),
},t=>[index('idx_occupancy_events_property').on(t.ownerId,t.propertyId,t.createdAt)]);

export const occupancyImports=sqliteTable('occupancy_imports',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),actorUserId:text('actor_user_id').notNull(),revision:integer('revision').notNull().default(0),plan:text('plan').notNull(),state:text('state').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()});

export const personNumberCounters=sqliteTable('person_number_counters',{ownerId:text('owner_id').primaryKey(),lastNumber:integer('last_number').notNull().default(0)},t=>[check('person_counter_nonnegative',sql`typeof(${t.lastNumber})='integer' AND ${t.lastNumber}>=0`)]);

export const muralDocuments=sqliteTable('mural_documents',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull().default(0),title:text('title').notNull(),category:text('category').notNull().default(''),currentVersionId:text('current_version_id').notNull(),fileVersion:integer('file_version').notNull().default(1),revision:integer('revision').notNull().default(1),archivedAt:text('archived_at'),lastEventId:text('last_event_id').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[index('idx_mural_documents_scope').on(t.ownerId,t.propertyId,t.archivedAt),check('mural_revision_positive',sql`${t.revision}>0 AND ${t.fileVersion}>0`)]);
export const muralDocumentVersions=sqliteTable('mural_document_versions',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),documentId:text('document_id').notNull().references(()=>muralDocuments.id),propertyId:text('property_id').references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull().default(0),version:integer('version').notNull(),title:text('title').notNull(),category:text('category').notNull().default(''),originalName:text('original_name').notNull(),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull().default('application/pdf'),size:integer('size').notNull(),sha256:text('sha256').notNull(),pageCount:integer('page_count').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),createdAt:text('created_at').notNull(),
},t=>[uniqueIndex('idx_mural_file_version').on(t.documentId,t.version),index('idx_mural_versions_history').on(t.ownerId,t.documentId,t.version),check('mural_pdf_size',sql`${t.size}>0 AND ${t.size}<=12582912 AND ${t.pageCount} BETWEEN 1 AND 80`)]);
export const muralDocumentEvents=sqliteTable('mural_document_events',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),documentId:text('document_id').notNull().references(()=>muralDocuments.id),propertyId:text('property_id').references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull().default(0),revision:integer('revision').notNull(),action:text('action').notNull(),beforeSnapshot:text('before_snapshot').notNull(),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull().default(''),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull(),
},t=>[uniqueIndex('idx_mural_event_revision').on(t.documentId,t.revision),index('idx_mural_events_history').on(t.ownerId,t.documentId,t.revision),check('mural_event_action',sql`${t.action} IN ('create','replace','update','archive','restore')`)]);

export const equipmentPublicEvents=sqliteTable('equipment_public_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),equipmentId:text('equipment_id').notNull().references(()=>equipment.id),enabled:integer('enabled').notNull(),revision:integer('revision').notNull(),actorUserId:text('actor_user_id').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_equipment_public_revision').on(t.equipmentId,t.revision)]);

export const serviceProviders=sqliteTable('service_providers',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),name:text('name').notNull(),taxRegistration:text('tax_registration').notNull().default(''),phone:text('phone').notNull().default(''),email:text('email').notNull().default(''),address:text('address').notNull().default(''),services:text('services').notNull().default(''),technicalResponsible:text('technical_responsible').notNull().default(''),scopeStates:text('scope_states').notNull().default('[]'),revision:integer('revision').notNull().default(1),archivedAt:text('archived_at'),lastEventId:text('last_event_id').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()},t=>[index('idx_service_provider_owner').on(t.ownerId,t.archivedAt)]);
export const serviceProviderEvents=sqliteTable('service_provider_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),providerId:text('provider_id').notNull().references(()=>serviceProviders.id),revision:integer('revision').notNull(),action:text('action').notNull(),beforeSnapshot:text('before_snapshot'),afterSnapshot:text('after_snapshot').notNull(),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_provider_event_revision').on(t.providerId,t.revision)]);
export const propertyServices=sqliteTable('property_services',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),serviceKind:text('service_kind').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),propertyName:text('property_name').notNull(),address:text('address').notNull(),performedOn:text('performed_on').notNull(),dueOn:text('due_on'),dueConfirmed:integer('due_confirmed').notNull().default(0),providerId:text('provider_id').references(()=>serviceProviders.id),providerSnapshot:text('provider_snapshot'),responsible:text('responsible').notNull(),certificateNumber:text('certificate_number').notNull().default(''),area:text('area').notNull().default(''),notes:text('notes').notNull().default(''),revision:integer('revision').notNull().default(1),archivedAt:text('archived_at'),lastEventId:text('last_event_id').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()},t=>[index('idx_property_services_history').on(t.ownerId,t.propertyId,t.serviceKind,t.performedOn)]);
export const propertyServiceEvents=sqliteTable('property_service_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),recordId:text('record_id').notNull().references(()=>propertyServices.id),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),revision:integer('revision').notNull(),action:text('action').notNull(),beforeSnapshot:text('before_snapshot'),afterSnapshot:text('after_snapshot').notNull(),reason:text('reason').notNull().default(''),actorUserId:text('actor_user_id').notNull(),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_property_service_event_revision').on(t.recordId,t.revision)]);
export const propertyServiceFiles=sqliteTable('property_service_files',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),recordId:text('record_id').notNull().references(()=>propertyServices.id),eventId:text('event_id').notNull().references(()=>propertyServiceEvents.id),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),revision:integer('revision').notNull(),originalName:text('original_name').notNull(),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),pageCount:integer('page_count'),createdAt:text('created_at').notNull()},t=>[index('idx_property_service_files').on(t.ownerId,t.recordId,t.revision)]);
export const propertyServiceSchedule=sqliteTable('property_service_schedule',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),serviceKind:text('service_kind').notNull(),recordId:text('record_id').notNull().references(()=>propertyServices.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),propertyName:text('property_name').notNull(),address:text('address').notNull(),performedOn:text('performed_on').notNull(),dueOn:text('due_on'),alertOn:text('alert_on'),dueConfirmed:integer('due_confirmed').notNull(),eligible:integer('eligible').notNull().default(0),cycleId:text('cycle_id'),revision:integer('revision').notNull().default(1),updatedAt:text('updated_at').notNull()},t=>[uniqueIndex('idx_property_service_current').on(t.ownerId,t.propertyId,t.serviceKind),index('idx_property_service_alert').on(t.ownerId,t.eligible,t.alertOn)]);

export const guestChannels=sqliteTable('guest_channels',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),tokenHash:text('token_hash').notNull().unique(),tokenValue:text('token_value').notNull(),enabled:integer('enabled').notNull().default(0),revision:integer('revision').notNull().default(1),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),lastEventId:text('last_event_id').notNull(),createdAt:text('created_at').notNull(),updatedAt:text('updated_at').notNull()},t=>[uniqueIndex('idx_guest_channel_property').on(t.ownerId,t.propertyId)]);
export const guestChannelEvents=sqliteTable('guest_channel_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),channelId:text('channel_id').notNull().references(()=>guestChannels.id),propertyId:text('property_id').notNull(),revision:integer('revision').notNull(),action:text('action').notNull(),actorUserId:text('actor_user_id').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_guest_channel_event_revision').on(t.channelId,t.revision)]);
export const guestChannelSessions=sqliteTable('guest_channel_sessions',{id:text('id').primaryKey(),channelId:text('channel_id').notNull().references(()=>guestChannels.id),channelRevision:integer('channel_revision').notNull(),tokenHash:text('token_hash').notNull().unique(),challengeHash:text('challenge_hash').notNull(),expiresAt:integer('expires_at').notNull(),createdAt:integer('created_at').notNull()},t=>[index('idx_guest_session_expiry').on(t.expiresAt)]);
export const guestSubmissions=sqliteTable('guest_submissions',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),channelId:text('channel_id').notNull().references(()=>guestChannels.id),channelRevision:integer('channel_revision').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),propertyName:text('property_name').notNull(),address:text('address').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),protocol:text('protocol').notNull().unique(),kind:text('kind').notNull(),valuesJson:text('values_json').notNull(),receivedAt:text('received_at').notNull(),status:text('status').notNull().default('received'),revision:integer('revision').notNull().default(1),linkedOrderId:text('linked_order_id').references(()=>workOrders.id),lastEventId:text('last_event_id').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull()},t=>[uniqueIndex('idx_guest_submission_replay').on(t.channelId,t.requestId),index('idx_guest_submission_scope').on(t.ownerId,t.propertyId,t.kind,t.receivedAt),check('guest_submission_kind',sql`${t.kind} IN ('maintenance','material','rating')`),check('guest_submission_status',sql`${t.status} IN ('received','reviewing','linked_order','closed')`)]);
export const guestSubmissionEvents=sqliteTable('guest_submission_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),submissionId:text('submission_id').notNull().references(()=>guestSubmissions.id),propertyId:text('property_id').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),revision:integer('revision').notNull(),action:text('action').notNull(),beforeStatus:text('before_status'),afterStatus:text('after_status').notNull(),note:text('note').notNull().default(''),actorUserId:text('actor_user_id'),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_guest_submission_event_revision').on(t.submissionId,t.revision)]);
export const guestSubmissionPhotos=sqliteTable('guest_submission_photos',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),submissionId:text('submission_id').notNull().references(()=>guestSubmissions.id),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),position:integer('position').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_guest_photo_submission').on(t.submissionId)]);

export const guestDocumentAssets=sqliteTable('guest_document_assets',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),profileId:text('profile_id').notNull().references(()=>personProfiles.id),stateCode:text('state_code').notNull(),profileRevision:integer('profile_revision').notNull(),label:text('label').notNull(),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull(),uploadedByUserId:text('uploaded_by_user_id').notNull()},t=>[index('idx_guest_documents_profile').on(t.ownerId,t.profileId)]);

export const requestFormSessions=sqliteTable('request_form_sessions',{id:text('id').primaryKey(),kind:text('kind').notNull(),tokenHash:text('token_hash').notNull().unique(),challengeHash:text('challenge_hash').notNull(),expiresAt:integer('expires_at').notNull(),createdAt:integer('created_at').notNull()},t=>[index('idx_request_form_session_expiry').on(t.expiresAt)]);
export const requestIntakes=sqliteTable('request_intakes',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),kind:text('kind').notNull(),protocol:text('protocol').notNull().unique(),valuesJson:text('values_json').notNull(),receivedAt:text('received_at').notNull(),status:text('status').notNull().default('received'),revision:integer('revision').notNull().default(1),propertyId:text('property_id').references(()=>properties.id),clientId:text('client_id').references(()=>clients.id),costCenterId:text('cost_center_id').references(()=>costCenters.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version'),assignedAt:text('assigned_at'),responsibleUserId:text('responsible_user_id'),responsibleName:text('responsible_name').notNull().default(''),linkedOrderId:text('linked_order_id').references(()=>workOrders.id),lastEventId:text('last_event_id').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull()},t=>[uniqueIndex('idx_request_intake_replay').on(t.ownerId,t.kind,t.requestId),index('idx_request_intake_list').on(t.ownerId,t.kind,t.receivedAt),check('request_intake_kind',sql`${t.kind} IN ('maintenance','purchase')`),check('request_intake_status',sql`${t.status} IN ('received','reviewing','linked_order','approved','closed')`)]);
export const requestIntakeEvents=sqliteTable('request_intake_events',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),intakeId:text('intake_id').notNull().references(()=>requestIntakes.id),revision:integer('revision').notNull(),stateCode:text('state_code'),action:text('action').notNull(),beforeStatus:text('before_status'),afterStatus:text('after_status').notNull(),note:text('note').notNull().default(''),actorUserId:text('actor_user_id'),actorName:text('actor_name').notNull(),requestId:text('request_id').notNull().unique(),requestFingerprint:text('request_fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_request_intake_event_revision').on(t.intakeId,t.revision)]);
export const requestIntakeFiles=sqliteTable('request_intake_files',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),intakeId:text('intake_id').notNull().references(()=>requestIntakes.id),objectKey:text('object_key').notNull().unique(),contentType:text('content_type').notNull(),size:integer('size').notNull(),sha256:text('sha256').notNull(),position:integer('position').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_request_intake_file').on(t.intakeId)]);

// Owner-issued server integration credentials. Only digests are stored; no seeded access.
export const integrationKeys=sqliteTable('integration_keys',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),name:text('name').notNull(),tokenHash:text('token_hash').notNull().unique(),prefix:text('prefix').notNull(),permission:text('permission').notNull(),createdAt:text('created_at').notNull(),expiresAt:text('expires_at').notNull(),revokedAt:text('revoked_at'),lastUsedAt:text('last_used_at'),rateWindow:integer('rate_window').notNull().default(0),rateCount:integer('rate_count').notNull().default(0),
},t=>[index('idx_integration_keys_owner').on(t.ownerId),check('integration_permission',sql`${t.permission} IN ('read','write')`)]);

export const passwordSessions = sqliteTable('password_sessions', {
  sessionHash: text('session_hash').primaryKey().notNull(),
  providerOrigin: text('provider_origin').notNull(),
  providerUserId: text('provider_user_id').notNull(),
  userId: text('user_id').notNull(),
  email: text('email').notNull(),
  memberRevision: integer('member_revision'),
  expiresAt: integer('expires_at').notNull(),
}, table => [index('idx_password_session_expiry').on(table.expiresAt)]);

// Central do WhatsApp: grupos, mensagens capturadas pelo n8n/WAHA, solicitações detectadas,
// resumos diários e fila de envio. Texto e nomes de participantes são apagados após 90 dias (lib/whatsapp.ts).
export const whatsappChats = sqliteTable('whatsapp_chats', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  chatJid: text('chat_jid').notNull(),
  kind: text('kind').notNull().default('group'),
  name: text('name').notNull(),
  participantsCount: integer('participants_count'),
  monitored: integer('monitored').notNull().default(0),
  monitoredChangedAt: text('monitored_changed_at'),
  monitoredChangedBy: text('monitored_changed_by'),
  propertyId: text('property_id').references(() => properties.id),
  lastMessageAt: text('last_message_at'),
  revision: integer('revision').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  // Two roles an administrator gives to a group; the partial unique indexes below allow one group
  // per owner for each. requests_default = 1: the general group for request notices, used when
  // the request's property has no linked group. management_default = 1: the managers' group,
  // which the n8n assistant reads from the overview; the panel sends nothing to it on its own.
  requestsDefault: integer('requests_default').notNull().default(0),
  managementDefault: integer('management_default').notNull().default(0),
}, table => [
  uniqueIndex('idx_whatsapp_chats_jid').on(table.ownerId, table.chatJid),
  uniqueIndex('idx_whatsapp_chats_requests_default').on(table.ownerId).where(sql`requests_default = 1`),
  uniqueIndex('idx_whatsapp_chats_management_default').on(table.ownerId).where(sql`management_default = 1`),
  check('whatsapp_chat_kind', sql`${table.kind} = 'group'`),
  check('whatsapp_chat_monitored', sql`${table.monitored} IN (0,1)`),
]);

export const whatsappMessages = sqliteTable('whatsapp_messages', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  chatId: text('chat_id').notNull().references(() => whatsappChats.id),
  waMessageId: text('wa_message_id').notNull(),
  direction: text('direction').notNull(),
  senderJid: text('sender_jid'),
  senderName: text('sender_name'),
  kind: text('kind').notNull().default('text'),
  body: text('body'),
  hasMedia: integer('has_media').notNull().default(0),
  sentAt: text('sent_at').notNull(),
  receivedAt: text('received_at').notNull(),
  purgedAt: text('purged_at'),
  analyzedAt: text('analyzed_at'),
  category: text('category'),
  isRequest: integer('is_request').notNull().default(0),
}, table => [
  uniqueIndex('idx_whatsapp_messages_wa_id').on(table.ownerId, table.waMessageId),
  index('idx_whatsapp_messages_chat').on(table.ownerId, table.chatId, table.sentAt),
  index('idx_whatsapp_messages_pending').on(table.ownerId, table.analyzedAt, table.sentAt),
  index('idx_whatsapp_messages_retention').on(table.ownerId, table.purgedAt, table.sentAt),
  check('whatsapp_message_direction', sql`${table.direction} IN ('in','out')`),
]);

export const whatsappRequests = sqliteTable('whatsapp_requests', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  chatId: text('chat_id').notNull().references(() => whatsappChats.id),
  messageId: text('message_id').notNull().unique().references(() => whatsappMessages.id),
  category: text('category').notNull(),
  urgency: text('urgency').notNull().default('normal'),
  summary: text('summary').notNull(),
  requesterName: text('requester_name'),
  status: text('status').notNull().default('detected'),
  note: text('note').notNull().default(''),
  handledByUserId: text('handled_by_user_id'),
  handledByName: text('handled_by_name'),
  revision: integer('revision').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, table => [
  index('idx_whatsapp_requests_status').on(table.ownerId, table.status, table.createdAt),
  index('idx_whatsapp_requests_chat').on(table.ownerId, table.chatId, table.createdAt),
  check('whatsapp_request_status', sql`${table.status} IN ('detected','accepted','done','dismissed')`),
  check('whatsapp_request_urgency', sql`${table.urgency} IN ('low','normal','high')`),
]);

export const whatsappSummaries = sqliteTable('whatsapp_summaries', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  chatId: text('chat_id').notNull().references(() => whatsappChats.id),
  day: text('day').notNull(),
  summary: text('summary').notNull(),
  topicsJson: text('topics_json').notNull().default('[]'),
  sentiment: text('sentiment').notNull().default('neutral'),
  messageCount: integer('message_count').notNull().default(0),
  participantCount: integer('participant_count').notNull().default(0),
  requestCount: integer('request_count').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, table => [
  uniqueIndex('idx_whatsapp_summaries_day').on(table.ownerId, table.chatId, table.day),
  check('whatsapp_summary_sentiment', sql`${table.sentiment} IN ('positive','neutral','negative','mixed')`),
]);

export const whatsappOutbox = sqliteTable('whatsapp_outbox', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  chatId: text('chat_id').notNull().references(() => whatsappChats.id),
  body: text('body').notNull(),
  status: text('status').notNull().default('queued'),
  createdByUserId: text('created_by_user_id').notNull(),
  createdByName: text('created_by_name').notNull(),
  requestId: text('request_id').notNull().unique(),
  createdAt: text('created_at').notNull(),
  claimedAt: text('claimed_at'),
  sentAt: text('sent_at'),
  waMessageId: text('wa_message_id'),
  error: text('error'),
  purgedAt: text('purged_at'),
}, table => [
  index('idx_whatsapp_outbox_status').on(table.ownerId, table.status, table.createdAt),
  check('whatsapp_outbox_status', sql`${table.status} IN ('queued','sending','sent','failed','cancelled')`),
]);

// Request notices: WhatsApp messages queued when a request is registered or closed, one per
// target (the operation group and, when authorised, the requester). The n8n delivers them through
// the same claim/result contract as whatsapp_outbox. Text and requester number are erased after
// the Central's retention period (lib/request-notices-api.ts).
export const requestNotices = sqliteTable('request_notices', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  // 'intake' = request_intakes (general forms); 'guest' = guest_submissions (property QR channel).
  source: text('source').notNull(),
  sourceId: text('source_id').notNull(),
  protocol: text('protocol').notNull(),
  event: text('event').notNull(),
  // Id of the history row that caused the notice (the 'received' or the 'close' event), so a
  // replay never duplicates it and closing again after a reopen yields a new notice.
  eventKey: text('event_key').notNull(),
  target: text('target').notNull(),
  chatId: text('chat_id').references(() => whatsappChats.id),
  requesterJid: text('requester_jid'),
  body: text('body').notNull(),
  status: text('status').notNull().default('queued'),
  createdAt: text('created_at').notNull(),
  claimedAt: text('claimed_at'),
  sentAt: text('sent_at'),
  waMessageId: text('wa_message_id'),
  error: text('error'),
  purgedAt: text('purged_at'),
}, table => [
  uniqueIndex('idx_request_notices_event').on(table.ownerId, table.source, table.eventKey, table.target),
  index('idx_request_notices_status').on(table.ownerId, table.status, table.createdAt),
  index('idx_request_notices_created').on(table.ownerId, table.createdAt),
  check('request_notice_source', sql`${table.source} IN ('intake','guest')`),
  check('request_notice_event', sql`${table.event} IN ('received','closed')`),
  check('request_notice_target', sql`(${table.target} = 'group' AND ${table.chatId} IS NOT NULL AND ${table.requesterJid} IS NULL) OR (${table.target} = 'requester' AND ${table.chatId} IS NULL)`),
  check('request_notice_status', sql`${table.status} IN ('queued','sending','sent','failed','cancelled')`),
]);

export const requestAgentIntakes = sqliteTable('request_agent_intakes', {
  ownerId: text('owner_id').notNull(),
  session: text('session').notNull(),
  eventHash: text('event_hash').notNull(),
  senderHash: text('sender_hash').notNull(),
  intakeId: text('intake_id').notNull().unique().references(() => requestIntakes.id),
  requestFingerprint: text('request_fingerprint').notNull(),
  createdAt: text('created_at').notNull(),
}, table => [
  primaryKey({columns: [table.ownerId, table.session, table.eventHash]}),
]);

// Manual KSI pointers only. No external photographs or credentials are stored.
export const ksiVisits=sqliteTable('ksi_visits',{id:text('id').primaryKey(),propertyId:text('property_id').notNull().references(()=>properties.id),ownerId:text('owner_id').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),revision:integer('revision').notNull(),values:text('values_json').notNull(),lastEventId:text('last_event_id').notNull(),updatedAt:text('updated_at').notNull()},t=>[index('idx_ksi_visits_owner').on(t.ownerId),uniqueIndex('idx_ksi_visits_scope').on(t.ownerId,t.propertyId,t.scopeVersion)]);
export const ksiVisitEvents=sqliteTable('ksi_visit_events',{id:text('id').primaryKey(),propertyId:text('property_id').notNull().references(()=>properties.id),ownerId:text('owner_id').notNull(),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),revision:integer('revision').notNull(),values:text('values_json').notNull(),actorUserId:text('actor_user_id').notNull(),createdAt:text('created_at').notNull()},t=>[index('idx_ksi_visit_events_property').on(t.propertyId,t.revision)]);

// Protected source PDFs and user-confirmed technical suggestions; never canonical inventory.
export const inspectionPdfImports=sqliteTable('inspection_pdf_imports',{id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),propertyId:text('property_id').notNull().references(()=>properties.id),stateCode:text('state_code'),worksiteId:text('worksite_id'),scopeVersion:integer('scope_version').notNull(),propertyRevision:integer('property_revision').notNull(),objectKey:text('object_key').notNull(),sha256:text('sha256').notNull(),size:integer('size').notNull(),pages:integer('pages').notNull(),technicalJson:text('technical_json').notNull(),associationNote:text('association_note').notNull(),actorUserId:text('actor_user_id').notNull(),requestId:text('request_id').notNull(),fingerprint:text('fingerprint').notNull(),createdAt:text('created_at').notNull()},t=>[uniqueIndex('idx_pdf_import_request').on(t.ownerId,t.requestId),uniqueIndex('idx_pdf_import_hash_scope').on(t.ownerId,t.propertyId,t.scopeVersion,t.sha256),index('idx_pdf_import_property').on(t.ownerId,t.propertyId)]);

export const propertyReturnNotices=sqliteTable('property_return_notices',{
 id:text('id').primaryKey(), ownerId:text('owner_id').notNull(), propertyId:text('property_id').notNull().references(()=>properties.id),
 stateCode:text('state_code'), worksiteId:text('worksite_id'), scopeVersion:integer('scope_version').notNull(),
 plannedOn:text('planned_on').notNull(), responsible:text('responsible').notNull(),
 createdBy:text('created_by').notNull(), createdAt:text('created_at').notNull(),
 noticeKey:text('notice_key'), noticeType:text('notice_type'), noticeSize:integer('notice_size'), noticeHash:text('notice_hash'),
 receivedBy:text('received_by'), receivedOn:text('received_on'), receivedTime:text('received_time'),
 receiptKey:text('receipt_key').unique(), receiptType:text('receipt_type'), receiptSize:integer('receipt_size'), receiptHash:text('receipt_hash'),
 recordedBy:text('recorded_by'), recordedAt:text('recorded_at'), recordRequest:text('record_request').unique(),
},t=>[
 index('idx_property_return_history').on(t.ownerId,t.propertyId,t.scopeVersion,t.createdAt),
 uniqueIndex('idx_property_return_open').on(t.ownerId,t.propertyId,t.scopeVersion).where(sql`${t.recordedAt} IS NULL`),
 check('ck_property_return_evidence',sql`(${t.recordedAt} IS NULL AND ${t.receiptKey} IS NULL) OR (${t.recordedAt} IS NOT NULL AND ${t.receiptKey} IS NOT NULL AND ${t.receivedBy} IS NOT NULL AND ${t.receivedOn} IS NOT NULL AND ${t.receivedTime} IS NOT NULL AND ${t.receiptHash} IS NOT NULL AND ${t.receiptType} IS NOT NULL AND ${t.receiptSize} > 0 AND ${t.recordedBy} IS NOT NULL AND ${t.recordRequest} IS NOT NULL)`)
]);

// Automation failures contain only allow-listed metadata, never payloads or message text.
export const n8nHealthEvents = sqliteTable('n8n_health_events', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  workflowId: text('workflow_id').notNull(),
  executionId: text('execution_id'),
  eventType: text('event_type').notNull(),
  occurredAt: text('occurred_at').notNull(),
  receivedAt: text('received_at').notNull(),
}, table => [
  index('idx_n8n_health_owner_received').on(table.ownerId, table.receivedAt),
  check('ck_n8n_health_type', sql`${table.eventType} IN ('workflow_failed','trigger_failed')`),
]);

// Last authenticated POST cycle per owner/route. No request data or exception text.
export const integrationHealthCycles = sqliteTable('integration_health_cycles', {
  ownerId: text('owner_id').notNull(),
  route: text('route').notNull(),
  lastAttemptAt: text('last_attempt_at').notNull(),
  lastOkAt: text('last_ok_at'),
  lastFailureAt: text('last_failure_at'),
  lastHttpStatus: integer('last_http_status').notNull(),
}, table => [
  primaryKey({columns:[table.ownerId,table.route]}),
  check('ck_integration_health_route',sql`${table.route} IN ('events','groups','requests','health','omie','laundry')`),
  check('ck_integration_health_http',sql`${table.lastHttpStatus} BETWEEN 100 AND 599`),
]);

// Presence in the trash removes the test from operations without deleting its evidence.
export const archivedOperationalTests = sqliteTable('archived_operational_tests', {
  ownerId: text('owner_id').notNull(),
  itemType: text('item_type').notNull(),
  itemId: text('item_id').notNull(),
  revision: integer('revision').notNull(),
  deletedAt: text('deleted_at').notNull(),
  deletedBy: text('deleted_by').notNull(),
}, table => [
  primaryKey({columns: [table.ownerId, table.itemType, table.itemId]}),
  check('ck_archived_test_source', sql`${table.itemType} IN ('maintenance','request_intake')`),
]);
