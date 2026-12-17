import { Elysia, t } from 'elysia';
import type { createAuthMiddleware } from '../../platform/auth';
import type { StatsService } from './service';
import { MAX_TIMELINE_DAYS, type StatsSettingsService } from './settings';
import { dateInZone, shiftDay } from './dates';

const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export function createStatsModule(auth: ReturnType<typeof createAuthMiddleware>, service: StatsService, settings: StatsSettingsService) {
    return new Elysia({ prefix: '/stats', name: 'stats' }).use(auth)
        .get('/settings', async () => ({ timelineDays: await settings.getTimelineDays() }), { auth: true })
        .put('/admin/settings', async ({ user, body, status }) => {
            if (!user.isAdmin) return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren können die Einstellungen ändern.' } });
            await settings.setTimelineDays(body.timelineDays); return { timelineDays: body.timelineDays };
        }, { auth: true, body: t.Object({ timelineDays: t.Integer({ minimum: 0, maximum: MAX_TIMELINE_DAYS }) }) })
        .get('/dashboard', async ({ query, status }) => {
            if (!validDate(query.day) || !validDate(query.week)) return status(400, { error: { status: 400, code: 'BAD_REQUEST', message: 'Ungültiges Datum.' } });
            try { new Intl.DateTimeFormat('en', { timeZone: query.timezone }); } catch { return status(400, { error: { status: 400, code: 'BAD_REQUEST', message: 'Ungültige Zeitzone.' } }); }
            const maxPastDays = await settings.getTimelineDays();
            const today = dateInZone(Date.now(), query.timezone);
            if (query.day > today || query.day < shiftDay(today, -maxPastDays)) return status(403, { error: { status: 403, code: 'FORBIDDEN', message: 'Dieser Tag liegt außerhalb des erlaubten Zeitraums.' } });
            return service.dashboard(query.day, query.week, maxPastDays, query.timezone);
        }, { auth: true, query: t.Object({ day: t.String(), week: t.String(), timezone: t.String({ minLength: 1, maxLength: 100 }) }) });
}
