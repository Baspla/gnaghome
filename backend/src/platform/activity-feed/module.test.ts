import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { Elysia } from 'elysia';
import { createDatabase } from '../../db/connection';
import { err, ok } from '../../lib/result';
import { user } from '../users/schema';
import { createAuthMiddleware } from '../auth';
import type { UserService } from '../users/service';
import { ActivityFeedService } from './service';
import { createActivityFeedModule } from './module';
import type { CrewNowService } from '../../apps/crewnow/service';
import type { CallItService } from '../../apps/callit/service';
import { DiscussionsService } from '../discussions/service';
import { ReactionsService } from '../reactions/service';
import type { AniListService } from '../../integrations/anilist/service';

describe('activity feed HTTP module', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let service: ActivityFeedService;
    let session: { user: { id: string; createdAt: Date; updatedAt: Date; name: string; email: string; emailVerified: boolean; groups: string; image: string | null }; session: { id: string } } | null;
    let canViewUser: (viewerId: string, targetUserId: string) => boolean;
    let currentPostTags = [{ id: 'tag-1', name: 'Tag One', image: null }];
    let postExists = true;
    let predictionExists = true;
    let discussions: DiscussionsService;
    let reactions: ReactionsService;
    let discussionId = '';
    let anilistEnabled = false;
    let anilistItems: Array<{
        id: string;
        type: 'anilist.list_activity';
        actor: { id: string; name: string; image: string | null };
        subject: null;
        target: { type: 'anilist.activity'; id: string };
        discussionId: null;
        commentCount: 0;
        reactionCount: 0;
        data: { activityId: number; activityUrl: string | null; mediaUrl: string | null; status: string | null; progress: string | null; mediaId: number | null; mediaType: 'ANIME' | 'MANGA' | null; titleEnglish: string | null; titleRomaji: string | null };
        occurredAt: string;
    }>;

    const getUserAsUser: UserService['getUserAsUser'] = async (viewerId, targetUserId) => {
        if (!canViewUser(viewerId, targetUserId)) {
            return err({ status: 404, code: 'NOT_FOUND', message: 'User not found' });
        }
        const profile = await database.db.select().from(user).where(eq(user.id, targetUserId)).get();
        if (!profile) return err({ status: 404, code: 'NOT_FOUND', message: 'User not found' });
        return ok({ ...profile, bio: null, birthday: null, accentColor: '#6366f1' });
    };

    function app() {
        const auth = createAuthMiddleware(
            async () => session,
            async () => new Response('auth handler'),
        );
        const crewNowService: Pick<CrewNowService, 'getPostForActivity' | 'getActivityTaggedUsers' | 'getTagIdsForPost'> = {
            getPostForActivity: async (_viewerId, postId) => postId === 'post-1' && postExists
                ? ok({ id: postId, taggedUsers: currentPostTags } as never)
                : err({ status: 404, code: 'NOT_FOUND', message: 'Post not found' }),
            getActivityTaggedUsers: async (_viewerId, ids) => currentPostTags.filter((person) => ids.includes(person.id)),
            getTagIdsForPost: async () => currentPostTags.map((person) => person.id),
        };
        const anilistService: Pick<AniListService, 'listFeedActivities'> | undefined = anilistEnabled ? {
            listFeedActivities: async (options) => {
                const visible = anilistItems.filter((item) => !options.before
                    || item.occurredAt < options.before.occurredAt.toISOString()
                    || (item.occurredAt === options.before.occurredAt.toISOString()
                        && item.id < options.before.id));
                return ok({ items: visible.slice(0, options.limit), hasMore: visible.length > options.limit });
            },
        } : undefined;
        return new Elysia().use(createActivityFeedModule(auth, service, { getUserAsUser }, crewNowService, {
            getMessageCounts: (ids) => discussions.getMessageCounts(ids),
        }, reactions, {
            canViewPrediction: async (_viewerId, predictionId) =>
                predictionId === 'prediction-1' && predictionExists,
        } satisfies Pick<CallItService, 'canViewPrediction'>, undefined, anilistService));
    }

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        await database.db.insert(user).values([
            { id: 'viewer-1', name: 'Viewer', email: 'viewer@example.test' },
            { id: 'actor-1', name: 'Alice', email: 'alice@example.test', image: 'https://example.test/alice.png' },
            { id: 'subject-1', name: 'Bob', email: 'bob@example.test' },
            { id: 'private-1', name: 'Private User', email: 'private@example.test' },
        ]);
        service = new ActivityFeedService(database.db, async () => ok(null));
        discussions = new DiscussionsService(database.db, async () => ok(null));
        reactions = new ReactionsService(database.db);
        const createdDiscussion = await discussions.getOrCreateDiscussion('crewnow.post', 'post-1');
        if (!createdDiscussion.ok) throw new Error('discussion setup failed');
        discussionId = createdDiscussion.value.id;
        anilistEnabled = false;
        anilistItems = [];
        session = {
            user: {
                id: 'viewer-1',
                createdAt: new Date('2026-01-01T00:00:00.000Z'),
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
                name: 'Viewer',
                email: 'viewer@example.test',
                emailVerified: true,
                groups: '[]',
                image: null,
            },
            session: { id: 'session-1' },
        };
        canViewUser = (_viewerId, targetUserId) => targetUserId !== 'private-1';
        currentPostTags = [{ id: 'tag-1', name: 'Tag One', image: null }];
        postExists = true;
        predictionExists = true;
    });

    afterEach(() => database.close());

    it('merges AniList items with equal-timestamp app activity and advances both source cursors', async () => {
        const occurredAt = '2026-10-28T12:00:00.000Z';
        await service.recordActivity({ type: 'profile.updated', actorUserId: 'actor-1', subjectUserId: 'subject-1', target: { type: 'platform.profile', id: 'subject-1' }, data: { changedFields: ['name'] }, occurredAt: new Date(occurredAt) });
        anilistItems = [{
            id: 'anilist:42:10', type: 'anilist.list_activity', actor: { id: 'actor-1', name: 'Alice', image: null }, subject: null,
            target: { type: 'anilist.activity', id: '10' }, discussionId: null, commentCount: 0, reactionCount: 0,
            data: { activityId: 10, activityUrl: null, mediaUrl: 'https://anilist.co/anime/10', status: 'completed', progress: null, mediaId: 10, mediaType: 'ANIME', titleEnglish: 'Title', titleRomaji: null }, occurredAt,
        }];
        anilistEnabled = true;
        const first = await app().handle(new Request('http://localhost/activity-feed?limit=1'));
        const firstBody = await first.json() as { items: Array<{ type: string }>; nextCursor: { occurredAt: string; id: string } | null };
        expect(firstBody.items[0]?.type).toBe('profile.updated');
        expect(firstBody.nextCursor).not.toBeNull();
        const params = new URLSearchParams({ limit: '1', beforeOccurredAt: firstBody.nextCursor!.occurredAt, beforeId: firstBody.nextCursor!.id });
        const second = await app().handle(new Request(`http://localhost/activity-feed?${params}`));
        expect(await second.json()).toMatchObject({ items: [{ type: 'anilist.list_activity', id: 'anilist:42:10' }], nextCursor: null });
    });

    it('returns older provider entries after an app-only page', async () => {
        await service.recordActivity({ type: 'profile.updated', actorUserId: 'actor-1', subjectUserId: 'subject-1', target: { type: 'platform.profile', id: 'subject-1' }, data: { changedFields: ['name'] }, occurredAt: new Date('2026-10-28T14:00:00.000Z') });
        anilistItems = [10, 9].map((id) => ({
            id: `anilist:42:${String(id).padStart(16, '0')}`, type: 'anilist.list_activity' as const, actor: { id: 'actor-1', name: 'Alice', image: null }, subject: null,
            target: { type: 'anilist.activity' as const, id: String(id) }, discussionId: null, commentCount: 0 as const, reactionCount: 0 as const,
            data: { activityId: id, activityUrl: null, mediaUrl: `https://anilist.co/anime/${id}`, status: 'completed', progress: null, mediaId: id, mediaType: 'ANIME' as const, titleEnglish: `Title ${id}`, titleRomaji: null },
            occurredAt: '2026-10-28T12:00:00.000Z',
        }));
        anilistEnabled = true;
        const first = await app().handle(new Request('http://localhost/activity-feed?limit=1'));
        const firstPage = await first.json() as { nextCursor: { occurredAt: string; id: string } };
        const secondParams = new URLSearchParams({ limit: '1', beforeOccurredAt: firstPage.nextCursor.occurredAt, beforeId: firstPage.nextCursor.id });
        const second = await app().handle(new Request(`http://localhost/activity-feed?${secondParams}`));
        const secondPage = await second.json() as { items: Array<{ id: string; type: string }>; nextCursor: { occurredAt: string; id: string } | null };
        expect(secondPage.items[0]).toMatchObject({ type: 'anilist.list_activity', id: 'anilist:42:0000000000000010' });
        expect(secondPage.nextCursor).not.toBeNull();
        const thirdParams = new URLSearchParams({ limit: '1', beforeOccurredAt: secondPage.nextCursor!.occurredAt, beforeId: secondPage.nextCursor!.id });
        const third = await app().handle(new Request(`http://localhost/activity-feed?${thirdParams}`));
        expect(await third.json()).toMatchObject({ items: [{ type: 'anilist.list_activity', id: 'anilist:42:0000000000000009' }] });
    });

    it('does not advance the app cursor beyond app entries hidden behind a provider-only page', async () => {
        for (let index = 0; index < 102; index++) {
            await service.recordActivity({
                type: 'profile.updated', actorUserId: 'actor-1', subjectUserId: 'subject-1',
                target: { type: 'platform.profile', id: 'subject-1' }, data: { changedFields: ['name'] },
                occurredAt: new Date(Date.parse('2026-10-28T10:00:00.000Z') + index * 1_000),
            });
        }
        anilistItems = Array.from({ length: 101 }, (_, index) => 101 - index).map((id) => ({
            id: `anilist:42:${String(id).padStart(16, '0')}`, type: 'anilist.list_activity' as const,
            actor: { id: 'actor-1', name: 'Alice', image: null }, subject: null,
            target: { type: 'anilist.activity' as const, id: String(id) }, discussionId: null,
            commentCount: 0 as const, reactionCount: 0 as const,
            data: { activityId: id, activityUrl: null, mediaUrl: `https://anilist.co/anime/${id}`, status: 'completed', progress: null, mediaId: id, mediaType: 'ANIME' as const, titleEnglish: `Title ${id}`, titleRomaji: null },
            occurredAt: new Date(Date.parse('2026-10-28T12:00:00.000Z') - (101 - id) * 1_000).toISOString(),
        }));
        anilistEnabled = true;

        const first = await app().handle(new Request('http://localhost/activity-feed?limit=100'));
        const firstPage = await first.json() as { items: Array<{ id: string; type: string }>; nextCursor: { occurredAt: string; id: string } };
        expect(firstPage.items).toHaveLength(100);
        expect(firstPage.items[0]).toMatchObject({ type: 'anilist.list_activity', id: 'anilist:42:0000000000000101' });

        const secondParams = new URLSearchParams({ limit: '100', beforeOccurredAt: firstPage.nextCursor.occurredAt, beforeId: firstPage.nextCursor.id });
        const second = await app().handle(new Request(`http://localhost/activity-feed?${secondParams}`));
        const secondPage = await second.json() as { items: Array<{ id: string; type: string; occurredAt: string }>; nextCursor: { occurredAt: string; id: string } | null };
        expect(secondPage.items).toHaveLength(100);
        expect(secondPage.items[0]).toMatchObject({ type: 'anilist.list_activity', id: 'anilist:42:0000000000000001' });
        expect(secondPage.items.some((item) => item.type === 'profile.updated'
            && item.occurredAt === new Date(Date.parse('2026-10-28T10:00:00.000Z') + 101_000).toISOString())).toBe(true);
    });

    it('requires authentication to read the feed', async () => {
        session = null;
        const response = await app().handle(new Request('http://localhost/activity-feed'));

        expect(response.status).toBe(401);
    });

    it('returns authorized profile and CrewNow activities with public actor and live tagged users', async () => {
        await reactions.toggleReaction('crewnow.post', 'post-1', 'actor-1', '❤️');
        await reactions.toggleReaction('crewnow.post', 'post-1', 'subject-1', '🔥');
        await discussions.createMessage(discussionId, 'actor-1', 'Kommentar eins');
        await discussions.createMessage(discussionId, 'subject-1', 'Kommentar zwei');
        await discussions.createMessage(discussionId, 'viewer-1', 'Kommentar drei');
        await service.recordActivity({
            type: 'profile.updated',
            actorUserId: 'actor-1',
            subjectUserId: 'subject-1',
            target: { type: 'platform.profile', id: 'subject-1' },
            data: { changedFields: ['name'] },
            occurredAt: new Date('2026-10-28T12:00:00.000Z'),
        });
        await service.recordActivity({
            type: 'profile.updated',
            actorUserId: 'actor-1',
            subjectUserId: 'private-1',
            target: { type: 'platform.profile', id: 'private-1' },
            data: { changedFields: ['image'] },
            occurredAt: new Date('2026-10-28T13:00:00.000Z'),
        });
        await service.recordActivity({
            type: 'crewnow.image_posted',
            actorUserId: 'actor-1',
            target: { type: 'crewnow.post', id: 'post-1' },
            discussionId,
            data: { imageFileId: 'file-1' },
            occurredAt: new Date('2026-10-28T14:00:00.000Z'),
        });

        const response = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body).toMatchObject({
            items: [{
                type: 'crewnow.image_posted',
                actor: { id: 'actor-1', name: 'Alice', image: 'https://example.test/alice.png' },
                data: { imageFileId: 'file-1', taggedUsers: [{ id: 'tag-1', name: 'Tag One', image: null }] },
                discussionId,
                commentCount: 3,
                reactionCount: 2,
            }, {
                type: 'profile.updated',
                actor: { id: 'actor-1', name: 'Alice', image: 'https://example.test/alice.png' },
                subject: { id: 'subject-1', name: 'Bob', image: null },
                target: { type: 'platform.profile', id: 'subject-1' },
                data: { changedFields: ['name'] },
            }],
            nextCursor: null,
        });
        expect(JSON.stringify(body)).not.toContain('private-1');
        expect(JSON.stringify(body)).toContain('crewnow.post');
        expect(JSON.stringify(body)).not.toContain('alice@example.test');
    });

    it('returns authorized Call it prediction activities with actor, subject, and result data', async () => {
        await service.recordActivity({
            type: 'callit.prediction.created',
            actorUserId: 'actor-1',
            target: { type: 'callit.prediction', id: 'prediction-1' },
            data: { trackerId: 'tracker-1', trackerSymbol: 'AAPL', trackerName: 'Apple Inc.', direction: 'UP' },
            occurredAt: new Date('2026-10-28T12:00:00.000Z'),
        });
        await service.recordActivity({
            type: 'callit.prediction.completed',
            subjectUserId: 'subject-1',
            target: { type: 'callit.prediction', id: 'prediction-1' },
            data: {
                trackerId: 'tracker-1',
                trackerSymbol: 'AAPL',
                trackerName: 'Apple Inc.',
                direction: 'UP',
                successful: true,
            },
            occurredAt: new Date('2026-10-28T13:00:00.000Z'),
        });

        const response = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body).toMatchObject({
            items: [{
                type: 'callit.prediction.completed',
                actor: null,
                subject: { id: 'subject-1', name: 'Bob', image: null },
                target: { type: 'callit.prediction', id: 'prediction-1' },
                data: { trackerSymbol: 'AAPL', trackerName: 'Apple Inc.', direction: 'UP', successful: true },
            }, {
                type: 'callit.prediction.created',
                actor: { id: 'actor-1', name: 'Alice' },
                target: { type: 'callit.prediction', id: 'prediction-1' },
                data: { trackerSymbol: 'AAPL', trackerName: 'Apple Inc.', direction: 'UP' },
            }],
        });

        predictionExists = false;
        const hidden = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        expect(await hidden.json()).toMatchObject({ items: [], nextCursor: null });
    });

    it('resolves the tracker discussion comments and prediction reactions for Call it activities', async () => {
        const trackerDiscussion = await discussions.getOrCreateDiscussion('callit.tracker', 'tracker-1');
        if (!trackerDiscussion.ok) throw new Error('discussion setup failed');
        await discussions.createMessage(trackerDiscussion.value.id, 'actor-1', 'Kommentar eins');
        await discussions.createMessage(trackerDiscussion.value.id, 'subject-1', 'Kommentar zwei');
        await reactions.toggleReaction('callit.prediction', 'prediction-1', 'subject-1', '🔥');
        await reactions.toggleReaction('callit.prediction', 'prediction-1', 'viewer-1', '❤️');

        await service.recordActivity({
            type: 'callit.prediction.created',
            actorUserId: 'actor-1',
            target: { type: 'callit.prediction', id: 'prediction-1' },
            discussionId: trackerDiscussion.value.id,
            data: { trackerId: 'tracker-1', trackerSymbol: 'AAPL', direction: 'UP' },
            occurredAt: new Date('2026-10-28T12:00:00.000Z'),
        });

        const response = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body).toMatchObject({
            items: [{
                type: 'callit.prediction.created',
                target: { type: 'callit.prediction', id: 'prediction-1' },
                discussionId: trackerDiscussion.value.id,
                commentCount: 2,
                reactionCount: 2,
            }],
        });
    });

    it('resolves current post tags on every activity feed read and omits deleted posts', async () => {
        await service.recordActivity({
            type: 'crewnow.image_posted',
            actorUserId: 'actor-1',
            target: { type: 'crewnow.post', id: 'post-1' },
            discussionId,
            data: { imageFileId: 'file-1' },
        });

        const firstResponse = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        const first = await firstResponse.json() as { items: Array<{ data: { taggedUsers?: Array<{ id: string }> } }> };
        expect(first.items[0]?.data.taggedUsers?.map((tag) => tag.id)).toEqual(['tag-1']);

        currentPostTags = [{ id: 'tag-2', name: 'Tag Two', image: null }, { id: 'tag-3', name: 'Tag Three', image: null }];
        const editedResponse = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        const edited = await editedResponse.json() as { items: Array<{ data: { taggedUsers?: Array<{ id: string }> } }> };
        expect(edited.items[0]?.data.taggedUsers?.map((tag) => tag.id)).toEqual(['tag-2', 'tag-3']);

        postExists = false;
        const deletedResponse = await app().handle(new Request('http://localhost/activity-feed?limit=10'));
        expect(await deletedResponse.json()).toMatchObject({ items: [], nextCursor: null });
    });

    it('paginates authorized activity in the URL cursor format', async () => {
        await service.recordActivity({
            type: 'profile.updated',
            actorUserId: 'actor-1',
            subjectUserId: 'subject-1',
            target: { type: 'platform.profile', id: 'subject-1' },
            data: { changedFields: ['name'] },
            occurredAt: new Date('2026-10-28T12:00:00.000Z'),
        });
        await service.recordActivity({
            type: 'profile.birthday',
            subjectUserId: 'subject-1',
            data: {},
            occurredAt: new Date('2026-10-28T13:00:00.000Z'),
        });

        const firstResponse = await app().handle(new Request('http://localhost/activity-feed?limit=1'));
        const firstPage = await firstResponse.json();
        expect(firstResponse.status).toBe(200);
        expect(firstPage.items).toHaveLength(1);
        expect(firstPage.nextCursor).toBeTruthy();

        const cursor = firstPage.nextCursor as { id: string; occurredAt: string };
        expect(typeof cursor.id).toBe('string');
        expect(typeof cursor.occurredAt).toBe('string');
        const secondResponse = await app().handle(new Request(
            `http://localhost/activity-feed?limit=1&beforeOccurredAt=${encodeURIComponent(cursor.occurredAt)}&beforeId=${encodeURIComponent(cursor.id)}`,
        ));
        const secondPage = await secondResponse.json();
        expect(secondResponse.status).toBe(200);
        expect(secondPage.items).toHaveLength(1);
        expect(secondPage.items[0].type).toBe('profile.updated');
        expect(secondPage.nextCursor).toBeNull();
    });

    it('rejects malformed pagination queries', async () => {
        const response = await app().handle(new Request('http://localhost/activity-feed?limit=0'));
        const invalidCursor = await app().handle(new Request(
            'http://localhost/activity-feed?beforeOccurredAt=not-a-date&beforeId=item-1',
        ));

        expect(response.status).toBe(422);
        expect(invalidCursor.status).toBe(400);
    });
});