import { err, ok, type BadRequestError, type Result } from '../../lib/result';
import type { UserBalance } from './calculations';

export const MAX_SETTLEMENT_USERS = 16;

export type SuggestedTransfer = { fromUserId: string; toUserId: string; amountCents: number };
export type SettlementSuggestion = { transfers: SuggestedTransfer[]; residuals: UserBalance[] };

const badRequest = (message: string): Result<never, BadRequestError> => err({ status: 400, code: 'BAD_REQUEST', message });
const compareIds = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Round each balance toward zero, then reduce the larger side to match the
 * smaller one. Partition these balanced amounts into the maximum number of
 * zero-sum groups, minimizing transfers for the selected amounts. Residuals
 * describe the cent-accurate ledger after the suggested transfers.
 */
export function suggestSettlements(balances: readonly UserBalance[]): Result<SettlementSuggestion, BadRequestError> {
    const ids = new Set<string>();
    let total = 0n;
    for (const balance of balances) {
        if (typeof balance.userId !== 'string' || balance.userId.trim().length === 0
            || ids.has(balance.userId) || !Number.isSafeInteger(balance.balanceCents)) {
            return badRequest('Ungültige Salden.');
        }
        ids.add(balance.userId);
        total += BigInt(balance.balanceCents);
    }
    if (total !== 0n) return badRequest('Die Salden müssen sich zu null addieren.');

    const rounded = balances.map(({ userId, balanceCents }) => {
        const cents = BigInt(balanceCents);
        return { userId, cents, euros: cents / 100n };
    });
    rounded.sort((a, b) => compareIds(a.userId, b.userId));
    const difference = rounded.reduce((sum, entry) => sum + entry.euros, 0n);
    let excess = difference < 0n ? -difference : difference;
    for (const entry of rounded) {
        if (excess === 0n) break;
        if ((difference > 0n && entry.euros <= 0n) || (difference < 0n && entry.euros >= 0n)) continue;
        const capacity = entry.euros < 0n ? -entry.euros : entry.euros;
        const reduction = capacity < excess ? capacity : excess;
        entry.euros += difference > 0n ? -reduction : reduction;
        excess -= reduction;
    }

    const active = rounded.filter((entry) => entry.euros !== 0n);
    if (active.length > MAX_SETTLEMENT_USERS) {
        return badRequest(`Für den optimalen Ausgleich sind höchstens ${MAX_SETTLEMENT_USERS} beteiligte Personen möglich.`);
    }
    const size = 1 << active.length;
    const sums = Array<bigint>(size).fill(0n);
    const groups = new Int8Array(size);
    const previous = new Int32Array(size);
    for (let mask = 1; mask < size; mask++) {
        const bit = mask & -mask;
        const index = 31 - Math.clz32(bit);
        sums[mask] = sums[mask ^ bit]! + active[index]!.euros;
        let best = -1;
        for (let i = 0; i < active.length; i++) {
            if (!(mask & (1 << i))) continue;
            const candidate = groups[mask ^ (1 << i)]! + (sums[mask] === 0n ? 1 : 0);
            if (candidate > best) {
                best = candidate;
                previous[mask] = mask ^ (1 << i);
            }
        }
        groups[mask] = best;
    }

    const partitions: number[][] = [];
    let mask = size - 1;
    let partition: number[] = [];
    while (mask) {
        const next = previous[mask]!;
        partition.push(31 - Math.clz32(mask ^ next));
        if (sums[next] === 0n) {
            partitions.push(partition);
            partition = [];
        }
        mask = next;
    }

    const transfers: SuggestedTransfer[] = [];
    for (const indices of partitions) {
        const debtors = indices.map((i) => active[i]!).filter((entry) => entry.euros < 0n)
            .map((entry) => ({ userId: entry.userId, amount: -entry.euros })).sort((a, b) => compareIds(a.userId, b.userId));
        const creditors = indices.map((i) => active[i]!).filter((entry) => entry.euros > 0n)
            .map((entry) => ({ userId: entry.userId, amount: entry.euros })).sort((a, b) => compareIds(a.userId, b.userId));
        let debtor = 0;
        let creditor = 0;
        while (debtor < debtors.length && creditor < creditors.length) {
            const from = debtors[debtor]!;
            const to = creditors[creditor]!;
            const amount = from.amount < to.amount ? from.amount : to.amount;
            const cents = amount * 100n;
            if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return badRequest('Der Ausgleichsbetrag ist zu groß.');
            transfers.push({ fromUserId: from.userId, toUserId: to.userId, amountCents: Number(cents) });
            from.amount -= amount;
            to.amount -= amount;
            if (from.amount === 0n) debtor++;
            if (to.amount === 0n) creditor++;
        }
    }
    transfers.sort((a, b) => compareIds(a.fromUserId, b.fromUserId) || compareIds(a.toUserId, b.toUserId));
    return ok({
        transfers,
        residuals: rounded.map(({ userId, cents, euros }) => ({ userId, balanceCents: Number(cents - euros * 100n) })),
    });
}