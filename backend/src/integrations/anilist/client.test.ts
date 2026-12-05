import { describe, expect, it, mock } from 'bun:test';
import { AniListClient, type AniListFetch } from './client';

function response(body: unknown, status = 200, headers?: HeadersInit): Response {
    return new Response(JSON.stringify(body), { status, headers });
}

describe('AniListClient', () => {
    it('resolves a username to numeric identity and current profile metadata', async () => {
        const fetcher = mock(async (_input: string | URL | Request, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body)) as { query: string; variables: { name: string } };
            expect(body.query).toContain('User(name: $name)');
            expect(body.variables.name).toBe('Alice');
            return response({ data: { User: { id: 42, name: 'Alice', siteUrl: 'https://anilist.co/user/42' } } });
        });
        const client = new AniListClient(fetcher as AniListFetch, { minimumIntervalMs: 0 });

        await expect(client.lookupUser(' Alice ')).resolves.toEqual({
            id: 42,
            name: 'Alice',
            siteUrl: 'https://anilist.co/user/42',
        });
        expect(fetcher).toHaveBeenCalledTimes(1);
    });

    it('requests only list activities with the selected title fields and validates provider responses', async () => {
        const fetcher = mock(async (_input: string | URL | Request, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
            expect(body.query).toContain('type: MEDIA_LIST');
            expect(body.query).toContain('userId_in: $userIds');
            expect(body.query).toContain('english');
            expect(body.query).toContain('romaji');
            expect(body.query).toContain('siteUrl');
            expect(body.query).not.toContain('userPreferred');
            expect(body.query).not.toContain('TextActivity');
            expect(body.query).not.toContain('MessageActivity');
            expect(body.variables).toMatchObject({ userIds: [42], page: 2, perPage: 50, createdAtGreater: 100 });
            return response({ data: { Page: {
                pageInfo: { hasNextPage: false },
                activities: [{
                    __typename: 'ListActivity',
                    id: 9001,
                    userId: 42,
                    createdAt: 101,
                    siteUrl: 'https://anilist.co/activity/9001',
                    status: 'completed',
                    progress: null,
                    media: { id: 15, type: 'ANIME', siteUrl: 'https://anilist.co/anime/15', title: { english: 'Title', romaji: 'Romaji' } },
                }],
            } } });
        });
        const client = new AniListClient(fetcher as AniListFetch, { minimumIntervalMs: 0 });

        await expect(client.getActivityPage(42, 100, 2)).resolves.toEqual({
            activities: [{
                id: 9001,
                userId: 42,
                createdAt: 101,
                siteUrl: 'https://anilist.co/activity/9001',
                status: 'completed',
                progress: null,
                media: { id: 15, type: 'ANIME', siteUrl: 'https://anilist.co/anime/15', title: { english: 'Title', romaji: 'Romaji' } },
            }],
            hasNextPage: false,
        });
    });

    it('queries only selected anime and manga status statistic fields and rejects malformed payloads', async () => {
        const fetcher = mock(async (_input: string | URL | Request, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body)) as { query: string };
            expect(body.query).toContain('meanScore');
            expect(body.query).toContain('minutesWatched');
            expect(body.query).toContain('chaptersRead');
            expect(body.query).not.toContain('mediaIds');
            return response({ data: { User: {
                statistics: {
                    anime: { statuses: [{ status: 'COMPLETED', count: 3, meanScore: 8.5, minutesWatched: 120, chaptersRead: null }] },
                    manga: { statuses: [{ status: 'CURRENT', count: 2, meanScore: 7, minutesWatched: null, chaptersRead: 40 }] },
                },
            } } });
        });
        const client = new AniListClient(fetcher as AniListFetch, { minimumIntervalMs: 0 });

        await expect(client.getStatistics(42)).resolves.toEqual([
            { mediaType: 'ANIME', status: 'COMPLETED', count: 3, meanScore: 8.5, minutesWatched: 120, chaptersRead: null },
            { mediaType: 'MANGA', status: 'CURRENT', count: 2, meanScore: 7, minutesWatched: null, chaptersRead: 40 },
        ]);
        await expect(new AniListClient(async () => response({ data: { User: { id: 'not-an-int' } } }), { minimumIntervalMs: 0 }).lookupUser('x'))
            .rejects.toThrow('invalid response');
    });

    it('honors Retry-After for rate limits and rejects GraphQL errors', async () => {
        const sleeps: number[] = [];
        let requests = 0;
        const fetcher: AniListFetch = async () => {
            requests++;
            if (requests === 1) return response({ errors: [{ message: 'rate limited' }] }, 429, { 'Retry-After': '3' });
            return response({ data: { User: null } });
        };
        const client = new AniListClient(fetcher, {
            minimumIntervalMs: 0,
            sleep: async (milliseconds) => { sleeps.push(milliseconds); },
        });

        await expect(client.lookupUser('missing')).resolves.toBeNull();
        expect(requests).toBe(2);
        expect(sleeps).toContain(3_000);

        const failing = new AniListClient(async () => response({ errors: [{ message: 'query failed' }] }), { minimumIntervalMs: 0 });
        await expect(failing.lookupUser('x')).rejects.toThrow('AniList request failed');
    });
});