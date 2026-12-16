import { Elysia, t } from 'elysia';
import { Modules } from '$shared/constants';
import type { createAuthMiddleware } from '../../platform/auth';
import type { DiscordService } from './service';

type Service = Pick<DiscordService, 'getAccountSettings' | 'linkAccount' | 'unlinkAccount'>;
export function createDiscordModule(authMiddleware: ReturnType<typeof createAuthMiddleware>, service: Service) {
    return new Elysia({ prefix: '/discord', name: Modules.DISCORD }).use(authMiddleware)
        .get('/settings', async ({ user, status }) => {
            const result = await service.getAccountSettings(user.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true })
        .put('/settings', async ({ user, body, status }) => {
            const result = await service.linkAccount(user.id, body.identifier, body.confirmSwitch);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { body: t.Object({ identifier: t.String({ minLength: 17, maxLength: 20 }), confirmSwitch: t.Optional(t.Boolean()) }), auth: true })
        .delete('/settings', async ({ user, status }) => {
            const result = await service.unlinkAccount(user.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return { success: true };
        }, { auth: true });
}
