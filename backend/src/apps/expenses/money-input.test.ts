import { describe, expect, it } from 'bun:test';
import { parseEuroCents } from '../../../../frontend/src/lib/components/expenses/money';

describe('expense euro input', () => {
    it('parses exact cents without floating point', () => {
        expect(parseEuroCents('14,20')).toBe(1420);
        expect(parseEuroCents('7')).toBe(700);
        expect(parseEuroCents('0.01')).toBe(1);
        expect(parseEuroCents('0')).toBe(0);
    });
    it('rejects invalid input and unsafe amounts', () => {
        for (const value of ['', '-1', '1,234', '1e3', '1,', '999999999999999999999']) expect(parseEuroCents(value)).toBeNull();
    });
});