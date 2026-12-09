import {sql} from 'drizzle-orm';
import {check,integer,primaryKey,sqliteTable,text,uniqueIndex} from 'drizzle-orm/sqlite-core';

export const lodgingInventoryRulesets=sqliteTable('lodging_inventory_rulesets',{
 id:text('id').primaryKey(),ownerId:text('owner_id').notNull(),worksiteId:text('worksite_id').notNull(),category:text('category').notNull(),
 version:integer('version').notNull(),rulesJson:text('rules_json').notNull(),requestId:text('request_id').notNull(),requestFingerprint:text('request_fingerprint').notNull(),
 createdBy:text('created_by').notNull(),createdAt:text('created_at').notNull(),
},t=>[
 uniqueIndex('idx_lodging_inventory_rule_version').on(t.ownerId,t.worksiteId,t.category,t.version),
 uniqueIndex('idx_lodging_inventory_rule_request').on(t.ownerId,t.requestId),
 check('ck_lodging_inventory_rule_version',sql`${t.version}>0`),
 check('ck_lodging_inventory_rule_json',sql`json_valid(${t.rulesJson}) AND json_type(${t.rulesJson})='array' AND json_array_length(${t.rulesJson}) BETWEEN 1 AND 100`),
 check('ck_lodging_inventory_rule_category',sql`${t.category} IN ('operational','technical','foreman','staff','engineering_coordination','supervisors')`),
]);
export const lodgingInventoryRulePins=sqliteTable('lodging_inventory_rule_pins',{
 ownerId:text('owner_id').notNull(),worksiteId:text('worksite_id').notNull(),category:text('category').notNull(),
 rulesetId:text('ruleset_id').notNull().references(()=>lodgingInventoryRulesets.id),revision:integer('revision').notNull(),
 requiresClientAcceptance:integer('requires_client_acceptance').notNull().default(0),updatedBy:text('updated_by').notNull(),updatedAt:text('updated_at').notNull(),
},t=>[
 primaryKey({columns:[t.ownerId,t.worksiteId,t.category]}),
 check('ck_lodging_inventory_pin_revision',sql`${t.revision}>0`),
 check('ck_lodging_inventory_pin_acceptance',sql`${t.requiresClientAcceptance} IN (0,1)`),
 check('ck_lodging_inventory_pin_category',sql`${t.category} IN ('operational','technical','foreman','staff','engineering_coordination','supervisors')`),
]);
