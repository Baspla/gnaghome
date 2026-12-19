import { DashboardPreferencesService } from './platform/dashboard/service';
import type { AppDatabase } from './db/connection';
import { UserService } from './platform/users/service';
import { ActivityFeedService } from './platform/activity-feed';
import { FilesService, LocalFileStorage } from './platform/files';
import type { BroadcastPublisher } from './platform/realtime/service';
import { CrewNowService } from './apps/crewnow/service';
import { CrewNowPreferencesService } from './apps/crewnow/preferences';
import { DiscussionsService } from './platform/discussions/service';
import { TasksService } from './platform/tasks';
import { NotificationsService } from './platform/notifications/service';
import { createWebPushSender, type VapidConfig } from './platform/notifications/push';
import { CustomEmojiService } from './platform/custom-emoji/service';
import { ReactionsService } from './platform/reactions/service';
import { CallItService } from './apps/callit/service';
import { CallItPreferencesService } from './apps/callit/preferences';
import { YahooFinanceMarketData } from './integrations/yahoo-finance/client';
import { ExpenseService, EXPENSE_REACTION_TARGET, expenseTransactionExists } from './apps/expenses/service';
import { AniListService } from './integrations/anilist/service';
import { WebhooksService } from './platform/webhooks/service';
import { CREWNOW_WEBHOOK_DEFINITIONS } from './apps/crewnow/webhooks';
import { ANILIST_WEBHOOK_DEFINITIONS } from './integrations/anilist/webhooks';
import { SteamService } from './integrations/steam/service';
import { SteamClient } from './integrations/steam/client';
import { ExternalUserActivityService } from './platform/external-user-activity';
import { DiscordService } from './integrations/discord/service';
import { StatsService } from './apps/stats/service';
import { StatsSettingsService } from './apps/stats/settings';

export function createServices(
    db: AppDatabase,
    broadcast: BroadcastPublisher,
    filesDirectory = 'data/files',
    vapid: VapidConfig = {},
    publicHostname = 'http://localhost:5173',
    steamApiKey = '',
) {
    const users = new UserService(db, broadcast);
    const activityFeed = new ActivityFeedService(db, broadcast);
    const notifications = new NotificationsService(db, createWebPushSender(vapid), undefined, broadcast);
    const discussions = new DiscussionsService(db, broadcast, notifications);
    const tasks = new TasksService(db);
    const webhooks = new WebhooksService(
        db,
        [...CREWNOW_WEBHOOK_DEFINITIONS, ...ANILIST_WEBHOOK_DEFINITIONS],
        undefined,
        undefined,
        broadcast,
    );
    const anilist = new AniListService(db, undefined, broadcast, undefined, webhooks);
    const stats = new StatsService(db);
    const externalUserActivity = new ExternalUserActivityService(db, undefined, broadcast, () => stats.invalidate());
    const steam = new SteamService(db, new SteamClient(steamApiKey), externalUserActivity, broadcast);
    const discord = new DiscordService(db, broadcast);
    const statsSettings = new StatsSettingsService(db, broadcast);
    const files = new FilesService(db, new LocalFileStorage(filesDirectory));
    const customEmoji = new CustomEmojiService(db, files, broadcast);
    let crewnow!: CrewNowService;
    const reactions = new ReactionsService(
        db,
        broadcast,
        undefined,
        (name) => customEmoji.hasEmoji(name),
        async (target, actorUserId) => {
            if (target.targetType !== 'crewnow.post') return;
            const ownerUserId = await crewnow.getPostOwnerUserId(target.targetId);
            if (!ownerUserId || ownerUserId === actorUserId) return;
            await notifications.notifyUsers('crewnow.post.reaction', [ownerUserId], {
                title: 'Neue Reaktion auf deinen CrewNow',
                body: 'Jemand hat auf deinen CrewNow reagiert.',
                url: `/crewnow/posts/${encodeURIComponent(target.targetId)}`,
            });
        },
        async (target) => {
            if (target.targetType !== 'crewnow.post') return;
            await crewnow.notifyStatsChangedForPost(target.targetId);
        },
        (target, tx) => target.targetType !== EXPENSE_REACTION_TARGET || expenseTransactionExists(tx, target.targetId),
    );
    crewnow = new CrewNowService(db, files, activityFeed, discussions, notifications, broadcast, reactions, webhooks, publicHostname);
    const crewnowPreferences = new CrewNowPreferencesService(db, broadcast);
    const callit = new CallItService(db, new YahooFinanceMarketData(), discussions, activityFeed, notifications, broadcast, reactions);
    const callitPreferences = new CallItPreferencesService(db, broadcast);
    const expenses = new ExpenseService(db, undefined, broadcast, files, { activities: activityFeed, notifications, reactions });
    discussions.setTargetOwnerResolver(async (targetType, targetId) =>
        targetType === 'crewnow.post' ? crewnow.getPostOwnerUserId(targetId) : null);
    discussions.setTargetUrlResolver(async (targetType, targetId) => {
        if (targetType === 'crewnow.post') return `/crewnow/posts/${encodeURIComponent(targetId)}`;
        if (targetType === 'callit.tracker') return `/callit/trackers/${encodeURIComponent(targetId)}`;
        return null;
    });
    discussions.setTargetMessageChangedHandler(async (discussionId) => {
        const discussion = await discussions.getDiscussion(discussionId);
        if (discussion.ok && discussion.value.targetType === 'crewnow.post') {
            await crewnow.notifyStatsChangedForPost(discussion.value.targetId);
        }
    });

    return { dashboardPreferences: new DashboardPreferencesService(db, broadcast), users, activityFeed, discussions, reactions, files, customEmoji, crewnow, crewnowPreferences, callit, callitPreferences, expenses, anilist, steam, discord, externalUserActivity, tasks, notifications, webhooks, stats, statsSettings };
}
