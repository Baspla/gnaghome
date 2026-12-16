import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from '../../platform/users/schema';

export const steamAccount = sqliteTable('steam_account', {
    userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
    steamId: text('steam_id').unique(),
    displayName: text('display_name'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});
