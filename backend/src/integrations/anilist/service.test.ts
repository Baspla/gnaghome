import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../../db/connection';
import { ok } from '../../lib/result';
import { user } from '../../platform/users/schema';
import { AniListService, buildAniListWebhookPayloads, type AniListFeedItem, type AniListProvider } from './service';
import { anilistAccount, anilistActivity, anilistUserStatusStatistic } from './schema';
import type { BroadcastPublisher } from '../../platform/realtime/service';

const linkedAt = new Date('2026-02-01T12:00:00.000Z');

function feedItem(overrides: Partial<AniListFeedItem> = {}): AniListFeedItem {
    const data: AniListFeedItem['data'] = {
        activityId: 1,
        activityUrl: null,
        mediaUrl: null,
        status: 'watched',
        progress: 'episode 17 - 19',
        mediaId: 1,
        mediaType: 'ANIME',
        titleEnglish: 'WITCH WATCH',
        titleRomaji: null,
        ...overrides.data,
    };
    return {
        id: 'activity-1',
        type: 'anilist.list_activity',
        actor: { id: 'user-1', name: 'Baspla', image: null },
        subject: null,
        target: { type: 'anilist.activity', id: '1' },
        discussionId: null,
        commentCount: 0,
        reactionCount: 0,
        occurredAt: linkedAt.toISOString(),
        ...overrides,
        data,
    };
}

describe('AniList webhook payload formatting', () => {
    it('uses the AniList username instead of the local feed actor name', () => {
        const payloads = buildAniListWebhookPayloads([{
            activity: feedItem({ actor: { id: 'user-1', name: 'Local User', image: null } }),
            anilistUsername: 'AniListUser',
        }]);

        expect(payloads[0]?.embeds?.[0]?.description).toContain('• AniListUser watched episode 17 - 19 of WITCH WATCH');
        expect(payloads[0]?.embeds?.[0]?.description).not.toContain('Local User');
    });

    it('includes the status when AniList provides no progress', () => {
        const payloads = buildAniListWebhookPayloads([{
            activity: feedItem({
                data: { ...feedItem().data, status: 'plans to watch', progress: null },
            }),
            anilistUsername: 'AniListUser',
        }]);

        expect(payloads[0]?.embeds?.[0]?.description).toContain('• AniListUser plans to watch WITCH WATCH');
    });

    it('includes manga chapter progress in the webhook activity line', () => {
        const payloads = buildAniListWebhookPayloads([{
            activity: feedItem({
                actor: { id: 'user-1', name: 'Kevin Binder', image: null },
                data: {
                    ...feedItem().data,
                    status: 'read',
                    progress: 'chapter 41',
                    mediaType: 'MANGA',
                    titleEnglish: 'Isekai Saikouhou no Guild Rider: Guild Saijaku no Boku Dakedo, Zenin no Ai ga Omokute Guild wo Yameraremasen.',
                },
            }),
            anilistUsername: 'AniListUser',
        }]);
        const description = payloads[0]?.embeds?.[0]?.description ?? '';

        expect(description).toContain('• AniListUser read chapter 41 of Isekai Saikouhou no Guild Rider: Guild Saijaku no Boku Dakedo, Zenin no Ai ga O…');
    });

    it('ellipsizes long media titles without truncating status or episode progress', () => {
        const payloads = buildAniListWebhookPayloads([{
            activity: feedItem({
                data: {
                    ...feedItem().data,
                    titleEnglish: 'W'.repeat(100),
                    status: 'watched recently',
                    progress: 'episode 17 - 19',
                },
            }),
            anilistUsername: 'AniListUser',
        }]);
        const description = payloads[0]?.embeds?.[0]?.description ?? '';

        expect(description).toContain(`watched recently episode 17 - 19 of ${'W'.repeat(79)}…`);
        expect(description).not.toContain('W'.repeat(80));
    });

    it('splits full activity lines into multiple webhook messages instead of clipping them', () => {
        const progress = 'episode 17 - 19 '.repeat(300).trim();
        const activities = [1, 2, 3].map((activityId) => ({
            activity: feedItem({
                id: `activity-${activityId}`,
                data: { ...feedItem().data, activityId, progress },
            }),
            anilistUsername: 'AniListUser',
        }));

        const payloads = buildAniListWebhookPayloads(activities);
        const descriptions = payloads.map((payload) => payload.embeds?.[0]?.description ?? '');
        const expectedLines = activities.map(({ activity, anilistUsername }) => `• ${anilistUsername} ${activity.data.status} ${activity.data.progress} of ${activity.data.titleEnglish}`);

        expect(payloads.length).toBeGreaterThan(1);
        const normalizeSpacing = (value: string) => value.replace(/\s+/g, ' ').trim();
        expect(normalizeSpacing(descriptions.join(' '))).toBe(normalizeSpacing(expectedLines.join(' ')));
        expect(descriptions.every((description) => description.length <= 4_096)).toBe(true);
    });
});

