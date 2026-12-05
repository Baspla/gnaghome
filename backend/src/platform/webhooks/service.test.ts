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
        expect(await service.trigger('crewnow.daily-reminder', { content: 'x'.repeat(2001) }))
            .toMatchObject({ ok: false, error: { status: 400 } });
        expect(fetcher).not.toHaveBeenCalled();
    });

    it('accepts valid link-button components and rejects malformed action rows', async () => {
        await service.updateConfiguration('crewnow.daily-reminder', 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC');
        const components = [{
            type: 1 as const,
            components: [{ type: 2 as const, style: 5 as const, label: 'Jetzt erstellen', url: 'https://gnaghome.example.com/crewnow/create' }],
        }];

        expect(await service.trigger('crewnow.daily-reminder', { components }))
            .toMatchObject({ ok: true, value: { triggered: true } });
        expect(fetcher.mock.calls[fetcher.mock.calls.length - 1]?.[1].body).toContain('https://gnaghome.example.com/crewnow/create');
        expect(await service.trigger('crewnow.daily-reminder', {
            content: 'Ungültig',
            components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Aktion', url: 'https://example.com' }] }],
        } as never)).toMatchObject({ ok: false, error: { status: 400 } });
    });

    it('allows a localhost HTTP link button for local development', async () => {
        await service.updateConfiguration('crewnow.daily-reminder', 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC');

        expect(await service.trigger('crewnow.daily-reminder', {
            content: 'Reminder',
            components: [{
                type: 1,
                components: [{ type: 2, style: 5, label: 'Zu CrewNow', url: 'http://localhost:5173/crewnow/create' }],
            }],
        })).toMatchObject({ ok: true, value: { triggered: true } });
    });

    it('records an attempted delivery even when Discord rejects the request and lets admins clear the URL', async () => {
        await service.updateConfiguration('crewnow.daily-reminder', 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC');
        fetcher.mockImplementation(async () => new Response('invalid payload', { status: 400 }));

        expect(await service.trigger('crewnow.daily-reminder', { content: 'Erinnerung' }))
            .toMatchObject({ ok: false, error: { status: 500 } });
        expect(await service.getConfigurations()).toMatchObject({
            ok: true,
            value: [
                { id: 'crewnow.daily-reminder', configured: true, lastTriggeredAt: new Date('2026-05-01T12:00:00.000Z') },
                { id: 'anilist.activity-update', configured: false, lastTriggeredAt: null },
            ],
        });

        expect(await service.updateConfiguration('crewnow.daily-reminder', null))
            .toMatchObject({ ok: true, value: { configured: false, lastTriggeredAt: new Date('2026-05-01T12:00:00.000Z') } });
        fetcher.mockClear();
        expect(await service.trigger('crewnow.daily-reminder', { content: 'Erinnerung' }))
            .toMatchObject({ ok: true, value: { triggered: false } });
        expect(fetcher).not.toHaveBeenCalled();
    });
});