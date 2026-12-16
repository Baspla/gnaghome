import { Elysia, t } from 'elysia';
import { Modules } from '$shared/constants';
import type { createAuthMiddleware } from '../../platform/auth';
import type { SteamService } from './service';

export function createSteamModule(authMiddleware: ReturnType<typeof createAuthMiddleware>, service: Pick<SteamService, 'getSettings' | 'link' | 'unlink'>) {
    return new Elysia({ prefix: '/steam', name: Modules.STEAM }).use(authMiddleware)
        .get('/settings', async ({ user }) => service.getSettings(user.id), { auth: true })
        .put('/settings', async ({ user, body, status }) => {
            const result = await service.link(user.id, body.identifier, body.confirmSwitch);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { body: t.Object({ identifier: t.String({ minLength: 1, maxLength: 128 }), confirmSwitch: t.Optional(t.Boolean()) }), auth: true })
        .delete('/settings', async ({ user }) => { await service.unlink(user.id); return { success: true }; }, { auth: true });
}
