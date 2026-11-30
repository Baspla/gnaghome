import { describe, expect, it } from 'bun:test';
import { participantSelection } from '../../../../frontend/src/lib/components/expenses/participant-selection';

describe('expense participant selection', () => {
    const people = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

    it('starts a new transaction with nobody selected', () => {
        expect(participantSelection(people)).toEqual({ a: false, b: false, c: false });
    });

    it('restores saved participants, including zero-cent allocations, when editing', () => {
        const allocations = [{ userId: 'b', amountCents: 0 }, { userId: 'c', amountCents: 200 }];
        expect(participantSelection(people, allocations))
            .toEqual({ a: false, b: true, c: true });
    });
});