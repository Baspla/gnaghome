/** Stable database values remain independent of the displayed labels. */
export const EXPENSE_CATEGORIES = [
    { id: 'transportation', label: 'Transportation', icon: 'car', color: 'text-primary-700-300' },
    { id: 'food', label: 'Essen', icon: 'utensils', color: 'text-error-700-300' },
    { id: 'accommodation', label: 'Unterbringung', icon: 'bed', color: 'text-secondary-700-300' },
    { id: 'shopping', label: 'Einkaufen', icon: 'shopping', color: 'text-success-700-300' },
    { id: 'gifts', label: 'Geschenke', icon: 'gift', color: 'text-tertiary-700-300' },
    { id: 'other', label: 'Sonstiges', icon: 'other', color: 'text-warning-700-300' },
    { id: 'balance', label: 'Überweisung', icon: 'euro', color: 'text-primary-600-300' },
] as const;

export function categoryLabel(id: string): string {
    return EXPENSE_CATEGORIES.find((category) => category.id === id)?.label ?? id;
}

export function categoryForKindChange(kind: string, currentCategory: string): string {
    return kind === 'TRANSFER' ? 'balance' : currentCategory;
}