import { describe, expect, it } from 'bun:test';
import { categoryForKindChange, EXPENSE_CATEGORIES, categoryLabel } from '../../../../frontend/src/lib/components/expenses/categories';

describe('expense categories', () => {
    it('offers the agreed categories with unique identifiers and colors', () => {
        expect(EXPENSE_CATEGORIES.map((category) => category.label)).toEqual([
            'Transportation', 'Essen', 'Unterbringung', 'Einkaufen', 'Geschenke', 'Sonstiges', 'Überweisung',
        ]);
        expect(new Set(EXPENSE_CATEGORIES.map((category) => category.id)).size).toBe(7);
        expect(new Set(EXPENSE_CATEGORIES.map((category) => category.color)).size).toBe(7);
        expect(EXPENSE_CATEGORIES.find((category) => category.id === 'balance')).toMatchObject({ icon: 'euro' });
    });
    it('preserves unknown stored categories and translates known identifiers', () => {
        expect(categoryLabel('other')).toBe('Sonstiges');
        expect(categoryLabel('food')).toBe('Essen');
        expect(categoryLabel('balance')).toBe('Überweisung');
        expect(categoryLabel('legacy-category')).toBe('legacy-category');
    });
    it('defaults transfers to Balance without replacing a category for other kinds', () => {
        expect(categoryForKindChange('TRANSFER', 'food')).toBe('balance');
        expect(categoryForKindChange('EXPENSE', 'food')).toBe('food');
        expect(categoryForKindChange('INCOME', 'food')).toBe('food');
    });
});