import { describe, expect, it } from 'bun:test';
import { suggestSettlements, MAX_SETTLEMENT_USERS } from './settlement';

describe('suggestSettlements', () => {
    it('returns a minimum-transfer plan where a naive largest-first plan needs more transfers', () => {
        const result = suggestSettlements([
            { userId: 'a', balanceCents: -800 }, { userId: 'b', balanceCents: -700 },
            { userId: 'c', balanceCents: -600 }, { userId: 'd', balanceCents: 1000 },
            { userId: 'e', balanceCents: 800 }, { userId: 'f', balanceCents: 300 },
        ]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.transfers).toHaveLength(4);
        expect(result.value.transfers).toContainEqual({ fromUserId: 'a', toUserId: 'e', amountCents: 800 });
        expect(result.value.residuals.every((entry) => entry.balanceCents === 0)).toBe(true);
    });

    it('rounds as a group to whole euros while keeping cent residuals', () => {
        const balances = [
            { userId: 'a', balanceCents: -1420 }, { userId: 'b', balanceCents: 2120 },
            { userId: 'c', balanceCents: -700 },
        ];
        const result = suggestSettlements(balances);
        expect(result).toEqual({ ok: true, value: {
            transfers: [
                { fromUserId: 'a', toUserId: 'b', amountCents: 1400 },
                { fromUserId: 'c', toUserId: 'b', amountCents: 700 },
            ],
            residuals: [
                { userId: 'a', balanceCents: -20 }, { userId: 'b', balanceCents: 20 },
                { userId: 'c', balanceCents: 0 },
            ],
        } });
        expect(balances[0]?.balanceCents).toBe(-1420);
    });

    it('omits small debts and settles ties deterministically regardless of input order', () => {
        const small = [{ userId: 'a', balanceCents: -20 }, { userId: 'b', balanceCents: 20 }];
        expect(suggestSettlements(small)).toEqual({ ok: true, value: { transfers: [], residuals: small } });
        const ties = [{ userId: 'c', balanceCents: -50 }, { userId: 'a', balanceCents: 50 }];
        expect(suggestSettlements(ties)).toEqual(suggestSettlements([...ties].reverse()));
    });

    it('rounds toward zero without reversing either person’s balance', () => {
        const result = suggestSettlements([
            { userId: 'a', balanceCents: -199 }, { userId: 'b', balanceCents: 199 },
        ]);
        expect(result).toEqual({ ok: true, value: {
            transfers: [{ fromUserId: 'a', toUserId: 'b', amountCents: 100 }],
            residuals: [{ userId: 'a', balanceCents: -99 }, { userId: 'b', balanceCents: 99 }],
        } });
        if (result.ok) expect(suggestSettlements(result.value.residuals)).toEqual({
            ok: true, value: { transfers: [], residuals: result.value.residuals },
        });
    });

    it('does not overpay when rounded debtors and creditors have different totals', () => {
        const cases = [
            [{ userId: 'a', balanceCents: -199 }, { userId: 'b', balanceCents: -199 }, { userId: 'c', balanceCents: 398 }],
            [{ userId: 'a', balanceCents: -398 }, { userId: 'b', balanceCents: 199 }, { userId: 'c', balanceCents: 199 }],
            [{ userId: 'a', balanceCents: -100 }, { userId: 'b', balanceCents: -100 }, { userId: 'c', balanceCents: 150 }, { userId: 'd', balanceCents: 50 }],
        ];
        for (const balances of cases) {
            const result = suggestSettlements(balances);
            expect(result.ok).toBe(true);
            if (!result.ok) continue;
            const reversed = suggestSettlements([...balances].reverse());
            expect(reversed.ok).toBe(true);
            if (reversed.ok) expect(result.value).toEqual(reversed.value);
            const debtCapacity = balances.reduce((sum, entry) => sum + Math.floor(Math.max(0, -entry.balanceCents) / 100) * 100, 0);
            const creditCapacity = balances.reduce((sum, entry) => sum + Math.floor(Math.max(0, entry.balanceCents) / 100) * 100, 0);
            expect(result.value.transfers.reduce((sum, transfer) => sum + transfer.amountCents, 0)).toBe(Math.min(debtCapacity, creditCapacity));
            for (const original of balances) {
                const residual = result.value.residuals.find((entry) => entry.userId === original.userId)!.balanceCents;
                expect(Math.abs(residual)).toBeLessThanOrEqual(Math.abs(original.balanceCents));
                expect(original.balanceCents * residual).toBeGreaterThanOrEqual(0);
            }
            const next = suggestSettlements(result.value.residuals);
            expect(next.ok && next.value.transfers).toEqual([]);
        }
    });

    it('preserves balance signs and reaches a stable result across small cent ledgers', () => {
        const amounts = [-199, -100, -1, 0, 1, 99, 100, 199];
        for (const a of amounts) for (const b of amounts) for (const c of amounts) {
            const balances = [a, b, c, -a - b - c].map((balanceCents, index) => ({ userId: String(index), balanceCents: balanceCents || 0 }));
            const result = suggestSettlements(balances);
            expect(result.ok).toBe(true);
            if (!result.ok) continue;
            const after = balances.map((entry) => ({ ...entry }));
            for (const transfer of result.value.transfers) {
                expect(transfer.amountCents % 100).toBe(0);
                expect(transfer.amountCents).toBeGreaterThan(0);
                after.find((entry) => entry.userId === transfer.fromUserId)!.balanceCents += transfer.amountCents;
                after.find((entry) => entry.userId === transfer.toUserId)!.balanceCents -= transfer.amountCents;
            }
            expect(result.value.residuals).toEqual(after);
            for (let i = 0; i < balances.length; i++) {
                expect(balances[i]!.balanceCents * after[i]!.balanceCents).toBeGreaterThanOrEqual(0);
                expect(Math.abs(after[i]!.balanceCents)).toBeLessThanOrEqual(Math.abs(balances[i]!.balanceCents));
            }
            const next = suggestSettlements(after);
            expect(next.ok && next.value.transfers).toEqual([]);
        }
    });

    it('matches an independent exhaustive minimum for small whole-euro ledgers', () => {
        function minimum(values: number[]): number {
            const first = values.findIndex((value) => value !== 0);
            if (first < 0) return 0;
            let best = Infinity;
            for (let i = first + 1; i < values.length; i++) {
                if (values[first]! * values[i]! >= 0) continue;
                const next = [...values];
                next[i] = next[i]! + next[first]!;
                next[first] = 0;
                best = Math.min(best, 1 + minimum(next));
            }
            return best;
        }
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
            for (let c = -2; c <= 2; c++) for (let d = -2; d <= 2; d++) {
                const values = [a, b, c, d, -a - b - c - d];
                const result = suggestSettlements(values.map((value, i) => ({ userId: String(i), balanceCents: value * 100 })));
                expect(result.ok).toBe(true);
                if (result.ok) expect(result.value.transfers.length).toBe(minimum(values));
            }
        }
    });

    it('rejects duplicates, invalid balances and non-zero totals', () => {
        for (const balances of [
            [{ userId: '', balanceCents: 0 }],
            [{ userId: 'a', balanceCents: 1 }],
            [{ userId: 'a', balanceCents: 0.5 }, { userId: 'b', balanceCents: -0.5 }],
            [{ userId: 'a', balanceCents: 0 }, { userId: 'a', balanceCents: 0 }],
        ]) expect(suggestSettlements(balances).ok).toBe(false);
    });

    it('explicitly rejects too many nonzero rounded balances rather than returning an unproven optimum', () => {
        const balances = Array.from({ length: MAX_SETTLEMENT_USERS + 1 }, (_, index) => ({
            userId: String(index).padStart(2, '0'),
            balanceCents: index === MAX_SETTLEMENT_USERS ? -MAX_SETTLEMENT_USERS * 100 : 100,
        }));
        expect(suggestSettlements(balances)).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    });
});