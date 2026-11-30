import type { Allocation, TransactionKind } from '../../../../../backend/src/apps/expenses/calculations';

export function participantSummary(kind: TransactionKind, allocations: Allocation[]): {
    preposition: 'für' | 'an';
    recipient: string;
} {
    const recipient = allocations.length === 1 ? allocations[0]!.userId : `${allocations.length} Personen`;
    return {
        preposition: kind === 'TRANSFER' ? 'an' : 'für',
        recipient,
    };
}