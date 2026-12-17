import { expect, it } from 'bun:test';
import { currentGroups } from './current';
it('groups the latest observations by game and channel without duplicating people across providers', () => {
    const rows = [
        { userId: 'a', userName: 'Ada', kind: 'game', cycleAt: 0, data: '{"name":"Game"}' },
        { userId: 'a', userName: 'Ada', kind: 'game', cycleAt: 0, data: '{"name":"game"}' },
        { userId: 'b', userName: 'Ben', kind: 'game', cycleAt: 0, data: '{"name":"Game"}' },
    ];
    expect(currentGroups(rows).playing).toEqual([{ title: 'Game', users: [{ id: 'a', name: 'Ada', image: null }, { id: 'b', name: 'Ben', image: null }] }]);
});
