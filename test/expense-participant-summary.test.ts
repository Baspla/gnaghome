import { describe, expect, it } from 'bun:test';
import { participantSummary } from '../frontend/src/lib/components/expenses/participant-summary';

describe('expense participant summary', () => {
    it('uses the transfer recipient wording for expense summaries', () => {
        const allocations = [{ userId: 'a', amountCents: 501 }, { userId: 'b', amountCents: 500 }];
        expect(participantSummary('EXPENSE', allocations)).toEqual({ preposition: 'für', recipient: '2 Personen' });
        expect(participantSummary('INCOME', [{ userId: 'a', amountCents: 1001 }])).toEqual({ preposition: 'für', recipient: 'a' });
        expect(participantSummary('TRANSFER', [{ userId: 'b', amountCents: 1001 }])).toEqual({ preposition: 'an', recipient: 'b' });
    });
});