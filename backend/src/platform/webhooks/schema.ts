import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Webhook URLs are credentials: only the server-side delivery service may read them. */
export const webhookConfiguration = sqliteTable('platform_webhook_configuration', {
    webhookId: text('webhook_id').primaryKey(),
    url: text('url'),
    lastTriggeredAt: integer('last_triggered_at', { mode: 'timestamp' }),
    updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
}, (table) => [index('platform_webhook_configuration_last_triggered_idx').on(table.lastTriggeredAt)]);

export type WebhookConfigurationRecord = typeof webhookConfiguration.$inferSelect;