import { describe, expect, it } from 'bun:test';
import { allocateWeightedShares, calculateTransactionBalances } from './calculations';

describe('expense calculations', () => {
    it('splits cents equally and deterministically regardless of participant order', () => {
        const participants = [{ userId: 'c', weight: 1 }, { userId: 'a', weight: 1 }, { userId: 'b', weight: 1 }];
        const expected = [
            { userId: 'a', amountCents: 34 },
            { userId: 'b', amountCents: 34 },
            { userId: 'c', amountCents: 33 },
        ];
        expect(allocateWeightedShares(101, participants)).toEqual({ ok: true, value: expected });
        expect(allocateWeightedShares(101, [...participants].reverse())).toEqual({ ok: true, value: expected });
    });

    it('allocates weighted shares by largest remainder without losing cents', () => {
        expect(allocateWeightedShares(10, [
            { userId: 'a', weight: 1 }, { userId: 'b', weight: 2 }, { userId: 'c', weight: 3 },
        ])).toEqual({ ok: true, value: [
            { userId: 'a', amountCents: 2 }, { userId: 'b', amountCents: 3 }, { userId: 'c', amountCents: 5 },
        ] });
    });

    it('does not lose precision when safe-integer amounts and weights are multiplied', () => {
        expect(allocateWeightedShares(Number.MAX_SAFE_INTEGER, [
            { userId: 'a', weight: Number.MAX_SAFE_INTEGER }, { userId: 'b', weight: Number.MAX_SAFE_INTEGER },
        ])).toEqual({ ok: true, value: [
            { userId: 'a', amountCents: 4503599627370496 }, { userId: 'b', amountCents: 4503599627370495 },
        ] });
    });

    it('rejects invalid amounts, weights and duplicate or missing participants', () => {
        for (const [amount, participants] of [
            [0, [{ userId: 'a', weight: 1 }]],
            [1.5, [{ userId: 'a', weight: 1 }]],
            [Number.MAX_SAFE_INTEGER + 1, [{ userId: 'a', weight: 1 }]],
            [1, []],
            [1, [{ userId: 'a', weight: 0 }]],
            [1, [{ userId: 'a', weight: 1.5 }]],
            [1, [{ userId: '', weight: 1 }]],
            [1, [{ userId: 'a', weight: 1 }, { userId: 'a', weight: 2 }]],
        ] as const) {
            expect(allocateWeightedShares(amount, participants).ok).toBe(false);
        }
    });

    it('calculates expenses, income and settlement transfers with opposite income signs', () => {
        const allocations = [{ userId: 'a', amountCents: 400 }, { userId: 'b', amountCents: 600 }];
        const expected = [{ userId: 'a', balanceCents: 600 }, { userId: 'b', balanceCents: -600 }];
        expect(calculateTransactionBalances('EXPENSE', 'a', 1000, allocations)).toEqual({ ok: true, value: expected });
        expect(calculateTransactionBalances('TRANSFER', 'a', 1000, allocations)).toEqual({ ok: true, value: expected });
        expect(calculateTransactionBalances('INCOME', 'a', 1000, allocations)).toEqual({ ok: true, value: [
            { userId: 'a', balanceCents: -600 }, { userId: 'b', balanceCents: 600 },
        ] });
    });

    it('validates custom allocations and includes the payer even if excluded from the split', () => {
        expect(calculateTransactionBalances('EXPENSE', 'a', 10, [{ userId: 'b', amountCents: 10 }]))
            .toEqual({ ok: true, value: [{ userId: 'a', balanceCents: 10 }, { userId: 'b', balanceCents: -10 }] });
        for (const allocations of [
            [], [{ userId: 'b', amountCents: 9 }], [{ userId: 'b', amountCents: -1 }, { userId: 'c', amountCents: 11 }],
            [{ userId: 'b', amountCents: 5 }, { userId: 'b', amountCents: 5 }],
        ]) {
            expect(calculateTransactionBalances('EXPENSE', 'a', 10, allocations).ok).toBe(false);
        }
    });
});