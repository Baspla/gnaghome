import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../../db/connection';
import { task, taskSchedule } from './schema';
import { TasksService, type TaskPayloadMap } from './service';

type TestTaskPayloads = TaskPayloadMap & {
    'test.collect': { value: string };
};

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
    if (!result.ok) throw result.error;
    return result.value;
}

describe('TasksService', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let now: Date;
    let service: TasksService<TestTaskPayloads>;

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        now = new Date('2026-01-01T00:00:00.000Z');
        service = new TasksService<TestTaskPayloads>(database.db, { clock: () => new Date(now) });
    });

    afterEach(() => database.close());

    it('durably enqueues work and runs its registered worker', async () => {
        const handled: string[] = [];
        service.registerWorker('test.collect', async ({ value }) => { handled.push(value); });
        const enqueued = await service.enqueueTask('test.collect', { value: 'hello' });

        expect(enqueued.ok).toBe(true);
        if (!enqueued.ok) return;
        expect(enqueued.value.status).toBe('queued');

        const run = await service.runOnce();
        expect(run).toMatchObject({ ok: true, value: { status: 'succeeded', attempts: 1 } });
        expect(handled).toEqual(['hello']);
        expect(unwrap(await service.getTaskState()).tasks).toMatchObject([
            { id: enqueued.value.id, taskType: 'test.collect', status: 'succeeded', attempts: 1 },
        ]);
    });

    it('passes the original scheduled time to retries', async () => {
        const scheduledTimes: Array<Date | null> = [];
        service.registerWorker('test.collect', async (_payload, context) => {
            scheduledTimes.push(context.scheduledFor);
            if (scheduledTimes.length === 1) throw new Error('retry');
        });
        unwrap(await service.scheduleTask('collect', 'test.collect', { value: 'x' }, '*/5 * * * *'));
        now = new Date('2026-01-01T00:05:00Z');
        await service.runOnce();
        now = new Date('2026-01-01T00:06:00Z');
        await service.runOnce();
        expect(scheduledTimes).toEqual([new Date('2026-01-01T00:05:00Z'), new Date('2026-01-01T00:05:00Z')]);
    });

    it('supports stable caller-supplied task IDs for idempotent scheduled work', async () => {
        const first = await service.enqueueTask('test.collect', { value: 'once' }, { id: 'stable-delivery-id', runAt: new Date('2026-01-01T10:00:00.000Z') });
        const retry = await service.enqueueTask('test.collect', { value: 'duplicate' }, { id: 'stable-delivery-id', runAt: new Date('2026-01-01T10:00:00.000Z') });

        expect(first).toMatchObject({ ok: true, value: { id: 'stable-delivery-id', payload: '{"value":"once"}' } });
        expect(retry).toMatchObject({ ok: true, value: { id: 'stable-delivery-id', payload: '{"value":"once"}' } });
        expect(await database.db.select().from(task).where(eq(task.id, 'stable-delivery-id'))).toHaveLength(1);
    });

    it('retries a failed worker up to the configured attempt limit and retains the error', async () => {
        let attempts = 0;
        service.registerWorker('test.collect', async () => { attempts++; throw new Error('temporarily unavailable'); });
        const enqueued = await service.enqueueTask('test.collect', { value: 'retry' }, { maxAttempts: 2 });
        expect(enqueued.ok).toBe(true);

        await service.runOnce();
        expect(unwrap(await service.getTaskState()).tasks[0]).toMatchObject({
            status: 'queued', attempts: 1, lastError: 'temporarily unavailable',
        });

        now = new Date(now.getTime() + 60_000);
        await service.runOnce();
        expect(attempts).toBe(2);
        expect(unwrap(await service.getTaskState()).tasks[0]).toMatchObject({
            status: 'failed', attempts: 2, lastError: 'temporarily unavailable',
        });
    });

    it('creates recurring schedules, enqueues due occurrences once, and advances their next run', async () => {
        service.registerWorker('test.collect', async () => {});
        const created = await service.scheduleTask('daily-collector', 'test.collect', { value: 'scheduled' }, '0 0 * * *');

        expect(created.ok).toBe(true);
        if (!created.ok) return;
        expect(created.value.nextRunAt).toEqual(new Date('2026-01-02T00:00:00.000Z'));

        now = new Date('2026-01-02T00:00:00.000Z');
        await service.runOnce();
        await service.runOnce();

        expect(unwrap(await service.getTaskState()).tasks).toHaveLength(1);
        expect(unwrap(await service.getTaskState()).schedules[0]).toMatchObject({
            scheduleKey: 'daily-collector',
            lastRunAt: now,
            nextRunAt: new Date('2026-01-03T00:00:00.000Z'),
        });
    });

    it('skips missed repeated occurrences after downtime rather than flooding the queue', async () => {
        const created = await service.scheduleTask('daily-collector', 'test.collect', { value: 'scheduled' }, '0 0 * * *');
        expect(created.ok).toBe(true);

        now = new Date('2026-01-05T12:00:00.000Z');
        await service.runOnce();

        const state = unwrap(await service.getTaskState());
        expect(state.tasks).toHaveLength(1);
        expect(state.tasks[0]).toMatchObject({ scheduledFor: new Date('2026-01-02T00:00:00.000Z') });
        expect(state.schedules[0]).toMatchObject({
            lastRunAt: new Date('2026-01-02T00:00:00.000Z'),
            nextRunAt: new Date('2026-01-06T00:00:00.000Z'),
        });
    });

    it('allows only one of two runners to claim a queued task', async () => {
        let handled = 0;
        service.registerWorker('test.collect', async () => { handled++; });
        const secondRunner = new TasksService<TestTaskPayloads>(database.db, { clock: () => new Date(now) });
        secondRunner.registerWorker('test.collect', async () => { handled++; });
        await service.enqueueTask('test.collect', { value: 'once' });

        await Promise.all([service.runOnce(), secondRunner.runOnce()]);

        expect(handled).toBe(1);
        expect(unwrap(await service.getTaskState()).tasks[0]).toMatchObject({ status: 'succeeded', attempts: 1 });
    });

    it('rejects invalid cron schedules without persisting them', async () => {
        const result = await service.scheduleTask('invalid', 'test.collect', { value: 'nope' }, '61 * * * *');

        expect(result).toMatchObject({ ok: false, error: { status: 400 } });
        expect(await database.db.select().from(taskSchedule)).toHaveLength(0);
    });

    it('can pause a recurring schedule without deleting its configuration', async () => {
        await service.scheduleTask('nightly', 'test.collect', { value: 'scheduled' }, '0 0 * * *');

        const paused = await service.setScheduleEnabled('nightly', false);
        expect(paused).toMatchObject({ ok: true, value: { scheduleKey: 'nightly', enabled: false } });

        now = new Date('2026-01-02T00:00:00.000Z');
        await service.runOnce();
        expect(unwrap(await service.getTaskState()).tasks).toHaveLength(0);
    });

    it('reports queued, running, completed, and scheduled task state for future admin use', async () => {
        const queued = await service.enqueueTask('test.collect', { value: 'queued' });
        expect(queued.ok).toBe(true);
        await service.scheduleTask('nightly', 'test.collect', { value: 'scheduled' }, '0 0 * * *');
        if (!queued.ok) return;
        await database.db.update(task).set({ status: 'running', startedAt: now }).where(eq(task.id, queued.value.id));

        const state = unwrap(await service.getTaskState());
        expect(state.tasks[0]).toMatchObject({ status: 'running', taskType: 'test.collect' });
        expect(state.schedules[0]).toMatchObject({ scheduleKey: 'nightly', enabled: true });
        expect(state.tasks[0]).not.toHaveProperty('payload');
        expect(state.schedules[0]).not.toHaveProperty('payload');
    });

    it('queues an immediate execution for a schedule without changing its recurrence', async () => {
        const handled: string[] = [];
        service.registerWorker('test.collect', async ({ value }) => { handled.push(value); });
        const scheduled = unwrap(await service.scheduleTask('daily-collector', 'test.collect', { value: 'scheduled' }, '0 0 * * *'));

        const triggered = await service.triggerScheduleNow('daily-collector');

        expect(triggered).toMatchObject({
            ok: true,
            value: {
                taskType: 'test.collect',
                status: 'queued',
                runAt: now,
                sourceScheduleKey: 'daily-collector',
                scheduledFor: null,
                payload: '{"value":"scheduled"}',
            },
        });
        const unchangedSchedule = unwrap(await service.getTaskState()).schedules[0];
        expect(unchangedSchedule).toMatchObject({
            scheduleKey: scheduled.scheduleKey,
            nextRunAt: scheduled.nextRunAt,
            lastRunAt: scheduled.lastRunAt,
        });

        await service.runOnce();

        expect(handled).toEqual(['scheduled']);
        expect(unwrap(await service.getTaskState()).tasks[0]).toMatchObject({
            status: 'succeeded',
            sourceScheduleKey: 'daily-collector',
            startedAt: now,
            finishedAt: now,
        });
    });

    it('returns payload-free scheduled-task summaries and the most recent execution', async () => {
        service.registerWorker('test.collect', async () => {});
        await service.scheduleTask('nightly', 'test.collect', { value: 'secret' }, '0 0 * * *');
        const triggered = unwrap(await service.triggerScheduleNow('nightly'));
        await service.runOnce();

        const state = unwrap(await service.getScheduledTaskState());

        expect(state.schedules).toMatchObject([{
            scheduleKey: 'nightly',
            taskType: 'test.collect',
            cronExpression: '0 0 * * *',
            lastRun: {
                status: 'succeeded',
                startedAt: now,
                finishedAt: now,
                lastError: null,
            },
        }]);
        expect(state.schedules[0]).not.toHaveProperty('payload');
        expect(state.schedules[0]?.lastRun).not.toHaveProperty('payload');
        expect(triggered.payload).toBe('{"value":"secret"}');
    });

    it('returns recent queued and failed runs without their payloads', async () => {
        service.registerWorker('test.collect', async () => { throw new Error('collection failed'); });
        await service.scheduleTask('nightly', 'test.collect', { value: 'secret' }, '0 0 * * *', { maxAttempts: 1 });
        await service.triggerScheduleNow('nightly');
        await service.runOnce();
        now = new Date(now.getTime() + 1000);
        await service.triggerScheduleNow('nightly');
        const state = unwrap(await service.getScheduledTaskState());
        expect(state.schedules[0]?.recentRuns).toMatchObject([
            { status: 'queued', attempts: 0 },
            { status: 'failed', lastError: 'collection failed' },
        ]);
        expect(state.schedules[0]?.recentRuns.every(run => !('payload' in run))).toBe(true);
    });

    it('does not report a queued task as having run yet', async () => {
        await service.scheduleTask('nightly', 'test.collect', { value: 'queued' }, '0 0 * * *');
        await service.triggerScheduleNow('nightly');

        const state = unwrap(await service.getScheduledTaskState());

        expect(state.schedules[0]?.lastRun).toBeNull();
    });

    it('rejects a run-now request for an unknown schedule or a schedule without a worker', async () => {
        expect(await service.triggerScheduleNow('missing')).toMatchObject({
            ok: false,
            error: { status: 404 },
        });
        await service.scheduleTask('unregistered', 'test.collect', { value: 'no worker' }, '0 0 * * *');
        expect(await service.triggerScheduleNow('unregistered')).toMatchObject({
            ok: false,
            error: { status: 400 },
        });
    });

    it('recovers tasks left running by a process restart', async () => {
        const enqueued = await service.enqueueTask('test.collect', { value: 'restart' });
        expect(enqueued.ok).toBe(true);
        if (!enqueued.ok) return;
        await database.db.update(task).set({ status: 'running', startedAt: now }).where(eq(task.id, enqueued.value.id));

        const recovered = await service.recoverInterruptedTasks();

        expect(recovered).toMatchObject({ ok: true, value: 1 });
        expect(unwrap(await service.getTaskState()).tasks[0]).toMatchObject({ status: 'queued', startedAt: null });
    });
});