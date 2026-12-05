import { Elysia, t } from 'elysia';
import { Modules } from '$shared/constants';
import type { createAuthMiddleware } from '../../platform/auth';
import type { AniListService } from './service';

type Service = Pick<AniListService, 'getAccountSettings' | 'linkAccount' | 'unlinkAccount' | 'getProfileStatistics'>;

export function createAniListModule(
    authMiddleware: ReturnType<typeof createAuthMiddleware>,
    service: Service,
) {
    return new Elysia({ prefix: '/anilist', name: Modules.ANILIST })
        .use(authMiddleware)
        .get('/settings', async ({ user, status }) => {
            const result = await service.getAccountSettings(user.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true })
        .put('/settings', async ({ user, body, status }) => {
            const result = await service.linkAccount(user.id, body.username, body.confirmSwitch);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, {
            body: t.Object({
                username: t.String({ minLength: 1, maxLength: 64 }),
                confirmSwitch: t.Optional(t.Boolean()),
            }),
            auth: true,
        })
        .delete('/settings', async ({ user, status }) => {
            const result = await service.unlinkAccount(user.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return { success: true };
        }, { auth: true })
        .get('/users/:id/statistics', async ({ user, params, status }) => {
            const result = await service.getProfileStatistics(params.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, {
            params: t.Object({ id: t.String({ minLength: 1, maxLength: 128 }) }),
            auth: true,
        });
}