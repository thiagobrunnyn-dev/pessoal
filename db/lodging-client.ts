import {integer, primaryKey, sqliteTable, text} from 'drizzle-orm/sqlite-core';
import {appMembers, costCenters} from './schema';

export const lodgingClientGrants = sqliteTable('lodging_client_grants', {
  ownerId: text('owner_id').notNull(),
  worksiteId: text('worksite_id').notNull().references(() => costCenters.id),
  userId: text('user_id').notNull().references(() => appMembers.userId),
  revision: integer('revision').notNull(),
  updatedAt: text('updated_at').notNull(),
  updatedBy: text('updated_by').notNull(),
  revokedAt: text('revoked_at'),
}, table => [primaryKey({columns: [table.ownerId, table.worksiteId, table.userId]})]);
