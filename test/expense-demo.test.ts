import { describe, expect, it } from 'bun:test';
import { exampleLedger } from '../frontend/src/lib/components/expenses/demo';
import { calculateTransactionBalances } from '../backend/src/apps/expenses/calculations';
import { suggestSettlements } from '../backend/src/apps/expenses/settlement';

describe('expense overview example', () => {
    it('shows consistent balances and whole-euro settlement suggestions', () => {
        const transaction = exampleLedger.transactions[0]!;
        const result = calculateTransactionBalances(transaction.kind, transaction.payerId, transaction.amountCents, transaction.allocations);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value).toEqual(exampleLedger.balances);
        const suggestions = suggestSettlements(result.value);
        expect(suggestions.ok).toBe(true);
        if (suggestions.ok) expect(suggestions.value.transfers).toEqual(exampleLedger.suggestions);
    });
});