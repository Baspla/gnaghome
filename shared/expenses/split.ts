export type WeightedParticipant = { userId: string; weight: number };
export type Allocation = { userId: string; amountCents: number };
export type TransactionKind = 'EXPENSE' | 'INCOME' | 'TRANSFER';

type SplitResult =
    | { ok: true; value: Allocation[] }
    | { ok: false; error: { status: 400; code: 'BAD_REQUEST'; message: string } };

const invalid = (): SplitResult => ({
    ok: false,
    error: { status: 400, code: 'BAD_REQUEST', message: 'Ungültiger Betrag oder ungültige Aufteilung.' },
});

const compareIds = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Largest remainder allocation, breaking ties by user ID, without floating-point arithmetic. */
export function allocateWeightedShares(amountCents: number, participants: readonly WeightedParticipant[]): SplitResult {
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || participants.length === 0) return invalid();
    const ids = new Set<string>();
    let totalWeight = 0n;
    for (const participant of participants) {
        if (!participant || typeof participant !== 'object' || typeof participant.userId !== 'string'
            || participant.userId.trim().length === 0 || ids.has(participant.userId)
            || !Number.isSafeInteger(participant.weight) || participant.weight <= 0) return invalid();
        ids.add(participant.userId);
        totalWeight += BigInt(participant.weight);
    }

    const shares = participants.map(({ userId, weight }) => {
        const numerator = BigInt(amountCents) * BigInt(weight);
        return { userId, amountCents: Number(numerator / totalWeight), remainder: numerator % totalWeight };
    });
    let remaining = amountCents - shares.reduce((sum, share) => sum + share.amountCents, 0);
    shares.sort((a, b) => a.remainder === b.remainder
        ? compareIds(a.userId, b.userId)
        : a.remainder > b.remainder ? -1 : 1);
    for (const share of shares) {
        if (remaining === 0) break;
        share.amountCents++;
        remaining--;
    }
    return { ok: true, value: shares.sort((a, b) => compareIds(a.userId, b.userId))
        .map(({ userId, amountCents: share }) => ({ userId, amountCents: share })) };
}