import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from '../../platform/users/schema';
import { storedFile } from '../../platform/files/schema';

export const expenseTransaction = sqliteTable('expense_transaction', {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['EXPENSE', 'INCOME', 'TRANSFER'] }).notNull(),
    title: text('title').notNull(),
    note: text('note'),
    category: text('category').notNull(),
    occurredAt: text('occurred_at').notNull(),
    payerUserId: text('payer_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
    createdByUserId: text('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    amountCents: integer('amount_cents').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
}, (table) => [index('expense_transaction_date_idx').on(table.occurredAt, table.id)]);

export const expenseAllocation = sqliteTable('expense_allocation', {
    transactionId: text('transaction_id').notNull().references(() => expenseTransaction.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
    amountCents: integer('amount_cents').notNull(),
}, (table) => [
    primaryKey({ columns: [table.transactionId, table.userId] }),
    index('expense_allocation_user_idx').on(table.userId),
]);

export const expenseAttachment = sqliteTable('expense_attachment', {
    transactionId: text('transaction_id').notNull().references(() => expenseTransaction.id, { onDelete: 'cascade' }),
    fileId: text('file_id').notNull().references(() => storedFile.id, { onDelete: 'cascade' }),
    uploadedByUserId: text('uploaded_by_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
    position: integer('position').notNull(),
}, (table) => [
    primaryKey({ columns: [table.transactionId, table.fileId] }),
    uniqueIndex('expense_attachment_file_idx').on(table.fileId),
]);

// Snapshots intentionally have no transaction foreign key: they survive deletion.
export const expenseChange = sqliteTable('expense_change', {
    id: text('id').primaryKey(),
    transactionId: text('transaction_id').notNull(),
    actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    action: text('action', { enum: ['CREATED', 'UPDATED', 'DELETED'] }).notNull(),
    occurredAt: text('occurred_at').notNull(),
    before: text('before'),
    after: text('after'),
}, (table) => [index('expense_change_order_idx').on(table.occurredAt, table.id)]);