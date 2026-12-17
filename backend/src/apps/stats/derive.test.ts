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
});
