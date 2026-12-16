import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from '../users/schema';

/** A provider observation attributed to a local user or a shared provider channel. */
export const externalActivitySnapshot = sqliteTable('external_activity_snapshot', {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    sourceAccountId: text('source_account_id'),
    kind: text('kind', { enum: ['game', 'voice', 'channel'] }).notNull(),
    externalId: text('external_id').notNull(),
    cycleAt: integer('cycle_at').notNull(),
    observedAt: integer('observed_at').notNull(),
    occurredAt: integer('occurred_at'),
    startedAt: integer('started_at'),
    endedAt: integer('ended_at'),
    voiceFlags: integer('voice_flags'),
    trackedCount: integer('tracked_count'),
    provenance: text('provenance'),
    data: text('data').notNull(),
    importedAt: integer('imported_at').notNull(),
}, (table) => [
    uniqueIndex('external_activity_snapshot_dedupe_uidx').on(table.provider, table.sourceAccountId, table.kind, table.externalId, table.cycleAt),
    index('external_activity_snapshot_user_cycle_idx').on(table.userId, table.cycleAt),
    index('external_activity_snapshot_provider_cycle_idx').on(table.provider, table.cycleAt),
]);

export const externalActivityCycleStatus = sqliteTable('external_activity_cycle_status', {
    provider: text('provider').notNull(),
    sourceAccountId: text('source_account_id').notNull(),
    cycleAt: integer('cycle_at').notNull(),
    status: text('status', { enum: ['complete', 'partial', 'failed'] }).notNull(),
    observedAt: integer('observed_at').notNull(),
    detail: text('detail'),
}, (table) => [uniqueIndex('external_activity_cycle_status_uidx').on(table.provider, table.sourceAccountId, table.cycleAt)]);

/** Retained to preserve progress records from the removed gnagstats history importer. */
export const gnagstatsImportJob = sqliteTable('gnagstats_import_job', {
    id: text('id').primaryKey(),
    fingerprint: text('fingerprint').notNull().unique(),
    sourcePath: text('source_path').notNull(),
    mappingPath: text('mapping_path').notNull(),
    status: text('status', { enum: ['pending', 'running', 'completed', 'failed'] }).notNull(),
    cursor: integer('cursor').notNull().default(0),
    report: text('report').notNull(),
    startedAt: integer('started_at'),
    updatedAt: integer('updated_at').notNull(),
});

export type ExternalActivitySnapshotRecord = typeof externalActivitySnapshot.$inferSelect;
