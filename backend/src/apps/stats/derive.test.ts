import { describe, expect, it } from 'bun:test';
import { deriveSessions } from './derive';

describe('activity sessions', () => {
    it('merges consecutive observations and duplicate provider reports and finds overlapping users', () => {
        const rows = [
            { userId: 'a', userName: 'Ada', kind: 'game', cycleAt: 0, data: '{"name":"Game"}' },
            { userId: 'a', userName: 'Ada', kind: 'game', cycleAt: 0, data: '{"name":"game"}' },
            { userId: 'a', userName: 'Ada', kind: 'game', cycleAt: 300000, data: '{"name":"Game"}' },
            { userId: 'b', userName: 'Ben', kind: 'game', cycleAt: 300000, data: '{"name":"Game"}' },
        ];
        const result = deriveSessions(rows);
        expect(result).toHaveLength(2);
        expect(result.find(s => s.userId === 'a')).toMatchObject({ start: 0, end: 600000, users: [{ id: 'b', name: 'Ben', image: null }] });
    });
    it('does not bridge a missing cycle or different voice channels', () => {
        const rows = [0, 600000].map(cycleAt => ({ userId: 'a', userName: 'Ada', kind: 'voice', cycleAt, data: '{"serverId":"1","channelId":"2","channelName":"Lobby"}' }));
        expect(deriveSessions(rows)).toHaveLength(2);
    });
    it('includes historical voice channels by server and name while keeping ID-based channels separate', () => {
        const voice = (userId: string, serverId: string, channelName: string, cycleAt: number, channelId?: string) => ({
            userId, userName: userId, kind: 'voice', cycleAt,
            data: JSON.stringify({ serverId, channelName, ...(channelId === undefined ? {} : { channelId }) }),
        });
        const sessions = deriveSessions([
            voice('a', 'server', 'Lobby', 0),
            voice('a', 'server', 'Lobby', 300000),
            voice('b', 'server', 'Lobby', 300000),
            voice('c', 'other', 'Lobby', 300000),
            voice('d', 'server', 'Lobby', 300000, 'lobby'),
            voice('e', 'server', 'Lobby', 300000, 'different'),
        ]);
        expect(sessions).toHaveLength(5);
        expect(sessions.find(s => s.userId === 'a')).toMatchObject({
            start: 0, end: 600000, users: [{ id: 'b', name: 'b', image: null }],
        });
        expect(sessions.find(s => s.userId === 'b')?.users.map(user => user.id)).toEqual(['a']);
        expect(sessions.find(s => s.userId === 'c')?.users).toEqual([]);
        expect(sessions.find(s => s.userId === 'd')?.users).toEqual([]);
    });
});
