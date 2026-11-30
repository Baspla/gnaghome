import type { api } from '$lib/api';

export type TransactionInput = Parameters<typeof api.expenses.transactions.post>[0];
export type Overview = NonNullable<Awaited<ReturnType<typeof api.expenses.overview.get>>['data']>;
export type Transaction = Overview['transactions'][number];
export type Person = Overview['users'][number];
export type HistoryEntry = NonNullable<Awaited<ReturnType<typeof api.expenses.history.get>>['data']>[number];
export type UserPage = NonNullable<Awaited<ReturnType<ReturnType<typeof api.expenses.users>['get']>>['data']>;