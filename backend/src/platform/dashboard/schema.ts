import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from '../users/schema';

export const dashboardPreference = sqliteTable('dashboard_preference', {
    userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
    sections: text('sections', { mode: 'json' }).$type<{ id: string; visible: boolean }[]>().notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});
