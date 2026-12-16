import { describe, expect, it, mock } from 'bun:test';
import { SteamClient } from './client';

describe('SteamClient', () => {
    it('resolves vanity names and fetches public player presence', async () => {
        const fetcher = mock(async (input: string | URL | Request) => {
            const url = new URL(input.toString());
            if (url.pathname.endsWith('ResolveVanityURL/v0001/')) return Response.json({ response: { success: 1, steamid: '7656119' } });
            return Response.json({ response: { players: [{ steamid: '7656119', personaname: 'Ada', gameid: '10', gameextrainfo: 'Game' }] } });
        });
        const client = new SteamClient('test-key', fetcher);
        expect(await client.lookup('ada')).toMatchObject({ steamId: '7656119', name: 'Ada', game: 'Game', gameId: '10' });
        expect(fetcher).toHaveBeenCalledTimes(2);
    });
});
