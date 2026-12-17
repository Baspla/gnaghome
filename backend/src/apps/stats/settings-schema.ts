import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const statsSettings = sqliteTable('stats_settings', {
    id: text('id').primaryKey(),
    timelineDays: integer('timeline_days').notNull(),
});
