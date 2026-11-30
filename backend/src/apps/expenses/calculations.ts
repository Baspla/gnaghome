import { err, ok, type BadRequestError, type Result } from '../../lib/result';

export type WeightedParticipant = { userId: string; weight: number };
export type Allocation = { userId: string; amountCents: number };
export type TransactionKind = 'EXPENSE' | 'INCOME' | 'TRANSFER';
export type UserBalance = { userId: string; balanceCents: number };

const invalid = (): Result<never, BadRequestError> => err({
    status: 400, code: 'BAD_REQUEST', message: 'Ungültiger Betrag oder ungültige Aufteilung.',
});

function validUserId(userId: string): boolean {
    return typeof userId === 'string' && userId.trim().length > 0;
}

function compareIds(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** Largest remainder allocation, breaking ties by user ID, without floating-point arithmetic. */
export function allocateWeightedShares(
    amountCents: number,
    participants: readonly WeightedParticipant[],
): Result<Allocation[], BadRequestError> {
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || participants.length === 0) return invalid();
    const ids = new Set<string>();
    let totalWeight = 0n;
    for (const participant of participants) {
        if (!participant || typeof participant !== 'object' || !validUserId(participant.userId) || ids.has(participant.userId)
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
    return ok(shares.sort((a, b) => compareIds(a.userId, b.userId))
        .map(({ userId, amountCents: share }) => ({ userId, amountCents: share })));
}

/** Positive balances are owed to the user; negative balances are owed by them. */
export function calculateTransactionBalances(
    kind: TransactionKind,
    payerUserId: string,
    amountCents: number,
    allocations: readonly Allocation[],
): Result<UserBalance[], BadRequestError> {
    if (!['EXPENSE', 'INCOME', 'TRANSFER'].includes(kind) || !validUserId(payerUserId)
        || !Number.isSafeInteger(amountCents) || amountCents <= 0 || allocations.length === 0) return invalid();
    const ids = new Set<string>();
    let allocated = 0n;
    for (const allocation of allocations) {
        if (!allocation || typeof allocation !== 'object' || !validUserId(allocation.userId) || ids.has(allocation.userId)
            || !Number.isSafeInteger(allocation.amountCents) || allocation.amountCents < 0) return invalid();
        ids.add(allocation.userId);
        allocated += BigInt(allocation.amountCents);
    }
    if (allocated !== BigInt(amountCents)) return invalid();

    const sign = kind === 'INCOME' ? -1 : 1;
    const balances = new Map<string, number>([[payerUserId, sign * amountCents]]);
    for (const allocation of allocations) {
        balances.set(allocation.userId, (balances.get(allocation.userId) ?? 0) - sign * allocation.amountCents);
    }
    return ok([...balances].sort(([a], [b]) => compareIds(a, b))
        .map(([userId, balanceCents]) => ({ userId, balanceCents: balanceCents === 0 ? 0 : balanceCents })));
}