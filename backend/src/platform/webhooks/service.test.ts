import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { webhookConfiguration } from './schema';
import { WebhooksService, type WebhookDefinition } from './service';

const definitions: readonly WebhookDefinition[] = [
    { id: 'crewnow.daily-reminder', appId: 'crewnow', label: 'Tägliche Erinnerung', description: 'Erinnerung' },
    { id: 'anilist.activity-update', appId: 'anilist', label: 'Neue Aktivitäten', description: 'Aktivitäten' },
];

describe('WebhooksService', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let fetcher: ReturnType<typeof mock>;
    let service: WebhooksService;

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        fetcher = mock(async () => new Response(null, { status: 204 }));
        service = new WebhooksService(database.db, definitions, fetcher as never, () => new Date('2026-05-01T12:00:00.000Z'));
    });

    afterEach(() => database.close());

    it('lists app-registered webhooks without disclosing their configured URLs', async () => {
        await service.updateConfiguration('crewnow.daily-reminder', 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC');

        const result = await service.getConfigurations();

        expect(result).toMatchObject({
            ok: true,
            value: [
                { id: 'crewnow.daily-reminder', appId: 'crewnow', configured: true, lastTriggeredAt: null },
                { id: 'anilist.activity-update', appId: 'anilist', configured: false, lastTriggeredAt: null },
            ],
        });
        expect(JSON.stringify(result)).not.toContain('secret-token');
    });

    it('does not make a request or record a trigger when the URL is not configured', async () => {
        expect(await service.trigger('crewnow.daily-reminder', { content: 'Erinnerung' }))
            .toMatchObject({ ok: true, value: { triggered: false } });
        expect(fetcher).not.toHaveBeenCalled();
        expect(await database.db.select().from(webhookConfiguration)).toHaveLength(0);
    });

    it('sends app-provided content and records the trigger time without exposing the URL', async () => {
        await service.updateConfiguration('crewnow.daily-reminder', 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC');

        expect(await service.trigger('crewnow.daily-reminder', { content: 'App-eigener Inhalt' }))
            .toMatchObject({ ok: true, value: { triggered: true } });

        expect(fetcher).toHaveBeenCalledWith(
            'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ content: 'App-eigener Inhalt', allowed_mentions: { parse: [] } }),
            }),
        );
        expect(await service.getConfigurations()).toMatchObject({
            ok: true,
            value: [
                { id: 'crewnow.daily-reminder', configured: true, lastTriggeredAt: new Date('2026-05-01T12:00:00.000Z') },
                { id: 'anilist.activity-update', configured: false, lastTriggeredAt: null },
            ],
        });
    });

    it('validates registered IDs, URL format, and Discord payload limits', async () => {
        expect(await service.updateConfiguration('unknown', 'https://discord.com/api/webhooks/123/token'))
            .toMatchObject({ ok: false, error: { status: 404 } });
        expect(await service.updateConfiguration('crewnow.daily-reminder', 'http://discord.com/api/webhooks/123/token'))
            .toMatchObject({ ok: false, error: { status: 400 } });
        expect(await service.updateConfiguration('crewnow.daily-reminder', 'https://example.com/hook'))
            .toMatchObject({ ok: false, error: { status: 400 } });

        await service.updateConfiguration('crewnow.daily-reminder', 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC');
        await service.trigger('crewnow.daily-reminder', { content: 'Erinnerung' });
        expect(await service.updateConfiguration('crewnow.daily-reminder', null))
            .toMatchObject({ ok: true, value: { configured: false, lastTriggeredAt: new Date('2026-05-01T12:00:00.000Z') } });
        fetcher.mockClear();
        expect(await service.trigger('crewnow.daily-reminder', { content: 'Erinnerung' }))
            .toMatchObject({ ok: true, value: { triggered: false } });
        expect(fetcher).not.toHaveBeenCalled();
    });
});