import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { user } from '../../platform/users/schema';
import { SteamService } from './service';
import { steamAccount } from './schema';

describe('SteamService account linking', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let lookup: ReturnType<typeof mock>;
    let service: SteamService;
    beforeEach(async () => {
        database = await createDatabase(':memory:');
        const now = new Date();
        await database.db.insert(user).values(['one', 'two'].map((id) => ({ id, name: id, email: `${id}@example.test`, createdAt: now, updatedAt: now })));
        lookup = mock(async (id: string) => ({ steamId: id === 'first' ? '76561190000000001' : '76561190000000002', name: id, game: null, gameId: null, state: null }));
        service = new SteamService(database.db, { lookup } as never);
    });
    afterEach(() => database.close());

    it('requires confirmation before replacing an account, then allows a confirmed switch', async () => {
        expect((await service.link('one', 'first')).ok).toBe(true);
        expect(await service.link('one', 'second')).toMatchObject({ ok: false, error: { status: 409 } });
        expect(await service.link('one', 'second', true)).toMatchObject({ ok: true, value: { steamId: '76561190000000002' } });
    });

    it('prevents another user from claiming a linked Steam ID', async () => {
        await service.link('one', 'first');
        expect(await service.link('two', 'first')).toMatchObject({ ok: false, error: { status: 409 } });
        expect(await database.db.select().from(steamAccount)).toHaveLength(1);
    });

    it('returns a provider error without exposing an exception message', async () => {
        lookup.mockImplementation(async () => { throw new Error('private upstream details'); });
        expect(await service.link('one', 'first')).toMatchObject({ ok: false, error: { status: 502 } });
        expect(JSON.stringify(await service.link('one', 'first'))).not.toContain('private upstream details');
    });
    it('reports account collection failures while continuing other accounts', async () => {
        await service.link('one', 'first');
        await service.link('two', 'second');
        lookup.mockImplementation(async (id: string) => {
            if (id === '76561190000000001') throw new Error('secret upstream details');
            return { steamId: id, name: 'second', game: null, gameId: null, state: null };
        });
        const ingestCycle = mock(async () => ({ inserted: 0 }));
        const collector = new SteamService(database.db, { lookup } as never, { ingestCycle } as never);
        const result = await collector.syncLinkedAccounts();
        expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('1') } });
        expect(JSON.stringify(result)).not.toContain('secret upstream details');
        expect(ingestCycle.mock.calls.map((call: any) => call[0].status)).toEqual(['failed', 'complete']);
    });

});
