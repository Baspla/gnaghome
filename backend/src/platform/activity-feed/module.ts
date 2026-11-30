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

type ActivityFeedUserService = Pick<UserService, 'getUserAsUser'>;
type ActivityFeedServiceDependency = Pick<ActivityFeedService, 'getFeed'>;
type ActivityFeedCrewNowService = Pick<CrewNowService, 'getPostForActivity' | 'getActivityTaggedUsers' | 'getTagIdsForPost'>;
type ActivityFeedDiscussionsService = Pick<DiscussionsService, 'getMessageCounts'>;
type ActivityFeedReactionsService = Pick<ReactionsService, 'getCounts'>;
type ActivityFeedCallItService = Pick<CallItService, 'canViewPrediction'>;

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

export function createActivityFeedModule(
    authMiddleware: ReturnType<typeof createAuthMiddleware>,
    activityFeedService: ActivityFeedServiceDependency,
    userService: ActivityFeedUserService,
    crewNowService?: ActivityFeedCrewNowService,
    discussionsService?: ActivityFeedDiscussionsService,
    reactionsService?: ActivityFeedReactionsService,
    callItService?: ActivityFeedCallItService,
    expenseService?: Pick<ExpenseService, 'getActivityTarget'>,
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
            const before = occurredAt && query.beforeId
                ? { occurredAt, id: query.beforeId }
                : undefined;
            const result = await activityFeedService.getFeed(
                user.id,
                { limit: query.limit, before },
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

            const items: ReturnType<typeof toActivitySummary>[] = [];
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
                        items.push(Object.assign({}, toActivitySummary(activity, actorResult?.ok ? toPublicUser(actorResult.value) : null, null, 0, reactionCount), {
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
                            items.push(toActivitySummary(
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
                    items.push({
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

                items.push(toActivitySummary(
                    activity,
                    actorResult?.ok ? toPublicUser(actorResult.value) : null,
                    subjectResult?.ok ? toPublicUser(subjectResult.value) : null,
                ));
            }

            return {
                items,
                nextCursor: result.value.nextCursor
                    ? {
                        occurredAt: result.value.nextCursor.occurredAt.toISOString(),
                        id: result.value.nextCursor.id,
                    }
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