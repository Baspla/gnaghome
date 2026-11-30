import { describe, expect, it } from 'bun:test';
import { profileBalance } from '../frontend/src/lib/components/expenses/profile-balance';

describe('expense profile balance', () => {
    it('shows a positive balance as an amount to receive', () => {
        expect(profileBalance(12345)).toEqual({
            label: 'Erhält',
            amount: '123,45\u00a0€',
            colorClass: 'text-success-700-300',
        });
    });

    it('shows a negative balance as an unsigned amount owed', () => {
        expect(profileBalance(-12345)).toEqual({
            label: 'Schuldet',
            amount: '123,45\u00a0€',
            colorClass: 'text-error-700-300',
        });
    });

    it('shows a zero balance as settled', () => {
        expect(profileBalance(0)).toEqual({
            label: 'Ausgeglichen',
            amount: '0,00\u00a0€',
            colorClass: 'text-surface-950-50',
        });
    });
});