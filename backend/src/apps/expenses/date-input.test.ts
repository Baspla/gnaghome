import { describe, expect, it } from 'bun:test';
import { toLocalDateInput, dateInputToISOString } from '../../../../frontend/src/lib/components/expenses/date';

describe('expense date input', () => {
    it('preserves the exact existing timestamp when the selected date is unchanged', () => {
        const original = '2026-11-30T12:34:56.789Z';
        expect(dateInputToISOString(toLocalDateInput(new Date(original)), original)).toBe(original);
    });
    it('uses local noon for a newly selected calendar date', () => {
        const result = dateInputToISOString('2026-12-01', null);
        expect(result).not.toBeNull();
        const date = new Date(result!);
        expect([date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours()]).toEqual([2026, 12, 1, 12]);
    });
    it('rejects malformed and invalid dates', () => {
        expect(dateInputToISOString('', null)).toBeNull();
        expect(dateInputToISOString('2026-02-30', null)).toBeNull();
        expect(dateInputToISOString('2026-13-01', null)).toBeNull();
    });
});