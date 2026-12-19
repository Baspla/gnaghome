import { createDashboardModule } from './platform/dashboard/module';
import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { cookie } from '@elysiajs/cookie';
import { createAuthMiddleware, type SessionResolver } from './platform/auth';
import { createUserModule } from './platform/users';
import { createLogger } from './lib/logger';
import { createRealtimeModule } from './platform/realtime';
import { createActivityFeedModule } from './platform/activity-feed/module';
import { createFilesModule } from './platform/files/module';
import { createCrewNowModule } from './apps/crewnow/module';
import { createCallItModule } from './apps/callit/module';
import { createDiscussionsModule } from './platform/discussions/module';
import { createNotificationsModule } from './platform/notifications/module';
import { createCustomEmojiModule } from './platform/custom-emoji/module';
import { createReactionsModule } from './platform/reactions/module';
import { createExpenseModule } from './apps/expenses/module';
import { createAniListModule } from './integrations/anilist/module';
import { createSteamModule } from './integrations/steam/module';
import { createDiscordModule } from './integrations/discord/module';
import { createStatsModule } from './apps/stats/module';
import { createDatabaseOverviewModule } from './platform/database/module';
import { createTasksModule } from './platform/tasks/module';
import { createWebhooksModule } from './platform/webhooks/module';
import { env } from './env';

const logger = createLogger('app');

type UserServiceDependency = Pick<import('./platform/users/service').UserService, 'getUserAsUser' | 'listUsers' | 'updateProfile'>;
type ActivityFeedServiceDependency = Pick<import('./platform/activity-feed/service').ActivityFeedService, 'getFeed'>;
type FilesServiceDependency = Pick<import('./platform/files/service').FilesService, 'uploadFile' | 'getFile'>;
type CustomEmojiServiceDependency = Pick<import('./platform/custom-emoji/service').CustomEmojiService, 'getCatalog' | 'createEmoji' | 'deleteEmoji'>;
type CrewNowServiceDependency = Pick<import('./apps/crewnow/service').CrewNowService, 'createId' | 'createPost' | 'updatePost' | 'deletePost' | 'discardPendingUpload' | 'getPost' | 'getTimeline' | 'searchUsers' | 'getUserStats' | 'getPostForActivity' | 'getActivityTaggedUsers' | 'getTagIdsForPost'>;
type CrewNowPreferencesServiceDependency = Pick<import('./apps/crewnow/preferences').CrewNowPreferencesService, 'getPreferences' | 'updatePreferences'>;
type CallItPreferencesServiceDependency = Pick<import('./apps/callit/preferences').CallItPreferencesService, 'getPreferences' | 'updatePreferences'>;
type CallItServiceDependency = Pick<
    import('./apps/callit/service').CallItService,
    | 'getOverview'
    | 'getUserPage'
    | 'listActiveTrackers'
    | 'listActiveTrackersWithHistory'
    | 'getTrackerDetail'
    | 'createPrediction'
    | 'listAllTrackersForAdmin'
    | 'previewTracker'
    | 'addTracker'
    | 'removeTracker'
    | 'fullyRemoveTracker'
    | 'getSettings'
    | 'updateSettings'
    | 'canViewPrediction'
    | 'canViewTracker'
>;
type DiscussionsServiceDependency = Pick<import('./platform/discussions/service').DiscussionsService, 'getDiscussion' | 'getMessage' | 'getMessages' | 'createMessage' | 'editMessage' | 'deleteMessage'>;
type DiscussionsFeedDependency = Pick<import('./platform/discussions/service').DiscussionsService, 'getMessageCounts'>;
type DiscussionTargetAuthorizer = import('./platform/discussions/module').DiscussionTargetAuthorizer;
type NotificationsServiceDependency = Pick<import('./platform/notifications/service').NotificationsService, 'getSettings' | 'setPreference' | 'saveSubscription' | 'removeSubscription' | 'removeAllSubscriptions'>;
type ReactionsServiceDependency = Pick<import('./platform/reactions/service').ReactionsService, 'getReactions' | 'toggleReaction' | 'getCounts'>;
type AniListServiceDependency = Pick<import('./integrations/anilist/service').AniListService, 'getAccountSettings' | 'linkAccount' | 'unlinkAccount' | 'getProfileStatistics' | 'listFeedActivities'>;
type SteamServiceDependency = Pick<import('./integrations/steam/service').SteamService, 'getSettings' | 'link' | 'unlink'>;
type DiscordServiceDependency = Pick<import('./integrations/discord/service').DiscordService, 'getAccountSettings' | 'linkAccount' | 'unlinkAccount'>;
type TasksServiceDependency = Pick<import('./platform/tasks/service').TasksService, 'getScheduledTaskState' | 'triggerScheduleNow'>;
type WebhooksServiceDependency = Pick<import('./platform/webhooks/service').WebhooksService, 'getConfigurations' | 'updateConfiguration'>;

