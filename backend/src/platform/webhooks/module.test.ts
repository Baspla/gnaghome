import { beforeEach, describe, expect, it } from 'bun:test';
import { Elysia } from 'elysia';
import { createAuthMiddleware } from '../auth';
import { createDatabase } from '../../db/connection';
import { WebhooksService, type WebhookDefinition } from './service';
import { createWebhooksModule } from './module';

describe('webhooks admin HTTP module', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let service: WebhooksService;
    let authenticated = true;
    let admin = false;

    function app() {
        const auth = createAuthMiddleware(
            async () => authenticated ? {
                user: {
                    id: 'viewer', createdAt: new Date(), updatedAt: new Date(), name: 'Viewer',
                    email: 'viewer@example.test', emailVerified: true,
                    groups: admin ? '["admins"]' : '[]', image: null,
                },
                session: { id: 'session-1' },
            } : null,
            async () => new Response('auth'),
            'admins',
        );
        return new Elysia().use(createWebhooksModule(auth, service));
    }

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        const definitions: readonly WebhookDefinition[] = [
            { id: 'crewnow.daily-reminder', appId: 'crewnow', label: 'Tägliche Erinnerung', description: 'Erinnerung' },
        ];
        service = new WebhooksService(database.db, definitions, async () => new Response(null, { status: 204 }));
        authenticated = true;
        admin = false;
    });

    it('requires admin access, saves a URL, and omits it from all API responses', async () => {
        expect((await app().handle(new Request('http://localhost/admin/webhooks'))).status).toBe(403);
        expect((await app().handle(new Request('http://localhost/admin/webhooks/crewnow.daily-reminder', {
            method: 'PUT', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url: 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC' }),
        }))).status).toBe(403);

        admin = true;
        const saved = await app().handle(new Request('http://localhost/admin/webhooks/crewnow.daily-reminder', {
            method: 'PUT', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url: 'https://discord.com/api/webhooks/12345678901234567/secret-token-01234567890ABC' }),
        }));
        expect(saved.status).toBe(200);
        expect(await saved.text()).not.toContain('secret-token');

        const listed = await app().handle(new Request('http://localhost/admin/webhooks'));
        expect(listed.status).toBe(200);
        const listingBody = await listed.text();
        expect(listingBody).toMatch(/"configured":true/);
        expect(listingBody).not.toContain('secret-token');

        authenticated = false;
        expect((await app().handle(new Request('http://localhost/admin/webhooks'))).status).toBe(401);
    });
});