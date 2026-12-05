import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Elysia } from 'elysia';
import { createDatabase } from '../../db/connection';
import { createAuthMiddleware } from '../auth';
import { TasksService, type TaskPayloadMap } from './service';
import { createTasksModule } from './module';

type TestTaskPayloads = TaskPayloadMap & { 'test.refresh': Record<string, never> };

describe('scheduled tasks HTTP module', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let tasks: TasksService<TestTaskPayloads>;
    let authenticated = true;
    let admin = false;

    function app() {
        const auth = createAuthMiddleware(
            async () => authenticated ? {
                user: {
                    id: 'viewer', createdAt: new Date(), updatedAt: new Date(), name: 'Viewer',
                    email: 'viewer@example.test', emailVerified: true,
                    groups: admin ? '["admins"]' : '[]', image: null,
                },
                session: { id: 'session-1' },
            } : null,
            async () => new Response('auth'),
            'admins',
        );
        return new Elysia().use(createTasksModule(auth, tasks));
    }

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        tasks = new TasksService<TestTaskPayloads>(database.db);
        authenticated = true;
        admin = false;
        tasks.registerWorker('test.refresh', async () => {});
        await tasks.scheduleTask('daily-refresh', 'test.refresh', {}, '0 0 * * *');
    });

    afterEach(() => database.close());

    it('restricts task state and manual triggers to administrators', async () => {
        expect((await app().handle(new Request('http://localhost/admin/tasks'))).status).toBe(403);
        expect((await app().handle(new Request('http://localhost/admin/tasks/daily-refresh/run', { method: 'POST' }))).status).toBe(403);

        admin = true;
        const listing = await app().handle(new Request('http://localhost/admin/tasks'));
        expect(listing.status).toBe(200);
        expect(await listing.json()).toMatchObject({ schedules: [{ scheduleKey: 'daily-refresh', taskType: 'test.refresh' }] });

        const triggered = await app().handle(new Request('http://localhost/admin/tasks/daily-refresh/run', { method: 'POST' }));
        expect(triggered.status).toBe(202);
        expect(await triggered.json()).toMatchObject({ taskType: 'test.refresh', status: 'queued' });
    });

    it('requires authentication and reports unknown schedules', async () => {
        authenticated = false;
        expect((await app().handle(new Request('http://localhost/admin/tasks'))).status).toBe(401);

        authenticated = true;
        admin = true;
        expect((await app().handle(new Request('http://localhost/admin/tasks/missing/run', { method: 'POST' }))).status).toBe(404);
    });
});