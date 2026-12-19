import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { Elysia } from 'elysia';
import { createApp, logRequest, type AppDependencies } from './app';
import { ok } from './lib/result';
import { createAuthMiddleware } from './platform/auth';
import { createRealtimeModule } from './platform/realtime';
import type { ActivityFeedService } from './platform/activity-feed/service';

const sessionUser = {
    id: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    name: 'Test User',
    email: 'user@example.test',
    emailVerified: true,
    groups: '[]',
    image: null,
};

let session: Awaited<ReturnType<AppDependencies['getSession']>> = null;
const profileCreatedAt = new Date('2025-12-31T23:00:00.000Z');
const getUserAsUser = mock(async (_currentUserId: string, targetUserId: string) => ok({
    id: targetUserId,
    name: 'Test User',
    image: null,
    createdAt: profileCreatedAt,
    bio: null,
    birthday: null,
    accentColor: '#6366f1',
}));
const getActivityFeed = mock<ActivityFeedService['getFeed']>(async () => ok({ items: [], nextCursor: null }));

function makeTestApp() {
    return createApp({
        dashboardPreferencesService: { getPreferences: async () => ok({ sections: [] }), updatePreferences: async (_id, sections) => ok({ sections }) },
        getSession: async () => session,
        authHandler: async () => new Response('test auth handler'),
        adminGroupName: 'admins',
        userService: {
            getUserAsUser,
            listUsers: async () => [],
            updateProfile: async (_userId, profile) => ok({ ...profile, birthday: profile.birthday ?? null }),
        },
        activityFeedService: { getFeed: getActivityFeed },
        expenseService: {} as AppDependencies['expenseService'],
        discussionsService: {} as AppDependencies['discussionsService'],
        discussionsFeedService: { getMessageCounts: async () => ({}) },
        reactionsService: {
            getReactions: async () => ok({ count: 0, viewerReaction: null, items: [] }),
            toggleReaction: async () => ok({ changed: true, reaction: { emoji: '❤️' } }),
            getCounts: async () => ({}),
        },
        canViewDiscussionTarget: async (viewerUserId, targetType, targetId) =>
            viewerUserId === 'user-1' && targetType === 'crewnow.post' && targetId === 'test-post-id',
        canViewReactionTarget: async (viewerUserId, targetType, targetId) =>
            viewerUserId === 'user-1' && targetType === 'crewnow.post' && targetId === 'test-post-id',
        notificationsService: {
            getSettings: async () => ok({ topics: [], subscriptionsCount: 0 }),
            setPreference: async () => ok(null),
            saveSubscription: async () => ok(null),
            removeSubscription: async () => ok(false),
            removeAllSubscriptions: async () => ok(0),
        },
        anilistService: {
            getAccountSettings: async () => ok({ connected: false, username: null, anilistUserId: null, siteUrl: null }),
            linkAccount: async () => ok({ connected: true, username: 'Alice', anilistUserId: 42, siteUrl: 'https://anilist.co/user/Alice' }),
            unlinkAccount: async () => ok(null),
            getProfileStatistics: async () => ok({ connected: false, username: null, siteUrl: null, statistics: [] }),
            listFeedActivities: async () => ok({ items: [], hasMore: false }),
        },
        statsService: {} as never,
        statsSettings: {} as never,
        steamService: {
            getSettings: async () => ({ connected: false, steamId: null, displayName: null }),
            link: async () => ok({ connected: true, steamId: '7656119', displayName: 'Ada' }),
            unlink: async () => ok(undefined),
        },
        discordService: {
            getAccountSettings: async () => ok({ connected: false, discordId: null, displayName: null }),
            linkAccount: async () => ok({ connected: true, discordId: '12345678901234567', displayName: null }),
            unlinkAccount: async () => ok(undefined),
        },
        databaseOverview: { listTables: async () => ({ ok: true as const, value: { tables: [] } }) },
        tasksService: {
            getScheduledTaskState: async () => ok({ schedules: [] }),
            triggerScheduleNow: async () => ok({} as never),
        },
        webhooksService: {
            getConfigurations: async () => ok([]),
            updateConfiguration: async () => ok({} as never),
        },
        filesService: {
            uploadFile: async () => ok({} as never),
            getFile: async () => ok({} as never),
        },
        customEmojiService: {
            getCatalog: async () => ok([]),
            createEmoji: async () => ok({} as never),
            deleteEmoji: async () => ok(null),
        },
        crewNowService: {
            createId: () => 'test-post-id',
            createPost: async () => ok({} as never),
            updatePost: async () => ok({} as never),
            deletePost: async () => ok(null),
            discardPendingUpload: async () => ok(null),
            getPost: async () => ok({} as never),
            getTimeline: async () => ok({ items: [], nextCursor: null }),
            searchUsers: async () => ok([]),
            getPostForActivity: async () => ok({} as never),
            getActivityTaggedUsers: async (_viewerUserId: string, ids: string[]) => ids.map((id) => ({ id, name: id, image: null })),
            getTagIdsForPost: async () => [],
            getUserStats: async () => ok({ postCount: 3, taggedCount: 2, reactionCount: 5, commentCount: 1 }),
        },
        crewNowPreferencesService: {
            getPreferences: async () => ok({ mirrorFrontPreview: true, captureDelaySeconds: 1 }),
            updatePreferences: async (_userId, preferences) => ok({
                mirrorFrontPreview: preferences.mirrorFrontPreview,
                captureDelaySeconds: preferences.captureDelaySeconds as 1 | 2 | 3 | 5,
            }),
        },
        callItPreferencesService: {
            getPreferences: async () => ok({ chartType: 'line' }),
            updatePreferences: async (_userId, preferences) => ok({ chartType: preferences.chartType }),
        },
        callitService: {
            getOverview: async () => ok({
                myStats: {
                    activePredictionCount: 0,
                    activeWagerTotal: 0,
                    allTimeWagerTotal: 0,
                    allTimeProfit: 0,
                    unrealizedProfit: 0,
                    returnPercent: null,
                    completedCount: 0,
                    wins: 0,
                    losses: 0,
                },
                limits: { maxActivePredictionsPerUser: 6 },
                myActivePredictions: [],
                otherActivePredictions: [],
                leaderboard: [],
            }),
            getUserPage: async () => ok({
                user: { id: 'user-1', name: 'Test User', image: null },
                stats: {
                    activePredictionCount: 0,
                    activeWagerTotal: 0,
                    allTimeWagerTotal: 0,
                    allTimeProfit: 0,
                    unrealizedProfit: 0,
                    returnPercent: null,
                    completedCount: 0,
                    wins: 0,
                    losses: 0,
                },
                limits: { maxActivePredictionsPerUser: 6 },
                activePredictions: [],
                completedPredictions: [],
            }),
            listActiveTrackers: async () => ok([]),
            listActiveTrackersWithHistory: async () => ok([]),
            getTrackerDetail: async () => ok({
                tracker: {
                    id: 'tracker-1',
                    symbol: 'AAPL',
                    name: 'Apple Inc.',
                    currency: 'USD',
                    isActive: true,
                    lastPrice: 100,
                    lastPriceAt: new Date(),
                    discussionId: 'discussion-1',
                },
                commentCount: 0,
                history: [],
                activePredictions: [],
                completedPredictions: [],
            }),
            createPrediction: async () => ok({} as never),
            listAllTrackersForAdmin: async () => ok([]),
            previewTracker: async () => ok({} as never),
            addTracker: async () => ok({} as never),
            removeTracker: async () => ok(null),
            fullyRemoveTracker: async () => ok(null),
            getSettings: async () => ok({
                updateIntervalMinutes: 15,
                maxActivePredictionsPerUser: 6,
                lastSyncAt: null,
                lastSyncError: null,
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
            }),
            updateSettings: async (_userId, settings) => ok({
                updateIntervalMinutes: settings.updateIntervalMinutes ?? 15,
                maxActivePredictionsPerUser: settings.maxActivePredictionsPerUser ?? 6,
                lastSyncAt: null,
                lastSyncError: null,
                updatedAt: new Date('2026-01-01T00:00:00.000Z'),
            }),
            canViewPrediction: async () => false,
            canViewTracker: async () => false,
        },
        rescheduleCallItSync: async () => {},
        realtimeModule: createRealtimeModule,
        generateRealtimeToken: async () => ok('test-token'),
    });
}

