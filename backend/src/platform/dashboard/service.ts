import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../../db/connection';
import { err, ok, type BadRequestError, type InternalError, type Result } from '../../lib/result';
import type { BroadcastPublisher } from '../realtime/service';
import { dashboardPreference } from './schema';

export type DashboardSectionPreference = { id: string; visible: boolean };
function validSections(value: unknown): value is DashboardSectionPreference[] {
    if (!Array.isArray(value) || value.length > 100) return false;
    const ids = new Set<string>();
    return value.every((item) => {
        if (!item || typeof item !== 'object' || Object.keys(item).length !== 2 || typeof item.id !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(item.id) || typeof item.visible !== 'boolean' || ids.has(item.id)) return false;
        ids.add(item.id);
        return true;
    });
}
export class DashboardPreferencesService {
    constructor(private readonly db: AppDatabase, private readonly broadcast: BroadcastPublisher = async () => ok(null)) {}
    async getPreferences(userId: string): Promise<Result<{ sections: DashboardSectionPreference[] }, InternalError>> {
        try {
            const [row] = await this.db.select().from(dashboardPreference).where(eq(dashboardPreference.userId, userId)).limit(1);
            if (row && !validSections(row.sections)) throw new Error('Invalid preferences');
            return ok({ sections: row?.sections ?? [] });
        } catch { return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Dashboard-Einstellungen konnten nicht geladen werden.' }); }
    }
    async updatePreferences(userId: string, sections: DashboardSectionPreference[]): Promise<Result<{ sections: DashboardSectionPreference[] }, BadRequestError | InternalError>> {
        if (!validSections(sections)) return err({ status: 400, code: 'BAD_REQUEST', message: 'Die Dashboard-Einstellungen sind ungültig.' });
        try {
            await this.db.insert(dashboardPreference).values({ userId, sections, updatedAt: new Date() }).onConflictDoUpdate({ target: dashboardPreference.userId, set: { sections, updatedAt: new Date() } });
        } catch { return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Dashboard-Einstellungen konnten nicht gespeichert werden.' }); }
        try { await this.broadcast([`user:${userId}`], { id: randomUUID(), occurredAt: new Date().toISOString(), type: 'dashboard.preferences.changed', action: 'UPDATED', entityId: 'dashboard-preferences' }); } catch { /* Reconnect fetches persisted state. */ }
        return ok({ sections });
    }
}
