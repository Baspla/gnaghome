import type { WebhookDefinition } from '../../platform/webhooks/service';

export const CREWNOW_WEBHOOK_DEFINITIONS: readonly WebhookDefinition[] = [
    {
        id: 'crewnow.daily-reminder',
        appId: 'crewnow',
        label: 'Tägliche CrewNow-Erinnerung',
        description: 'Erhält dieselbe tägliche Erinnerung, die an Personen ohne heutigen CrewNow gesendet wird.',
    },
];