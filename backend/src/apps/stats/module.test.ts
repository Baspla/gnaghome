import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Elysia } from 'elysia';
import { createDatabase } from '../../db/connection';
import { createAuthMiddleware } from '../../platform/auth';
import { dateInZone, shiftDay } from './dates';
import { createStatsModule } from './module';
import { StatsSettingsService } from './settings';
import type { StatsService } from './service';

describe('stats HTTP access', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let settings: StatsSettingsService;
    let authenticated = true;
    let admin = false;
    const dashboard = mock(async (...args: unknown[]) => ({ args }));
    const today = () => dateInZone(Date.now(), 'UTC');
    function request(path: string, method = 'GET', body?: unknown) {
        const auth = createAuthMiddleware(async () => authenticated ? {
            user: { id: 'a', name: 'Alice', email: 'a@example.test', emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date(), groups: admin ? '["admins"]' : '[]' },
            session: { id: 'session' },
        } : null, async () => new Response('auth'), 'admins');
        return new Elysia().use(createStatsModule(auth, { dashboard } as unknown as StatsService, settings)).handle(new Request(`http://localhost/stats${path}`, {
            method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }));
    }
    function url(day: string, week = day, timezone = 'UTC') {
        return `/dashboard?${new URLSearchParams({ day, week, timezone })}`;
    }
    beforeEach(async () => {
        authenticated = true; admin = false; dashboard.mockClear();
        database = await createDatabase(':memory:');
        settings = new StatsSettingsService(database.db);
    });
    afterEach(() => database.close());

    it('requires authentication for settings, updates and dashboard', async () => {
        authenticated = false;
        expect((await request('/settings')).status).toBe(401);
        expect((await request('/admin/settings', 'PUT', { timelineDays: 2 })).status).toBe(401);
        expect((await request(url(today()))).status).toBe(401);
    });
    it('restricts setting updates to admins and validates values', async () => {
        expect((await request('/admin/settings', 'PUT', { timelineDays: 2 })).status).toBe(403);
        expect(await (await request('/settings')).json()).toEqual({ timelineDays: 30 });
        admin = true;
        expect((await request('/admin/settings', 'PUT', { timelineDays: -1 })).status).toBe(422);
        expect((await request('/admin/settings', 'PUT', { timelineDays: 1.5 })).status).toBe(422);
        expect((await request('/admin/settings', 'PUT', { timelineDays: 2 })).status).toBe(200);
        expect(await (await request('/settings')).json()).toEqual({ timelineDays: 2 });
    });
    it('enforces the inclusive day limit while allowing an older weekly period', async () => {
        await settings.setTimelineDays(2);
        const oldWeek = '2020-01-01';
        const boundary = shiftDay(today(), -2);
        expect((await request(url(boundary, oldWeek))).status).toBe(200);
        expect(dashboard).toHaveBeenCalledWith(boundary, oldWeek, 2, 'UTC');
        expect((await request(url(shiftDay(today(), -3), oldWeek))).status).toBe(403);
        expect((await request(url(shiftDay(today(), 1), oldWeek))).status).toBe(403);
        expect(dashboard).toHaveBeenCalledTimes(1);
    });
    it('rejects invalid calendar dates and time zones', async () => {
        expect((await request(url('2026-02-30'))).status).toBe(400);
        expect((await request(url(today(), '2026-13-01'))).status).toBe(400);
        expect((await request(url(today(), today(), 'Not/A_Timezone'))).status).toBe(400);
        expect(dashboard).not.toHaveBeenCalled();
    });
});
