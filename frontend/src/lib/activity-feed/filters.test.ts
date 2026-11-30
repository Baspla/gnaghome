import { describe, expect, test } from 'bun:test';
import { defaultActivityFeedFilterState, filterActivities, isActivityVisible } from './filters';

describe('filterActivities', () => {
    test('categorizes expense activities independently of the catch-all filter', () => {
        expect(isActivityVisible('expenses.transaction.created', { expenses: false, other: true })).toBe(false);
        expect(isActivityVisible('expenses.transaction.created', { expenses: true, other: false })).toBe(true);
    });
    test('shows own activities by default', () => {
        const activities = [
            { type: 'crewnow.image_posted', actor: { id: 'current-user' } },
        ];

        expect(filterActivities(activities, defaultActivityFeedFilterState(), 'current-user')).toEqual(activities);
    });

    test('hides only activities originated by the current user when disabled', () => {
        const activities = [
            { id: 'own', type: 'crewnow.image_posted', actor: { id: 'current-user' } },
            { id: 'other', type: 'crewnow.image_posted', actor: { id: 'other-user' } },
            { id: 'no-actor', type: 'profile.birthday', actor: null },
        ];
        const filters = { ...defaultActivityFeedFilterState(), showOwnActivities: false };

        expect(filterActivities(activities, filters, 'current-user').map(({ id }) => id)).toEqual(['other', 'no-actor']);
    });
});