import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from '../../platform/users/schema';

/** A linked Discord identity is separate from the user's OIDC sign-in identity. */
export const discordAccount = sqliteTable('discord_account', {
    userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
    discordId: text('discord_id').unique(),
    displayName: text('display_name'),
    createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
});

export type DiscordAccount = typeof discordAccount.$inferSelect;
