import { Elysia } from 'elysia';
import type { createAuthMiddleware } from '../auth';
import type { DatabaseOverviewService } from './service';

export function createDatabaseOverviewModule(auth: ReturnType<typeof createAuthMiddleware>, service: Pick<DatabaseOverviewService, 'listTables'>) {
    return new Elysia({ prefix: '/admin/database', name: 'database-overview' }).use(auth)
        .get('/', async ({ user, status }) => {
            if (!user.isAdmin) return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren können die Datenbankübersicht sehen.' } });
            const result = await service.listTables();
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true });
}
