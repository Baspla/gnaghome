import { Elysia, t } from 'elysia';
import type { createAuthMiddleware } from '../auth';
import type { DashboardPreferencesService } from './service';
export function createDashboardModule(auth: ReturnType<typeof createAuthMiddleware>, service: Pick<DashboardPreferencesService, 'getPreferences' | 'updatePreferences'>) {
    return new Elysia({ prefix: '/dashboard', name: 'dashboard' }).use(auth)
        .get('/preferences', async ({ user, status }) => {
            const result = await service.getPreferences(user.id);
            return result.ok ? result.value : status(result.error.status, { error: result.error });
        }, { auth: true })
        .put('/preferences', async ({ user, body, status }) => {
            const result = await service.updatePreferences(user.id, body.sections);
            return result.ok ? result.value : status(result.error.status, { error: result.error });
        }, { auth: true, body: t.Object({ sections: t.Array(t.Object({ id: t.String(), visible: t.Boolean() }), { maxItems: 100 }) }) });
}
