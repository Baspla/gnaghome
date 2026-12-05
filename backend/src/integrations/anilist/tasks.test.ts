import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { ok } from '../../lib/result';
import { TasksService } from '../../platform/tasks/service';
import type { AniListService } from './service';
import {
    ANILIST_RETENTION_SCHEDULE_KEY,
    ANILIST_RETENTION_TASK,
    ANILIST_SYNC_SCHEDULE_KEY,
    ANILIST_SYNC_TASK,
    registerAniListTasks,
    setupAniListTasks,
} from './tasks';

describe('AniList tasks', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let tasks: TasksService;
    let syncLinkedAccounts: ReturnType<typeof mock>;
    let cleanupExpiredCache: ReturnType<typeof mock>;
    let service: AniListService;

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        tasks = new TasksService(database.db);
        syncLinkedAccounts = mock(async () => ok({ accountsSynced: 1, activitiesAdded: 2 }));
        cleanupExpiredCache = mock(async () => ok({ activities: 0, statistics: 0 }));
        service = { syncLinkedAccounts, cleanupExpiredCache } as unknown as AniListService;
    });

    afterEach(() => database.close());

    it('registers idempotent sync and retention workers', async () => {
        registerAniListTasks(tasks, service);
        await tasks.enqueueTask(ANILIST_SYNC_TASK, {}, { id: 'anilist-sync-test' });
        expect(await tasks.runOnce()).toMatchObject({ ok: true, value: { status: 'succeeded' } });
        expect(syncLinkedAccounts).toHaveBeenCalledTimes(1);

        await tasks.enqueueTask(ANILIST_RETENTION_TASK, {}, { id: 'anilist-retention-test' });
        expect(await tasks.runOnce()).toMatchObject({ ok: true, value: { status: 'succeeded' } });
        expect(cleanupExpiredCache).toHaveBeenCalledTimes(1);
    });

    it('sets up recurring 15-minute sync and hourly cache retention schedules', async () => {
        registerAniListTasks(tasks, service);
        await setupAniListTasks(tasks);
        const state = await tasks.getTaskState();
        expect(state.ok).toBe(true);
        if (!state.ok) return;
        expect(state.value.schedules.map(({ scheduleKey, cronExpression }) => [scheduleKey, cronExpression])).toEqual([
            [ANILIST_SYNC_SCHEDULE_KEY, '*/15 * * * *'],
            [ANILIST_RETENTION_SCHEDULE_KEY, '17 * * * *'],
        ]);
        expect(state.value.tasks.map(({ taskType, status, sourceScheduleKey }) => [taskType, status, sourceScheduleKey])).toEqual([
            [ANILIST_RETENTION_TASK, 'queued', ANILIST_RETENTION_SCHEDULE_KEY],
        ]);
    });
});