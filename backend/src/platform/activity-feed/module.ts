import { Elysia, t } from 'elysia';
import { Modules } from '$shared/constants';
import type { UserService } from '../users/service';
import type { createAuthMiddleware } from '../auth';
import type { ActivityFeedService, ActivityFeedRecord } from './service';
import type { CrewNowService } from '../../apps/crewnow/service';
import type { CallItService } from '../../apps/callit/service';
import type { DiscussionsService } from '../discussions/service';
import type { ReactionsService } from '../reactions/service';
import type { ExpenseService } from '../../apps/expenses/service';
import type { AniListFeedItem, AniListService } from '../../integrations/anilist/service';

type ActivityFeedUserService = Pick<UserService, 'getUserAsUser'>;
type ActivityFeedServiceDependency = Pick<ActivityFeedService, 'getFeed'>;
type ActivityFeedCrewNowService = Pick<CrewNowService, 'getPostForActivity' | 'getActivityTaggedUsers' | 'getTagIdsForPost'>;
type ActivityFeedDiscussionsService = Pick<DiscussionsService, 'getMessageCounts'>;
type ActivityFeedReactionsService = Pick<ReactionsService, 'getCounts'>;
type ActivityFeedCallItService = Pick<CallItService, 'canViewPrediction'>;
type ActivityFeedAniListService = Pick<AniListService, 'listFeedActivities'>;

function toPublicUser(user: { id: string; name: string; image: string | null } | null) {
    return user ? { id: user.id, name: user.name, image: user.image } : null;
}

function toActivitySummary(
    activity: ActivityFeedRecord,
    actor: ReturnType<typeof toPublicUser>,
    subject: ReturnType<typeof toPublicUser>,
    commentCount = 0,
    reactionCount = 0,
) {
    return {
        id: activity.id,
        type: activity.type,
        actor,
        subject,
        target: activity.targetType && activity.targetId
            ? { type: activity.targetType, id: activity.targetId }
            : null,
        discussionId: activity.discussionId,
        commentCount,
        reactionCount,
        data: activity.data,
        occurredAt: activity.occurredAt.toISOString(),
    };
}

type SourceCursor = { occurredAt: string; id: string };
type MergedCursor = { app: SourceCursor | null; anilist: SourceCursor | null };
type MergedEntry = { source: 'app' | 'anilist'; sourceId: string; item: ReturnType<typeof toActivitySummary> | AniListFeedItem };

function decodeMergedCursor(rawId: string | undefined, occurredAt: Date | undefined): MergedCursor | null {
    if (!rawId) return { app: null, anilist: null };
    if (!rawId.startsWith('merge:')) {
        return occurredAt ? { app: { occurredAt: occurredAt.toISOString(), id: rawId }, anilist: null } : null;
    }
    try {
        const value: unknown = JSON.parse(decodeURIComponent(rawId.slice('merge:'.length)));
        if (typeof value !== 'object' || value === null) return null;
        const app = Reflect.get(value, 'app');
        const anilist = Reflect.get(value, 'anilist');
        const valid = (cursor: unknown): cursor is SourceCursor => typeof cursor === 'object' && cursor !== null
            && typeof Reflect.get(cursor, 'occurredAt') === 'string'
            && Number.isFinite(Date.parse(Reflect.get(cursor, 'occurredAt') as string))
            && typeof Reflect.get(cursor, 'id') === 'string';
        if ((app !== null && !valid(app)) || (anilist !== null && !valid(anilist))) return null;
        if (app === null && anilist === null) return null;
        return { app: app as SourceCursor | null, anilist: anilist as SourceCursor | null };
    } catch {
        return null;
    }
}

function entryCompare(left: MergedEntry, right: MergedEntry): number {
    const byTime = Date.parse(right.item.occurredAt) - Date.parse(left.item.occurredAt);
    if (byTime !== 0) return byTime;
    if (left.source !== right.source) return left.source === 'app' ? -1 : 1;
    return left.sourceId === right.sourceId ? 0 : left.sourceId > right.sourceId ? -1 : 1;
}