describe('backend HTTP app', () => {
    it('never logs request query strings containing credentials', () => {
        const debug = mock(() => {});
        logRequest(new Request('http://localhost:3000/api/betterauth/auth/callback/gnagplus?code=secret&state=secret'), { debug });
        expect(debug).toHaveBeenCalledWith('request', { method: 'GET', url: 'http://localhost:3000/api/betterauth/auth/callback/gnagplus' });
    });
    it('allows credentialed authentication requests only from the configured frontend origin', async () => {
        const app = makeTestApp();
        const preflight = (origin: string) => app.handle(new Request('http://localhost:3000/api/betterauth/auth/sign-in/social', {
            method: 'OPTIONS',
            headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
        }));
        const allowed = await preflight('http://localhost:5173');
        expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
        expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');
        const denied = await preflight('https://untrusted.example');
        expect(denied.headers.get('access-control-allow-origin')).toBeNull();

        const response = await app.handle(new Request('http://localhost:3000/api/betterauth/auth/get-session', {
            headers: { origin: 'http://localhost:5173' },
        }));
        expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
        expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    });
    beforeEach(() => {
        session = null;
        getUserAsUser.mockClear();
        getActivityFeed.mockClear();
    });

    it('builds an in-process app from injected test dependencies', () => {
        expect(() => makeTestApp()).not.toThrow();
    });

    it('serves health checks without requiring a session', async () => {
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/health'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: 'ok' });
    });

    it('does not register chat or LiveKit API routes', async () => {
        session = { user: sessionUser, session: { id: 'session-1' } };

        const chatResponse = await makeTestApp().handle(new Request('http://localhost/api/v1/chat/channels'));
        const livekitResponse = await makeTestApp().handle(new Request(
            'http://localhost/api/v1/livekit/token?deviceId=device-1&roomName=room-1',
        ));

        expect(chatResponse.status).toBe(404);
        expect(livekitResponse.status).toBe(404);
    });

    it('retains authenticated Centrifugo token issuance', async () => {
        session = { user: sessionUser, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request(
            'http://localhost/api/v1/gateway/token',
        ));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ token: 'test-token' });
    });

    it('rejects an unauthenticated request to a protected route', async () => {
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/users/me'));
        expect(response.status).toBe(401);
        expect(getUserAsUser).not.toHaveBeenCalled();
    });

    it('serves the authenticated CrewNow timeline and user-search endpoints', async () => {
        session = { user: sessionUser, session: { id: 'session-1' } };
        const timelineResponse = await makeTestApp().handle(new Request('http://localhost/api/v1/crewnow/timeline'));
        const usersResponse = await makeTestApp().handle(new Request('http://localhost/api/v1/crewnow/users?q=Alice'));

        expect(timelineResponse.status).toBe(200);
        expect(await timelineResponse.json()).toEqual({ items: [], nextCursor: null });
        expect(usersResponse.status).toBe(200);
        expect(await usersResponse.json()).toEqual({ items: [] });
    });

    it('serves CrewNow profile stats to signed-in users', async () => {
        const unauthorized = await makeTestApp().handle(new Request('http://localhost/api/v1/crewnow/users/user-1/stats'));
        expect(unauthorized.status).toBe(401);

        session = { user: sessionUser, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/crewnow/users/user-1/stats'));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            postCount: 3,
            taggedCount: 2,
            reactionCount: 5,
            commentCount: 1,
        });
    });

    it('provides notification topics to signed-in users and requires authentication for settings', async () => {
        const unauthorized = await makeTestApp().handle(new Request('http://localhost/api/v1/notifications/settings'));
        expect(unauthorized.status).toBe(401);

        session = { user: sessionUser, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/notifications/settings'));
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            topics: [],
            subscriptionsCount: 0,
            vapidPublicKey: null,
        });
    });

    it('filters protected feed targets before returning activity items', async () => {
        session = { user: sessionUser, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/activity-feed?limit=10'));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ items: [], nextCursor: null });
        expect(getActivityFeed).toHaveBeenCalledTimes(1);
        const visibilityResolver = getActivityFeed.mock.calls[0]?.[2];
        expect(visibilityResolver).toBeFunction();
        expect(await visibilityResolver?.('user-1', {
            id: 'item-1',
            type: 'profile.updated',
            actorUserId: 'user-1',
            subjectUserId: 'user-1',
            targetType: 'profile',
            targetId: 'user-1',
            data: { changedFields: ['name'] },
            occurredAt: new Date(),
            createdAt: new Date(),
        } as never)).toBe(false);
    });

    it('passes the authenticated user to the user service', async () => {
        session = { user: sessionUser, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/users/me'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            id: 'user-1',
            name: 'Test User',
            email: 'user@example.test',
            emailVerified: true,
            image: null,
            createdAt: profileCreatedAt.toISOString(),
            bio: null,
            birthday: null,
            accentColor: '#6366f1',
            isAdmin: false,
        });
        expect(getUserAsUser).toHaveBeenCalledWith('user-1', 'user-1');
    });

    it('includes computed admin status in the current-user response', async () => {
        session = { user: { ...sessionUser, groups: '["admins"]' }, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/users/me'));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            id: 'user-1',
            name: 'Test User',
            email: 'user@example.test',
            emailVerified: true,
            image: null,
            createdAt: profileCreatedAt.toISOString(),
            bio: null,
            birthday: null,
            accentColor: '#6366f1',
            isAdmin: true,
        });
    });

    it('does not expose stored OIDC groups when loading the signed-in user by id', async () => {
        session = { user: { ...sessionUser, groups: '["admins"]' }, session: { id: 'session-1' } };
        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/users/user-1'));

        expect(response.status).toBe(200);
        const profile = await response.json();
        expect(profile).toMatchObject({ id: 'user-1', isAdmin: true });
        expect(profile).not.toHaveProperty('groups');
    });

    it('includes public profile fields and creation time for another user without exposing private fields', async () => {
        session = { user: sessionUser, session: { id: 'session-1' } };

        const response = await makeTestApp().handle(new Request('http://localhost/api/v1/users/user-2'));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            id: 'user-2',
            name: 'Test User',
            image: null,
            createdAt: profileCreatedAt.toISOString(),
            bio: null,
            birthday: null,
            accentColor: '#6366f1',
            isAdmin: false,
        });
        expect(getUserAsUser).toHaveBeenCalledWith('user-1', 'user-2');
    });

});

