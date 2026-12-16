import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { err, ok } from '../../lib/result';
import { TasksService } from '../../platform/tasks/service';
import type { SteamService } from './service';
import { registerSteamTasks, setupSteamTasks, STEAM_SYNC_TASK, STEAM_SYNC_SCHEDULE_KEY } from './tasks';

describe('Steam tasks', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let tasks: TasksService;
    let sync: ReturnType<typeof mock>;
    let service: SteamService;
    beforeEach(async () => {
        database = await createDatabase(':memory:'); tasks = new TasksService(database.db);
        sync = mock(async () => ok({ accountsSynced: 1, activitiesAdded: 1 })); service = { syncLinkedAccounts: sync } as unknown as SteamService;
    });
    afterEach(() => database.close());
    it('registers the sync worker and persists the five minute schedule', async () => {
        registerSteamTasks(tasks, service); await setupSteamTasks(tasks);
        await tasks.enqueueTask(STEAM_SYNC_TASK, {}, { id: 'steam-test' });
        expect(await tasks.runOnce()).toMatchObject({ ok: true, value: { status: 'succeeded' } });
        expect(sync).toHaveBeenCalledTimes(1);
        expect(await tasks.getTaskState()).toMatchObject({ ok: true, value: { schedules: [{ scheduleKey: STEAM_SYNC_SCHEDULE_KEY, cronExpression: '*/5 * * * *' }] } });
    });
    it('retries when the sync reports an error', async () => {
        sync.mockImplementation(async () => err({ status: 500, code: 'INTERNAL_ERROR', message: 'Steam sync failed' }));
        registerSteamTasks(tasks, service);
        await tasks.enqueueTask(STEAM_SYNC_TASK, {});
        expect(await tasks.runOnce()).toMatchObject({ ok: true, value: { status: 'queued', attempts: 1 } });
        expect(await tasks.getTaskState()).toMatchObject({ ok: true, value: { tasks: [{ lastError: 'Steam sync failed' }] } });
    });

});
