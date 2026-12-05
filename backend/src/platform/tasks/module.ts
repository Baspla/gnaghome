import { Elysia, t } from 'elysia';
import { Modules } from '$shared/constants';
import type { createAuthMiddleware } from '../auth';
import type { TasksService } from './service';

type TasksServiceDependency = Pick<TasksService, 'getScheduledTaskState' | 'triggerScheduleNow'>;

export function createTasksModule(
    authMiddleware: ReturnType<typeof createAuthMiddleware>,
    service: TasksServiceDependency,
) {
    return new Elysia({ prefix: '/admin/tasks', name: Modules.TASKS })
        .use(authMiddleware)
        .get('/', async ({ user, status }) => {
            if (!user.isAdmin) {
                return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren können geplante Aufgaben verwalten.' } });
            }
            const result = await service.getScheduledTaskState();
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true })
        .post('/:scheduleKey/run', async ({ user, params, status }) => {
            if (!user.isAdmin) {
                return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren können geplante Aufgaben ausführen.' } });
            }
            const result = await service.triggerScheduleNow(params.scheduleKey);
            if (!result.ok) return status(result.error.status, { error: result.error });
            const { payload: _payload, ...task } = result.value;
            return status(202, task);
        }, {
            params: t.Object({ scheduleKey: t.String({ minLength: 1, maxLength: 128 }) }),
            auth: true,
        });
}