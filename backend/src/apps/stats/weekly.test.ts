import { expect, it } from 'bun:test';
import { dailyTotals } from './weekly';
it('splits sessions at local midnight including the DST transition', () => {
    const result = dailyTotals([{ kind: 'game', start: Date.parse('2026-03-28T22:55:00Z'), end: Date.parse('2026-03-28T23:05:00Z') }], '2026-03-23', 'Europe/Berlin');
    expect(result).toHaveLength(7);
    expect(result[5]).toMatchObject({ date: '2026-03-28', gameMinutes: 5 });
    expect(result[6]).toMatchObject({ date: '2026-03-29', gameMinutes: 5, voiceMinutes: 0 });
});
