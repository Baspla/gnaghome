/** Example data only. This is not persisted and is not the group's real ledger. */
export const exampleLedger = {
    users: [
        { id: 'a', name: 'Alex' },
        { id: 'b', name: 'Kim' },
        { id: 'c', name: 'Sam' },
    ],
    transactions: [{
        id: 'example-1', title: 'Gemeinsames Abendessen', kind: 'EXPENSE' as const,
        payerId: 'b', amountCents: 3500, date: '2026-11-28',
        allocations: [
            { userId: 'a', amountCents: 1420 },
            { userId: 'b', amountCents: 1380 },
            { userId: 'c', amountCents: 700 },
        ],
    }],
    balances: [
        { userId: 'a', balanceCents: -1420 },
        { userId: 'b', balanceCents: 2120 },
        { userId: 'c', balanceCents: -700 },
    ],
    suggestions: [
        { fromUserId: 'a', toUserId: 'b', amountCents: 1400 },
        { fromUserId: 'c', toUserId: 'b', amountCents: 700 },
    ],
};