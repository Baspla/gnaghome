import { t } from 'elysia';

const EventBaseSchema = {
    id: t.String({ minLength: 1 }),
    occurredAt: t.String({ format: 'date-time' }),
    action: t.Union([t.Literal('CREATED'), t.Literal('UPDATED'), t.Literal('DELETED')]),
    entityId: t.String({ minLength: 1 }),
    data: t.Optional(t.Never()),
};

export const PlatformEventActionSchema = t.Union([
    t.Literal('CREATED'),
    t.Literal('UPDATED'),
    t.Literal('DELETED'),
]);
export type PlatformEventAction = typeof PlatformEventActionSchema.static;

export const DashboardPreferencesChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('dashboard.preferences.changed'),
});
export type DashboardPreferencesChangedEvent = typeof DashboardPreferencesChangedEventSchema.static;

export const ActivityFeedChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('activity-feed.changed'),
});
export type ActivityFeedChangedEvent = typeof ActivityFeedChangedEventSchema.static;

export const DiscussionChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('discussion.changed'),
});
export type DiscussionChangedEvent = typeof DiscussionChangedEventSchema.static;

export const ReactionChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('reaction.changed'),
});
export type ReactionChangedEvent = typeof ReactionChangedEventSchema.static;

export const NotificationSettingsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('notification-settings.changed'),
});
export type NotificationSettingsChangedEvent = typeof NotificationSettingsChangedEventSchema.static;

export const CustomEmojisChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('custom-emojis.changed'),
});
export type CustomEmojisChangedEvent = typeof CustomEmojisChangedEventSchema.static;

export const CrewNowPreferencesChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('crewnow.preferences.changed'),
});
export type CrewNowPreferencesChangedEvent = typeof CrewNowPreferencesChangedEventSchema.static;

export const CrewNowPostChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('crewnow.post.changed'),
});
export type CrewNowPostChangedEvent = typeof CrewNowPostChangedEventSchema.static;

export const CrewNowTimelineChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('crewnow.timeline.changed'),
});
export type CrewNowTimelineChangedEvent = typeof CrewNowTimelineChangedEventSchema.static;

export const CrewNowUserStatsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('crewnow.user-stats.changed'),
});
export type CrewNowUserStatsChangedEvent = typeof CrewNowUserStatsChangedEventSchema.static;

export const UserProfileChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('user.profile.changed'),
});
export type UserProfileChangedEvent = typeof UserProfileChangedEventSchema.static;

export const CallItPredictionChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('callit.prediction.changed'),
});
export type CallItPredictionChangedEvent = typeof CallItPredictionChangedEventSchema.static;

export const CallItUserStatsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('callit.user-stats.changed'),
});
export type CallItUserStatsChangedEvent = typeof CallItUserStatsChangedEventSchema.static;

export const CallItTrackerChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('callit.tracker.changed'),
});
export type CallItTrackerChangedEvent = typeof CallItTrackerChangedEventSchema.static;

export const CallItSettingsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('callit.settings.changed'),
});
export type CallItSettingsChangedEvent = typeof CallItSettingsChangedEventSchema.static;

export const CallItPreferencesChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('callit.preferences.changed'),
});
export type CallItPreferencesChangedEvent = typeof CallItPreferencesChangedEventSchema.static;

export const ExpensesChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('expenses.changed'),
});
export type ExpensesChangedEvent = typeof ExpensesChangedEventSchema.static;

export const AniListSettingsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('anilist.settings.changed'),
});
export type AniListSettingsChangedEvent = typeof AniListSettingsChangedEventSchema.static;

export const SteamSettingsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('steam.settings.changed'),
});
export type SteamSettingsChangedEvent = typeof SteamSettingsChangedEventSchema.static;

export const AniListUserStatsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('anilist.user-stats.changed'),
});
export type AniListUserStatsChangedEvent = typeof AniListUserStatsChangedEventSchema.static;

export const DiscordSettingsChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('discord.settings.changed'),
});
export type DiscordSettingsChangedEvent = typeof DiscordSettingsChangedEventSchema.static;

export const StatsSettingsChangedEventSchema = t.Object({ ...EventBaseSchema, type: t.Literal('stats.settings.changed') });
export type StatsSettingsChangedEvent = typeof StatsSettingsChangedEventSchema.static;

export const StatsChangedEventSchema = t.Object({ ...EventBaseSchema, type: t.Literal('stats.changed') });
export type StatsChangedEvent = typeof StatsChangedEventSchema.static;

export const WebhooksChangedEventSchema = t.Object({
    ...EventBaseSchema,
    type: t.Literal('webhooks.changed'),
});
export type WebhooksChangedEvent = typeof WebhooksChangedEventSchema.static;

/** Discriminated union of thin, actionable platform events sent through Centrifugo. */
export const PlatformEventSchema = t.Union([
    DashboardPreferencesChangedEventSchema,
    ActivityFeedChangedEventSchema,
    DiscussionChangedEventSchema,
    ReactionChangedEventSchema,
    NotificationSettingsChangedEventSchema,
    CustomEmojisChangedEventSchema,
    CrewNowPreferencesChangedEventSchema,
    CrewNowPostChangedEventSchema,
    CrewNowTimelineChangedEventSchema,
    CrewNowUserStatsChangedEventSchema,
    UserProfileChangedEventSchema,
    CallItPredictionChangedEventSchema,
    CallItUserStatsChangedEventSchema,
    CallItTrackerChangedEventSchema,
    CallItSettingsChangedEventSchema,
    CallItPreferencesChangedEventSchema,
    ExpensesChangedEventSchema,
    AniListSettingsChangedEventSchema,
    SteamSettingsChangedEventSchema,
    AniListUserStatsChangedEventSchema,
    DiscordSettingsChangedEventSchema,
    StatsChangedEventSchema,
    StatsSettingsChangedEventSchema,
    WebhooksChangedEventSchema,
]);

export type PlatformEvent = typeof PlatformEventSchema.static;

export const PLATFORM_EVENT_TYPES = [
    'dashboard.preferences.changed',
    'activity-feed.changed',
    'discussion.changed',
    'reaction.changed',
    'notification-settings.changed',
    'custom-emojis.changed',
    'crewnow.preferences.changed',
    'crewnow.post.changed',
    'crewnow.timeline.changed',
    'crewnow.user-stats.changed',
    'user.profile.changed',
    'callit.prediction.changed',
    'callit.user-stats.changed',
    'callit.tracker.changed',
    'callit.settings.changed',
    'callit.preferences.changed',
    'expenses.changed',
    'anilist.settings.changed',
    'steam.settings.changed',
    'anilist.user-stats.changed',
    'discord.settings.changed',
    'stats.changed',
    'stats.settings.changed',
    'webhooks.changed',
] as const satisfies readonly PlatformEvent['type'][];
