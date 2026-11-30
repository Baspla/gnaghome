import type { ExpenseInput, ExpenseService } from '../../../../../backend/src/apps/expenses/service';

export type TransactionInput = ExpenseInput;
type OverviewResult = Awaited<ReturnType<ExpenseService['getOverview']>>;
export type Overview = Extract<OverviewResult, { ok: true }>['value'];
export type Transaction = Overview['transactions'][number];
export type Person = Overview['users'][number];