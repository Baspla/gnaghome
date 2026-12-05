import { Elysia, t } from 'elysia';
import { Modules } from '$shared/constants';
import type { createAuthMiddleware } from '../auth';
import type { WebhooksService } from './service';

type Service = Pick<WebhooksService, 'getConfigurations' | 'updateConfiguration'>;

export function createWebhooksModule(
    authMiddleware: ReturnType<typeof createAuthMiddleware>,
    service: Service,
) {
    return new Elysia({ prefix: '/admin/webhooks', name: Modules.WEBHOOKS })
        .use(authMiddleware)
        .get('/', async ({ user, status }) => {
            if (!user.isAdmin) return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren können Webhooks verwalten.' } });
            const result = await service.getConfigurations();
            if (!result.ok) return status(result.error.status, { error: result.error });
            return { items: result.value.map((item) => ({
                ...item,
                lastTriggeredAt: item.lastTriggeredAt?.toISOString() ?? null,
            })) };
        }, { auth: true })
        .put('/:webhookId', async ({ user, params, body, status }) => {
            if (!user.isAdmin) return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren können Webhooks verwalten.' } });
            const result = await service.updateConfiguration(params.webhookId, body.url);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return {
                ...result.value,
                lastTriggeredAt: result.value.lastTriggeredAt?.toISOString() ?? null,
            };
        }, {
            params: t.Object({ webhookId: t.String({ minLength: 1, maxLength: 128 }) }),
            body: t.Object({ url: t.Union([t.String({ maxLength: 2048 }), t.Null()]) }),
            auth: true,
        });
}