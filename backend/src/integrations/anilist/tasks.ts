import type { TasksService } from '../../platform/tasks/service';
import type { AniListService } from './service';

declare module '../../platform/tasks/service' {
    interface TaskPayloadMap {
        'anilist.sync': Record<string, never>;
        'anilist.retention': Record<string, never>;
    }
}

export const ANILIST_SYNC_TASK = 'anilist.sync';
export const ANILIST_SYNC_SCHEDULE_KEY = 'anilist.activity-sync';
export const ANILIST_RETENTION_TASK = 'anilist.retention';
export const ANILIST_RETENTION_SCHEDULE_KEY = 'anilist.cache-retention';

export function registerAniListTasks(tasks: TasksService, service: AniListService): void {
    tasks.registerWorker(ANILIST_SYNC_TASK, async () => {
        const result = await service.syncLinkedAccounts();
        if (!result.ok) throw new Error(result.error.message);
    });
    tasks.registerWorker(ANILIST_RETENTION_TASK, async () => {
        const result = await service.cleanupExpiredCache();
        if (!result.ok) throw new Error(result.error.message);
    });
}

export async function setupAniListTasks(tasks: TasksService): Promise<void> {
    const syncSchedule = await tasks.scheduleTask(
        ANILIST_SYNC_SCHEDULE_KEY,
        ANILIST_SYNC_TASK,
        {},
        '*/15 * * * *',
    );
    if (!syncSchedule.ok) throw new Error(syncSchedule.error.message);
    const retentionSchedule = await tasks.scheduleTask(
        ANILIST_RETENTION_SCHEDULE_KEY,
        ANILIST_RETENTION_TASK,
        {},
        '17 * * * *',
    );
    if (!retentionSchedule.ok) throw new Error(retentionSchedule.error.message);
    const queued = await tasks.enqueueTask(ANILIST_RETENTION_TASK, {}, {
        id: `anilist-retention-startup-${new Date().toISOString().slice(0, 13)}`,
        sourceScheduleKey: ANILIST_RETENTION_SCHEDULE_KEY,
    });
    if (!queued.ok) throw new Error(queued.error.message);
}