describe('auth middleware', () => {
    it('provides computed admin status on the authenticated user', async () => {
        const app = new Elysia()
            .use(createAuthMiddleware(
                async () => ({ user: { ...sessionUser, groups: '["admins"]' }, session: { id: 'session-1' } }),
                async () => new Response('auth handler'),
                'admins',
            ))
            .get('/whoami', ({ user }) => ({ id: user.id, isAdmin: user.isAdmin }), { auth: true });

        const response = await app.handle(new Request('http://localhost/whoami'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: 'user-1', isAdmin: true });
    });

    it('marks malformed group data as non-admin', async () => {
        const app = new Elysia()
            .use(createAuthMiddleware(
                async () => ({ user: { ...sessionUser, groups: '{invalid' }, session: { id: 'session-1' } }),
                async () => new Response('auth handler'),
                'admins',
            ))
            .get('/whoami', ({ user }) => ({ isAdmin: user.isAdmin }), { auth: true });

        const response = await app.handle(new Request('http://localhost/whoami'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ isAdmin: false });
    });

    it('does not grant admin when no admin group is configured', async () => {
        const app = new Elysia()
            .use(createAuthMiddleware(
                async () => ({ user: { ...sessionUser, groups: '["admins"]' }, session: { id: 'session-1' } }),
                async () => new Response('auth handler'),
            ))
            .get('/whoami', ({ user }) => ({ isAdmin: user.isAdmin }), { auth: true });

        const response = await app.handle(new Request('http://localhost/whoami'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ isAdmin: false });
    });
});
