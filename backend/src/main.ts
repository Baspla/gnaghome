import { createApp } from './app';
import { DatabaseOverviewService } from './platform/database/service';
import { createDatabase } from './db/connection';
import { createServices } from './services';
import { createRealtimeModule } from './platform/realtime';
import { createAuth } from './platform/auth/service';
import {
    createBroadcastPublisher,
    createCentrifugoPublisher,
    generateCentrifugoToken,
} from './platform/realtime/service';
import { createLogger } from './lib/logger';
import { env } from './env';
import { warnIfUsingInMemoryDatabase } from './db/persistence-warning';
import { NOTIFICATION_TOPICS } from './platform/notifications/catalog';
import { registerDailyCrewNowReminder, setupDailyCrewNowReminder } from './platform/notifications/reminder';
import { registerCallItTasks, scheduleCallItSync, setupCallItSync } from './apps/callit/tasks';
import { registerAniListTasks, setupAniListTasks } from './integrations/anilist/tasks';
import { registerSteamTasks, setupSteamTasks } from './integrations/steam/tasks';
import { DiscordClient } from './integrations/discord/client';
import { registerDiscordTasks, setupDiscordTasks } from './integrations/discord/tasks';
import { runGnagstatsImport } from './platform/external-user-activity/gnagstats-import';

const logger = createLogger('app');
warnIfUsingInMemoryDatabase(env.DATABASE_URL, process.env.NODE_ENV);
const database = await createDatabase(env.DATABASE_URL, `${import.meta.dir}/../drizzle`);
if (env.GNAGSTATS_IMPORT_ENABLED && env.GNAGSTATS_IMPORT_DB && env.GNAGSTATS_MAPPING_PATH) {
    void runGnagstatsImport(database.db, env.GNAGSTATS_IMPORT_DB, env.GNAGSTATS_MAPPING_PATH).then(
        (report) => logger.info('gnagstats historical import finished', report),
        (error) => logger.error('gnagstats historical import failed', { error: String(error) }),
    );
}
const broadcast = createBroadcastPublisher(
    createCentrifugoPublisher(env.CENTRIFUGO_URL, env.CENTRIFUGO_API_KEY),
);
const services = createServices(database.db, broadcast, env.FILES_DIRECTORY, {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT,
}, env.HOSTNAME, env.STEAM_API_KEY, env.OAUTH_PROVIDER_ID);
const {
    users: userService,
    activityFeed: activityFeedService,
    discussions: discussionsService,
    files: filesService,
    customEmoji: customEmojiService,
    crewnow: crewNowService,
    crewnowPreferences: crewNowPreferencesService,
    callit: callItService,
    callitPreferences: callItPreferencesService,
    expenses: expenseService,
    tasks: tasksService,
    notifications: notificationsService,
    reactions: reactionsService,
    anilist: aniListService,
    steam: steamService,
    webhooks: webhooksService,
} = services;
const discordClient = env.DISCORD_BOT_TOKEN ? new DiscordClient() : null;
if (discordClient && env.DISCORD_GUILD_IDS.length > 0) {
    void discordClient.start(env.DISCORD_BOT_TOKEN!).catch((error) => logger.warn('Discord bot startup failed; retry scheduled', { error: String(error) }));
    registerDiscordTasks(tasksService, services.discord, discordClient, services.externalUserActivity, env.DISCORD_GUILD_IDS);
    await setupDiscordTasks(tasksService);
} else if (env.DISCORD_BOT_TOKEN || env.DISCORD_GUILD_IDS.length > 0) {
    throw new Error('Set both GNAGHOME_DISCORD_BOT_TOKEN and GNAGHOME_DISCORD_GUILD_IDS to enable Discord collection.');
}
const registeredTopics = await notificationsService.registerTopics(NOTIFICATION_TOPICS);
if (!registeredTopics.ok) logger.error('notification topics failed to register', { error: registeredTopics.error.message });
registerDailyCrewNowReminder(tasksService, database.db, notificationsService, () => crewNowService.triggerDailyReminderWebhook());
await setupDailyCrewNowReminder(tasksService);
registerCallItTasks(tasksService, callItService);
await setupCallItSync(tasksService, callItService);
registerAniListTasks(tasksService, aniListService);
await setupAniListTasks(tasksService);
registerSteamTasks(tasksService, services.steam);
await setupSteamTasks(tasksService);
const initialFileCleanup = filesService.cleanupExpiredUploads();
void initialFileCleanup.then((result) => {
    if (result.ok) {
        logger.info('expired file upload cleanup finished', { deletedFiles: result.value });
    } else {
        logger.warn('expired file upload cleanup failed; hourly retry is scheduled', { error: result.error.message });
    }
});
const fileCleanupTimer = setInterval(() => {
    void filesService.cleanupExpiredUploads();
}, 60 * 60 * 1000);
fileCleanupTimer.unref();
const taskRunnerStart = await tasksService.start();
if (!taskRunnerStart.ok) {
    logger.error('task runner failed to start', { error: taskRunnerStart.error.message });
} else {
    logger.info('task runner started');
}
const auth = createAuth(database.db, userService);

const app = createApp({
    getSession: (headers) => auth.api.getSession({ headers }),
    authHandler: (request) => auth.handler(request),
    adminGroupName: env.ADMIN_GROUP_NAME,
    userService,
    activityFeedService,
    discussionsService,
    discussionsFeedService: discussionsService,
    reactionsService,
    canViewDiscussionTarget: async (viewerUserId, targetType, targetId) => {
        if (targetType === 'crewnow.post') {
            return (await crewNowService.getPostForActivity(viewerUserId, targetId)).ok;
        }
        if (targetType === 'callit.tracker') {
            return callItService.canViewTracker(viewerUserId, targetId);
        }
        return false;
    },
    canViewReactionTarget: async (viewerUserId, targetType, targetId) => {
        if (targetType === 'crewnow.post') {
            return (await crewNowService.getPostForActivity(viewerUserId, targetId)).ok;
        }
        if (targetType === 'callit.prediction') {
            return callItService.canViewPrediction(viewerUserId, targetId);
        }
        if (targetType === 'expenses.transaction') return expenseService.canViewTransaction(viewerUserId, targetId);
        return false;
    },
    notificationsService,
    anilistService: aniListService,
    steamService: steamService,
    discordService: services.discord,
    databaseOverview: new DatabaseOverviewService(database.db),
    tasksService: tasksService,
    webhooksService,
    vapidPublicKey: env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : undefined,
    filesService,
    customEmojiService,
    crewNowService,
    crewNowPreferencesService,
    callitService: callItService,
    expenseService,
    callItPreferencesService: callItPreferencesService,
    rescheduleCallItSync: async (minutes) => {
        const result = await scheduleCallItSync(tasksService, minutes);
        if (!result.ok) throw new Error(result.error.message);
    },
    realtimeModule: createRealtimeModule,
    generateRealtimeToken: generateCentrifugoToken,
}).listen(3000);
logger.info('backend running', { port: app.server?.port });

let shuttingDown = false;
const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutdown signal received', { signal });
    clearInterval(fileCleanupTimer);
    await tasksService.stop();
    await discordClient?.stop();
    database.close();
    process.exit(0);
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
