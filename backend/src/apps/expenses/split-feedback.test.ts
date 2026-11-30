import { describe, expect, it } from 'bun:test';
import { customSplitDifference, weightedSplitPreview } from '../../../../frontend/src/lib/components/expenses/split-feedback';

describe('expense split feedback', () => {
    it('reports exact remaining and excess cents, ignoring unselected values', () => {
        expect(customSplitDifference(1000, ['a', 'b'], { a: '2,50', b: '', c: '99' })).toBe(750);
        expect(customSplitDifference(1000, ['a', 'b'], { a: '5,00', b: '5,00' })).toBe(0);
        expect(customSplitDifference(1000, ['a', 'b'], { a: '5,01', b: '5,00' })).toBe(-1);
    });
    it('does not present a misleading total when an entered value is invalid or too large', () => {
        expect(customSplitDifference(1000, ['a'], { a: '1,234' })).toBeNull();
        expect(customSplitDifference(null, ['a'], { a: '2' })).toBeNull();
        expect(customSplitDifference(1000, ['a', 'b'], { a: '90071992547409,91', b: '1' })).toBeNull();
    });
    it('uses the real weighted allocation including deterministic rounding', () => {
        expect(weightedSplitPreview(101, [{ userId: 'a', weight: 1 }, { userId: 'b', weight: 2 }]))
            .toEqual({ a: 34, b: 67 });
        expect(weightedSplitPreview(101, [{ userId: 'a', weight: 0 }])).toBeNull();
        expect(weightedSplitPreview(null, [{ userId: 'a', weight: 1 }])).toBeNull();
        expect(weightedSplitPreview(100, [])).toBeNull();
    });
});