export function createActivityFeedModule(
    authMiddleware: ReturnType<typeof createAuthMiddleware>,
    activityFeedService: ActivityFeedServiceDependency,
    userService: ActivityFeedUserService,
    crewNowService?: ActivityFeedCrewNowService,
    discussionsService?: ActivityFeedDiscussionsService,
    reactionsService?: ActivityFeedReactionsService,
    callItService?: ActivityFeedCallItService,
    expenseService?: Pick<ExpenseService, 'getActivityTarget'>,
    aniListService?: ActivityFeedAniListService,
) {
    return new Elysia({ prefix: '/activity-feed', name: Modules.ACTIVITY_FEED })
        .use(authMiddleware)
        .get('/', async ({ user, query, status }) => {
            if (Boolean(query.beforeOccurredAt) !== Boolean(query.beforeId)) {
                return status(400, {
                    error: { status: 400, code: 'BAD_REQUEST', message: 'Both cursor fields are required' },
                });
            }
            const occurredAt = query.beforeOccurredAt ? new Date(query.beforeOccurredAt) : undefined;
            if (occurredAt && !Number.isFinite(occurredAt.getTime())) {
                return status(400, {
                    error: { status: 400, code: 'BAD_REQUEST', message: 'Invalid activity feed cursor' },
                });
            }
            const mergedCursor = decodeMergedCursor(query.beforeId, occurredAt);
            if (query.beforeId && !mergedCursor) {
                return status(400, { error: { status: 400, code: 'BAD_REQUEST', message: 'Invalid activity feed cursor' } });
            }
            const pageSize = query.limit ?? 20;
            const before = mergedCursor?.app
                ? { occurredAt: new Date(mergedCursor.app.occurredAt), id: mergedCursor.app.id }
                : undefined;
            const result = await activityFeedService.getFeed(
                user.id,
                { limit: aniListService ? 101 : pageSize + 1, before },
                async (viewerId, activity) => {
                    const profileId = activity.targetType === 'platform.profile'
                        ? activity.targetId
                        : activity.type === 'profile.birthday'
                            ? activity.subjectUserId
                            : null;
                    if (!profileId) {
                        if (activity.targetType === 'expenses.transaction' && activity.targetId && expenseService) return true;
                        if (activity.targetType === 'crewnow.post' && activity.targetId && crewNowService) {
                            const post = await crewNowService.getPostForActivity(viewerId, activity.targetId);
                            return post.ok;
                        }
                        if (activity.targetType === 'callit.prediction' && activity.targetId && callItService) {
                            return callItService.canViewPrediction(viewerId, activity.targetId);
                        }
                        return false;
                    }

                    const profile = await userService.getUserAsUser(viewerId, profileId);
                    return profile.ok;
                },
            );
            if (!result.ok) return status(result.error.status, { error: result.error });

            const appItems: ReturnType<typeof toActivitySummary>[] = [];
            for (const activity of result.value.items) {
                const profileId = activity.targetType === 'platform.profile'
                    ? activity.targetId
                    : activity.type === 'profile.birthday'
                        ? activity.subjectUserId
                        : null;
                if (!profileId) {
                    if (activity.type === 'expenses.transaction.created' && activity.targetId && expenseService) {
                        const target = await expenseService.getActivityTarget(activity.targetId);
                        if (!target.ok) return status(500, { error: target.error });
                        const actorResult = activity.actorUserId ? await userService.getUserAsUser(user.id, activity.actorUserId) : null;
                        const data = activity.data as import('./service').ActivityDataByType['expenses.transaction.created'];
                        const people = await Promise.all(data.people.map(async (person) => {
                            const result = await userService.getUserAsUser(user.id, person.id);
                            return result.ok ? { ...toPublicUser(result.value)!, deleted: false } : { ...person, image: null, deleted: true };
                        }));
                        const reactionCount = target.value && reactionsService
                            ? (await reactionsService.getCounts('expenses.transaction', [activity.targetId]))[activity.targetId] ?? 0 : 0;
                        appItems.push(Object.assign({}, toActivitySummary(activity, actorResult?.ok ? toPublicUser(actorResult.value) : null, null, 0, reactionCount), {
                            targetDeleted: !target.value, data: Object.assign({}, data, { people }),
                        }));
                        continue;
                    }
                    if (activity.targetType !== 'crewnow.post' || !activity.targetId || !crewNowService) {
                        if (activity.targetType === 'callit.prediction' && activity.targetId && callItService
                            && await callItService.canViewPrediction(user.id, activity.targetId)) {
                            const actorResult = activity.actorUserId
                                ? await userService.getUserAsUser(user.id, activity.actorUserId)
                                : null;
                            const subjectResult = activity.subjectUserId
                                ? await userService.getUserAsUser(user.id, activity.subjectUserId)
                                : null;
                            const commentCount = activity.discussionId && discussionsService
                                ? (await discussionsService.getMessageCounts([activity.discussionId]))[activity.discussionId] ?? 0
                                : 0;
                            const reactionCount = reactionsService
                                ? (await reactionsService.getCounts('callit.prediction', [activity.targetId]))[activity.targetId] ?? 0
                                : 0;
                            appItems.push(toActivitySummary(
                                activity,
                                actorResult?.ok ? toPublicUser(actorResult.value) : null,
                                subjectResult?.ok ? toPublicUser(subjectResult.value) : null,
                                commentCount,
                                reactionCount,
                            ));
                        }
                        continue;
                    }
                    const postResult = await crewNowService.getPostForActivity(user.id, activity.targetId);
                    if (!postResult.ok) continue;
                    const actorResult = activity.actorUserId
                        ? await userService.getUserAsUser(user.id, activity.actorUserId)
                        : null;
                    const commentCount = activity.discussionId && discussionsService
                        ? (await discussionsService.getMessageCounts([activity.discussionId]))[activity.discussionId] ?? 0
                        : 0;
                    const reactionCount = reactionsService
                        ? (await reactionsService.getCounts('crewnow.post', [activity.targetId]))[activity.targetId] ?? 0
                        : 0;
                    appItems.push({
                        ...toActivitySummary(
                            activity,
                            actorResult?.ok ? toPublicUser(actorResult.value) : null,
                            null,
                            commentCount,
                            reactionCount,
                        ),
                        data: Object.assign({}, activity.data, {
                            taggedUsers: await crewNowService.getActivityTaggedUsers(
                                user.id,
                                await crewNowService.getTagIdsForPost(activity.targetId),
                            ),
                        }),
                    });
                    continue;
                }

                const targetResult = await userService.getUserAsUser(user.id, profileId);
                if (!targetResult.ok) continue;

                const actorResult = activity.actorUserId
                    ? await userService.getUserAsUser(user.id, activity.actorUserId)
                    : null;
                const subjectResult = activity.subjectUserId
                    ? await userService.getUserAsUser(user.id, activity.subjectUserId)
                    : null;

                appItems.push(toActivitySummary(
                    activity,
                    actorResult?.ok ? toPublicUser(actorResult.value) : null,
                    subjectResult?.ok ? toPublicUser(subjectResult.value) : null,
                ));
            }

            if (!aniListService) {
                const pageItems = appItems.slice(0, pageSize);
                const last = pageItems[pageItems.length - 1];
                return {
                    items: pageItems,
                    nextCursor: last && (appItems.length > pageSize || result.value.nextCursor)
                        ? { occurredAt: last.occurredAt, id: last.id }
                        : null,
                };
            }

            const providerPage = await aniListService.listFeedActivities({
                limit: 100,
                ...(mergedCursor?.anilist ? { before: { occurredAt: new Date(mergedCursor.anilist.occurredAt), id: mergedCursor.anilist.id } } : {}),
            });
            if (!providerPage.ok) return status(providerPage.error.status, { error: providerPage.error });
            const appEntries: MergedEntry[] = appItems.map((item) => ({ source: 'app', sourceId: item.id, item }));
            const anilistEntries: MergedEntry[] = providerPage.value.items.map((item) => ({ source: 'anilist', sourceId: item.id, item }));
            const entries = [...appEntries, ...anilistEntries].sort(entryCompare);
            const pageEntries = entries.slice(0, pageSize);
            const last = pageEntries[pageEntries.length - 1];
            const appOnPage = pageEntries.filter((entry) => entry.source === 'app');
            const aniListOnPage = pageEntries.filter((entry) => entry.source === 'anilist');
            const moreApp = appItems.length > appOnPage.length || Boolean(result.value.nextCursor);
            const moreAniList = providerPage.value.hasMore || anilistEntries.length > aniListOnPage.length;
            const lastAppIndex = appOnPage.length > 0 ? appEntries.indexOf(appOnPage[appOnPage.length - 1]!) : -1;
            const lastAniListIndex = aniListOnPage.length > 0 ? anilistEntries.indexOf(aniListOnPage[aniListOnPage.length - 1]!) : -1;
            const nextApp: SourceCursor | null = lastAppIndex >= 0
                ? { occurredAt: appOnPage[appOnPage.length - 1]!.item.occurredAt, id: appOnPage[appOnPage.length - 1]!.sourceId }
                : mergedCursor?.app
                    ? mergedCursor.app
                    : null;
            const nextAniList: SourceCursor | null = lastAniListIndex >= 0
                ? { occurredAt: aniListOnPage[aniListOnPage.length - 1]!.item.occurredAt, id: aniListOnPage[aniListOnPage.length - 1]!.sourceId }
                : mergedCursor?.anilist
                    ? mergedCursor.anilist
                    : null;
            return {
                items: pageEntries.map((entry) => entry.item),
                nextCursor: last && (moreApp || moreAniList)
                    ? { occurredAt: last.item.occurredAt, id: `merge:${encodeURIComponent(JSON.stringify({ app: nextApp, anilist: nextAniList }))}` }
                    : null,
            };
        }, {
            query: t.Object({
                limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
                beforeOccurredAt: t.Optional(t.String()),
                beforeId: t.Optional(t.String()),
            }),
            auth: true,
        });
}