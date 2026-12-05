import type { WebhookDefinition } from '../../platform/webhooks/service';

export const ANILIST_WEBHOOK_DEFINITIONS: readonly WebhookDefinition[] = [
    {
        id: 'anilist.activity-update',
        appId: 'anilist',
        label: 'Neue AniList-Aktivitäten',
        description: 'Erhält eine zusammengefasste Nachricht pro Synchronisierungslauf mit neuen Aktivitäten.',
    },
];