function provider(overrides: Partial<AniListProvider> = {}): AniListProvider {
    return {
        lookupUser: async (username) => ({ id: username === 'Other' ? 84 : 42, name: username, siteUrl: `https://anilist.co/user/${username}` }),
        getUserById: async (id) => ({ id, name: id === 84 ? 'Other' : 'Alice', siteUrl: `https://anilist.co/user/${id}` }),
        getActivityPage: async () => ({ activities: [], hasNextPage: false }),
        getStatistics: async () => [],
        ...overrides,
    };
}

describe('AniListService', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let broadcasts: ReturnType<typeof mock>;
    let webhookTrigger: ReturnType<typeof mock>;
    let service: AniListService;

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        await database.db.insert(user).values({
            id: 'user-1', name: 'Gnaghome User', email: 'user@example.test', createdAt: linkedAt, updatedAt: linkedAt,
        });
        broadcasts = mock(async () => ok(null));
        webhookTrigger = mock(async () => ok({ triggered: false }));
        service = new AniListService(database.db, provider(), broadcasts as unknown as BroadcastPublisher, () => new Date(linkedAt), {
            trigger: webhookTrigger,
        } as never);
    });

    afterEach(() => database.close());

    it('links by AniList ID and updates same-account renamed metadata without resetting sync/cache state', async () => {
        expect(await service.linkAccount('user-1', 'Alice')).toMatchObject({ ok: true, value: { anilistUserId: 42, username: 'Alice' } });
        await database.db.update(anilistAccount).set({ activityWatermarkAt: 100 }).where(eq(anilistAccount.userId, 'user-1'));
        await database.db.insert(anilistActivity).values({
            id: 'anilist:42:9', userId: 'user-1', anilistUserId: 42, anilistActivityId: 9,
            activityType: 'ListActivity', occurredAt: new Date(linkedAt.getTime() + 1_000), siteUrl: null,
            mediaId: null, mediaSiteUrl: null, mediaType: null, mediaTitleEnglish: null, mediaTitleRomaji: null, status: 'completed', progress: null,
            createdAt: linkedAt,
        });

        expect(await service.linkAccount('user-1', 'Alice-Renamed')).toMatchObject({ ok: true, value: { anilistUserId: 42, username: 'Alice-Renamed' } });
        const [account] = await database.db.select().from(anilistAccount);
        expect(account).toMatchObject({ activityWatermarkAt: 100, username: 'Alice-Renamed' });
        expect(await database.db.select().from(anilistActivity)).toHaveLength(1);
    });

    it('requires confirmation before switching accounts and retains the previous account cache', async () => {
        await service.linkAccount('user-1', 'Alice');
        await database.db.insert(anilistActivity).values({
            id: 'anilist:42:9', userId: 'user-1', anilistUserId: 42, anilistActivityId: 9,
            activityType: 'ListActivity', occurredAt: linkedAt, siteUrl: null,
            mediaId: null, mediaSiteUrl: null, mediaType: null, mediaTitleEnglish: null, mediaTitleRomaji: null, status: null, progress: null,
            createdAt: linkedAt,
        });

        expect(await service.linkAccount('user-1', 'Other')).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
        expect(await service.linkAccount('user-1', 'Other', true)).toMatchObject({ ok: true, value: { anilistUserId: 84, username: 'Other' } });
        const [account] = await database.db.select().from(anilistAccount);
        expect(account).toMatchObject({ anilistUserId: 84, activityStartAt: linkedAt, activityWatermarkAt: Math.floor(linkedAt.getTime() / 1_000) });
        expect(await database.db.select().from(anilistActivity)).toMatchObject([{ anilistUserId: 42 }]);
        expect(await service.getProfileStatistics('user-1')).toMatchObject({ ok: true, value: { connected: true, statistics: [] } });
        expect(await service.listFeedActivities({ limit: 10 })).toMatchObject({ ok: true, value: { items: [], hasMore: false } });
    });

    it('rejects claiming an AniList account already linked to another local user', async () => {
        await database.db.insert(user).values({ id: 'user-2', name: 'Second', email: 'second@example.test', createdAt: linkedAt, updatedAt: linkedAt });
        expect(await service.linkAccount('user-1', 'Alice')).toMatchObject({ ok: true });
        expect(await service.linkAccount('user-2', 'Alice')).toMatchObject({ ok: false, error: { status: 409 } });
    });

    it('unlinks without deleting cache, hides disconnected stats/feed data, and expires cache after 90 days', async () => {
        await service.linkAccount('user-1', 'Alice');
        await database.db.insert(anilistActivity).values({
            id: 'anilist:42:9', userId: 'user-1', anilistUserId: 42, anilistActivityId: 9,
            activityType: 'ListActivity', occurredAt: linkedAt, siteUrl: null,
            mediaId: null, mediaSiteUrl: null, mediaType: null, mediaTitleEnglish: null, mediaTitleRomaji: null, status: null, progress: null,
            createdAt: linkedAt,
        });
        await database.db.insert(anilistUserStatusStatistic).values({
            userId: 'user-1', anilistUserId: 42, mediaType: 'ANIME', status: 'COMPLETED', count: 2,
            meanScore: 8, minutesWatched: 100, chaptersRead: null, fetchedAt: linkedAt,
        });

        expect(await service.unlinkAccount('user-1')).toMatchObject({ ok: true });
        expect(await database.db.select().from(anilistActivity)).toHaveLength(1);
        expect(await database.db.select().from(anilistUserStatusStatistic)).toHaveLength(1);
        expect(await service.getProfileStatistics('user-1')).toMatchObject({ ok: true, value: { connected: false, statistics: [] } });
        expect(await service.listFeedActivities({ limit: 10 })).toMatchObject({ ok: true, value: { items: [], hasMore: false } });

        const cleanup = await service.cleanupExpiredCache(new Date(linkedAt.getTime() + 90 * 24 * 60 * 60 * 1_000 + 2_000));
        expect(cleanup).toMatchObject({ ok: true, value: { activities: 1, statistics: 1 } });
        expect(await database.db.select().from(anilistActivity)).toHaveLength(0);
        expect(await database.db.select().from(anilistUserStatusStatistic)).toHaveLength(0);
    });

    it('fetches every activity page before advancing the watermark and publishes thin feed and stats invalidations', async () => {
        const getActivityPage = mock(async (id: number, _greater: number, page: number) => ({
            activities: [{
                id: page,
                userId: id,
                createdAt: Math.floor(linkedAt.getTime() / 1_000) + page * 10,
                siteUrl: `https://anilist.co/activity/${page}`,
                status: page === 1 ? 'watched' : 'completed',
                progress: page === 1 ? 'episode 17 - 19' : '3',
                media: {
                    id: page + 10,
                    type: page === 1 ? 'ANIME' as const : 'MANGA' as const,
                    siteUrl: `https://anilist.co/${page === 1 ? 'anime' : 'manga'}/${page + 10}`,
                    title: { english: page === 1 ? 'WITCH WATCH' : 'Manga Title', romaji: 'Romaji' },
                },
            }],
            hasNextPage: page === 1,
        }));
        const getStatistics = mock(async () => [{ mediaType: 'ANIME' as const, status: 'COMPLETED', count: 4, meanScore: 8, minutesWatched: 50, chaptersRead: null }]);
        await database.db.insert(user).values({ id: 'user-2', name: 'Second User', email: 'second@example.test', createdAt: linkedAt, updatedAt: linkedAt });
        service = new AniListService(database.db, provider({ getActivityPage, getStatistics }), broadcasts as unknown as BroadcastPublisher, () => new Date(linkedAt), {
            trigger: webhookTrigger,
        } as never);
        await service.linkAccount('user-1', 'Alice');
        await service.linkAccount('user-2', 'Other');
        broadcasts.mockClear();

        expect(await service.syncLinkedAccounts()).toMatchObject({ ok: true, value: { accountsSynced: 2, activitiesAdded: 4 } });
        expect(getActivityPage.mock.calls.map(([, , page]) => page)).toEqual([1, 2, 1, 2]);
        const [account] = await database.db.select().from(anilistAccount).where(eq(anilistAccount.userId, 'user-1'));
        expect(account?.activityWatermarkAt).toBe(Math.floor(linkedAt.getTime() / 1_000) + 20);
        expect(await database.db.select().from(anilistActivity)).toHaveLength(4);
        expect(await database.db.select().from(anilistActivity)).toEqual(expect.arrayContaining([
            expect.objectContaining({ mediaSiteUrl: 'https://anilist.co/anime/11' }),
            expect.objectContaining({ mediaSiteUrl: 'https://anilist.co/manga/12' }),
        ]));
        const feed = await service.listFeedActivities({ limit: 10 });
        expect(feed).toMatchObject({ ok: true });
        if (feed.ok) {
            expect(feed.value.items[0]?.data).toMatchObject({
                activityUrl: 'https://anilist.co/activity/2',
                mediaUrl: 'https://anilist.co/manga/12',
            });
        }
        expect(await database.db.select().from(anilistUserStatusStatistic)).toEqual(expect.arrayContaining([
            expect.objectContaining({ userId: 'user-1', count: 4, status: 'COMPLETED' }),
            expect.objectContaining({ userId: 'user-2', count: 4, status: 'COMPLETED' }),
        ]));
        expect(webhookTrigger).toHaveBeenCalledTimes(1);
        expect(webhookTrigger.mock.calls[0]?.[0]).toBe('anilist.activity-update');
        expect(webhookTrigger.mock.calls[0]?.[1]).toMatchObject({ embeds: [{ title: 'Neue AniList-Aktivitäten' }] });
        const webhookDescription = JSON.stringify(webhookTrigger.mock.calls[0]?.[1]);
        expect(webhookDescription).toContain('Alice watched episode 17 - 19 of WITCH WATCH');
        expect(webhookDescription).toContain('Alice completed 3 of Manga Title');
        expect(webhookDescription).toContain('Other watched episode 17 - 19 of WITCH WATCH');
        expect(webhookDescription).toContain('Other completed 3 of Manga Title');
        expect(webhookDescription).not.toContain('Gnaghome User');
        expect(webhookDescription).not.toContain('Second User');
        expect(webhookDescription).not.toContain('– WITCH WATCH');
        const events = broadcasts.mock.calls.map(([channels, event]) => ({ channels, event }));
        expect(events).toContainEqual(expect.objectContaining({ channels: ['public'], event: expect.objectContaining({ type: 'activity-feed.changed', entityId: 'activity-feed' }) }));
        expect(events).toContainEqual(expect.objectContaining({ channels: ['public'], event: expect.objectContaining({ type: 'anilist.user-stats.changed', entityId: 'user-1' }) }));
    });

    it('does not expose cached activity from before the current account link time', async () => {
        await service.linkAccount('user-1', 'Alice');
        const beforeLink = new Date(linkedAt.getTime() - 10_000);
        await database.db.insert(anilistActivity).values({
            id: 'anilist:42:before', userId: 'user-1', anilistUserId: 42, anilistActivityId: 7,
            activityType: 'ListActivity', occurredAt: beforeLink, siteUrl: null,
            mediaId: null, mediaSiteUrl: null, mediaType: null, mediaTitleEnglish: null, mediaTitleRomaji: null, status: null, progress: null,
            createdAt: linkedAt,
        });

        expect(await service.listFeedActivities({ limit: 10 })).toMatchObject({ ok: true, value: { items: [], hasMore: false } });
    });

    it('does not advance activity watermark when provider pagination fails before catch-up completes', async () => {
        const getActivityPage = mock(async (_id: number, _greater: number, page: number) => {
            if (page === 2) throw new Error('provider timeout');
            return { activities: [], hasNextPage: true };
        });
        service = new AniListService(database.db, provider({ getActivityPage }), broadcasts as unknown as BroadcastPublisher, () => new Date(linkedAt), {
            trigger: webhookTrigger,
        } as never);
        await service.linkAccount('user-1', 'Alice');
        const [before] = await database.db.select().from(anilistAccount);

        expect(await service.syncLinkedAccounts()).toMatchObject({ ok: false, error: { status: 500 } });
        const [after] = await database.db.select().from(anilistAccount);
        expect(after?.activityWatermarkAt).toBe(before?.activityWatermarkAt);
        expect(after?.lastActivitySyncAt).toBeNull();
    });

    it('keeps old-account cached activity hidden when the user links another account', async () => {
        await service.linkAccount('user-1', 'Alice');
        await database.db.insert(anilistActivity).values({
            id: 'anilist:user-1:9', userId: 'user-1', anilistUserId: 42, anilistActivityId: 9,
            activityType: 'ListActivity', occurredAt: new Date(linkedAt.getTime() + 1_000), siteUrl: null,
            mediaId: null, mediaSiteUrl: null, mediaType: null, mediaTitleEnglish: null, mediaTitleRomaji: null, status: null, progress: null,
            createdAt: linkedAt,
        });
        expect(await service.linkAccount('user-1', 'Other', true)).toMatchObject({ ok: true });
        expect(await service.listFeedActivities({ limit: 10 })).toMatchObject({ ok: true, value: { items: [], hasMore: false } });
        expect(await database.db.select().from(anilistActivity)).toHaveLength(1);
    });
});