import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from '../../platform/users/schema';

/** Link state persists while disconnected so provider cache can expire naturally. */
export const anilistAccount = sqliteTable('anilist_account', {
    userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
    anilistUserId: integer('anilist_user_id').unique(),
    username: text('username'),
    siteUrl: text('site_url'),
    activityStartAt: integer('activity_start_at', { mode: 'timestamp' }),
    activityWatermarkAt: integer('activity_watermark_at'),
    lastActivitySyncAt: integer('last_activity_sync_at', { mode: 'timestamp' }),
    lastStatsSyncAt: integer('last_stats_sync_at', { mode: 'timestamp' }),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, (table) => [index('anilist_account_linked_idx').on(table.anilistUserId, table.userId)]);

/** Purpose-limited provider cache; source identity allows account switches without cache leaks. */
export const anilistActivity = sqliteTable('anilist_activity', {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => anilistAccount.userId, { onDelete: 'cascade' }),
    anilistUserId: integer('anilist_user_id').notNull(),
    anilistActivityId: integer('anilist_activity_id').notNull(),
    activityType: text('activity_type', { enum: ['ListActivity'] }).notNull(),
    occurredAt: integer('occurred_at', { mode: 'timestamp' }).notNull(),
    siteUrl: text('site_url'),
    mediaId: integer('media_id'),
    mediaSiteUrl: text('media_site_url'),
    mediaType: text('media_type', { enum: ['ANIME', 'MANGA'] }),
    mediaTitleEnglish: text('media_title_english'),
    mediaTitleRomaji: text('media_title_romaji'),
    status: text('status'),
    progress: text('progress'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
}, (table) => [
    uniqueIndex('anilist_activity_provider_id_uidx').on(table.userId, table.anilistUserId, table.anilistActivityId),
    index('anilist_activity_feed_idx').on(table.userId, table.occurredAt, table.id),
    index('anilist_activity_retention_idx').on(table.occurredAt),
]);

export const anilistUserStatusStatistic = sqliteTable('anilist_user_status_statistic', {
    userId: text('user_id').notNull().references(() => anilistAccount.userId, { onDelete: 'cascade' }),
    anilistUserId: integer('anilist_user_id').notNull(),
    mediaType: text('media_type', { enum: ['ANIME', 'MANGA'] }).notNull(),
    status: text('status').notNull(),
    count: integer('count').notNull(),
    meanScore: real('mean_score'),
    minutesWatched: integer('minutes_watched'),
    chaptersRead: integer('chapters_read'),
    fetchedAt: integer('fetched_at', { mode: 'timestamp' }).notNull(),
}, (table) => [
    primaryKey({ columns: [table.userId, table.anilistUserId, table.mediaType, table.status] }),
    index('anilist_user_status_statistic_user_idx').on(table.userId, table.anilistUserId),
    index('anilist_user_status_statistic_retention_idx').on(table.fetchedAt),
]);

export type AniListAccount = typeof anilistAccount.$inferSelect;
export type AniListActivityRecord = typeof anilistActivity.$inferSelect;
export type AniListUserStatusStatistic = typeof anilistUserStatusStatistic.$inferSelect;