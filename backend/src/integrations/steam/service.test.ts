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

    it('imports a Steam ID without looking up the provider and rejects duplicates', async () => {
        expect((await service.linkId('one', '76561198066260876')).ok).toBe(true);
        expect(await service.linkId('two', '76561198066260876')).toMatchObject({ ok: false, error: { status: 409 } });
        expect(lookup).not.toHaveBeenCalled();
    });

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
});