export type AppDependencies = {
    getSession: SessionResolver;
    authHandler: (request: Request) => Response | Promise<Response>;
    adminGroupName?: string;
    dashboardPreferencesService: Pick<import('./platform/dashboard/service').DashboardPreferencesService, 'getPreferences' | 'updatePreferences'>;
    userService: UserServiceDependency;
    activityFeedService: ActivityFeedServiceDependency;
    filesService: FilesServiceDependency;
    customEmojiService: CustomEmojiServiceDependency;
    crewNowService: CrewNowServiceDependency;
    crewNowPreferencesService: CrewNowPreferencesServiceDependency;
    callitService: CallItServiceDependency;
    expenseService: import('./apps/expenses/service').ExpenseService;
    callItPreferencesService: CallItPreferencesServiceDependency;
    rescheduleCallItSync: (minutes: number) => Promise<void>;
    discussionsService: DiscussionsServiceDependency;
    discussionsFeedService: DiscussionsFeedDependency;
    reactionsService: ReactionsServiceDependency;
    canViewDiscussionTarget: DiscussionTargetAuthorizer;
    canViewReactionTarget: DiscussionTargetAuthorizer;
    notificationsService: NotificationsServiceDependency;
    anilistService: AniListServiceDependency;
    steamService: SteamServiceDependency;
    discordService: DiscordServiceDependency;
    statsService: import('./apps/stats/service').StatsService;
    statsSettings: import('./apps/stats/settings').StatsSettingsService;
    databaseOverview: Pick<import('./platform/database/service').DatabaseOverviewService, 'listTables'>;
    tasksService: TasksServiceDependency;
    webhooksService: WebhooksServiceDependency;
    vapidPublicKey?: string;
    realtimeModule: typeof createRealtimeModule;
    generateRealtimeToken: (user: import('better-auth').User) => Promise<import('./lib/result').Result<string, import('./lib/result').InternalError>>;
};

export type AppServices = Pick<AppDependencies, 'userService'>;

export function logRequest(request: Request, requestLogger: Pick<typeof logger, 'debug'> = logger) {
    const url = new URL(request.url);
    requestLogger.debug('request', { method: request.method, url: `${url.origin}${url.pathname}` });
}

export function createApp(dependencies: AppDependencies) {
    const authMiddleware = createAuthMiddleware(
        dependencies.getSession,
        dependencies.authHandler,
        dependencies.adminGroupName,
    );

    return new Elysia()
        .onRequest(({ request }) => {
            if (
                request.url.includes('/api/betterauth/auth/get-session') ||
                // Retain the old gateway URL while the module is now platform/realtime.
                request.url.includes('/api/v1/gateway/token')
            ) return;
            logRequest(request);
        })
        .onError(({ code, error, set }) => {
            if (code === 'NOT_FOUND') {
                set.status = 404;
                return { error: { code: 'NOT_FOUND', message: 'Not found' } };
            }
            if (code === 'VALIDATION') {
                set.status = 400;
                return { error: { code: 'VALIDATION', message: 'Validation failed', details: error } };
            }

            logger.error('unhandled error', { message: String(error) });
            set.status = 500;
            return { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } };
        })
        .use(cors({
            origin: (request) => [env.HOSTNAME, env.BETTER_AUTH_URL].some((url) => new URL(url).origin === request.headers.get('origin')),
            credentials: true,
        }))
        .use(cookie())
        .use(authMiddleware)
        .group('/api', (api) =>
            api
                .get('/', () => ({ versions: ['v1'] }))
                .group('/v1', (v1) =>
                    v1
                        .get('/', () => ({ message: 'API v1' }))
                        .get('/health', () => ({ status: 'ok' }))
                        .get('/status', () => ({ status: 'online' }))
                        .use(createDashboardModule(authMiddleware, dependencies.dashboardPreferencesService))
                        .use(createUserModule(authMiddleware, dependencies.userService))
                        .use(createDiscussionsModule(authMiddleware, dependencies.discussionsService, dependencies.canViewDiscussionTarget))
                        .use(createReactionsModule(authMiddleware, dependencies.reactionsService, dependencies.canViewReactionTarget))
                        .use(createNotificationsModule(authMiddleware, dependencies.notificationsService, dependencies.vapidPublicKey))
                        .use(createFilesModule(authMiddleware, dependencies.filesService))
                        .use(createCustomEmojiModule(authMiddleware, dependencies.customEmojiService))
                        .use(createActivityFeedModule(authMiddleware, dependencies.activityFeedService, dependencies.userService, dependencies.crewNowService, dependencies.discussionsFeedService, dependencies.reactionsService, dependencies.callitService, dependencies.expenseService, dependencies.anilistService))
                        .use(createCrewNowModule(authMiddleware, dependencies.crewNowService, dependencies.crewNowPreferencesService))
                        .use(createCallItModule(authMiddleware, dependencies.callitService, dependencies.callItPreferencesService, dependencies.rescheduleCallItSync))
                        .use(createExpenseModule(authMiddleware, dependencies.expenseService))
                        .use(createAniListModule(authMiddleware, dependencies.anilistService))
                        .use(createSteamModule(authMiddleware, dependencies.steamService))
                        .use(createDiscordModule(authMiddleware, dependencies.discordService))
                        .use(createStatsModule(authMiddleware, dependencies.statsService, dependencies.statsSettings))
                        .use(createDatabaseOverviewModule(authMiddleware, dependencies.databaseOverview))
                        .use(createTasksModule(authMiddleware, dependencies.tasksService))
                        .use(createWebhooksModule(authMiddleware, dependencies.webhooksService))
                        .use(dependencies.realtimeModule(authMiddleware, dependencies.generateRealtimeToken))
                )
        );
}

export type App = ReturnType<typeof createApp>;
