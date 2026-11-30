import { formatEuro } from './money';

export function profileBalance(balanceCents: number) {
    return {
        label: balanceCents > 0 ? 'Erhält' : balanceCents < 0 ? 'Schuldet' : 'Ausgeglichen',
        amount: formatEuro(Math.abs(balanceCents)),
        colorClass: balanceCents > 0 ? 'text-success-700-300' : balanceCents < 0 ? 'text-error-700-300' : 'text-surface-950-50',
    };
}