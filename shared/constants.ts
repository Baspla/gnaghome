export const Modules = {
    USER: 'user',
    AUTH: 'auth',
    REALTIME: 'realtime',
    ACTIVITY_FEED: 'activity-feed',
    DISCUSSIONS: 'discussions',
    REACTIONS: 'reactions',
    FILES: 'files',
    CUSTOM_EMOJI: 'custom-emoji',
    NOTIFICATIONS: 'notifications',
    CALL_IT: 'callit',
    ANILIST: 'anilist',
    DISCORD: 'discord',
    STEAM: 'steam',
    TASKS: 'tasks',
    WEBHOOKS: 'webhooks',
} as const;

export const RealtimeChannels = {
    PUBLIC: 'public',
} as const;

export type ModuleId = typeof Modules[keyof typeof Modules]; 

export const NotificationTypes = {
    GROUP_INVITE: 'GROUP_INVITE',
    POST_MENTION: 'POST_MENTION',
    SYSTEM_ALERT: 'SYSTEM_ALERT',
} as const;

export type NotificationType = typeof NotificationTypes[keyof typeof NotificationTypes];
