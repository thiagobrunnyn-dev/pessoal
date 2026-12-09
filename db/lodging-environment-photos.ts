import {check, index, integer, sqliteTable, text, uniqueIndex} from 'drizzle-orm/sqlite-core';
import {sql} from 'drizzle-orm';
import {properties} from './schema';

export const lodgingEnvironmentPhotos = sqliteTable('lodging_environment_photos', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  propertyId: text('property_id').notNull().references(() => properties.id),
  scopeVersion: integer('scope_version').notNull(),
  stateCode: text('state_code'),
  worksiteId: text('worksite_id'),
  environment: text('environment').notNull(),
  environmentKey: text('environment_key').notNull(),
  objectKey: text('object_key').notNull().unique(),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  sha256: text('sha256').notNull(),
  createdAt: text('created_at').notNull(),
  uploadedBy: text('uploaded_by').notNull(),
  requestId: text('request_id').notNull(),
  requestFingerprint: text('request_fingerprint').notNull(),
}, table => [
  index('idx_lodging_environment_photos_property').on(table.ownerId, table.propertyId, table.scopeVersion, table.createdAt, table.id),
  uniqueIndex('idx_lodging_environment_photos_request').on(table.ownerId, table.requestId),
  check('ck_lodging_environment_photos_size', sql`${table.size} BETWEEN 1 AND 4194304`),
  check('ck_lodging_environment_photos_type', sql`${table.contentType} IN ('image/jpeg','image/png','image/webp')`),
  check('ck_lodging_environment_photos_environment', sql`length(${table.environment}) BETWEEN 1 AND 100 AND length(${table.environmentKey}) > 0`),
]);
