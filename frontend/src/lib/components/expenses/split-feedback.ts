import { allocateWeightedShares, type WeightedParticipant } from '../../../../../backend/src/apps/expenses/calculations';
import { parseEuroCents } from './money';

/** Positive is still unassigned; negative is assigned in excess. */
export function customSplitDifference(amountCents: number | null, selectedIds: readonly string[], inputs: Readonly<Record<string, string>>): number | null {
    if (amountCents === null || !Number.isSafeInteger(amountCents) || amountCents <= 0) return null;
    let assigned = 0n;
    for (const id of selectedIds) {
        const raw = inputs[id]?.trim() ?? '';
        if (!raw) continue;
        const cents = parseEuroCents(raw);
        if (cents === null) return null;
        assigned += BigInt(cents);
        if (assigned > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    }
    const difference = BigInt(amountCents) - assigned;
    if (difference < BigInt(Number.MIN_SAFE_INTEGER) || difference > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(difference);
}

export function weightedSplitPreview(amountCents: number | null, participants: readonly WeightedParticipant[]): Record<string, number> | null {
    if (amountCents === null) return null;
    const result = allocateWeightedShares(amountCents, participants);
    return result.ok ? Object.fromEntries(result.value.map(({ userId, amountCents: amount }) => [userId, amount])) : null;
}