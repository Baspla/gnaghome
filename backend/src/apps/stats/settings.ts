import { randomUUID } from 'node:crypto';
import type { BroadcastPublisher } from '../../platform/realtime/service';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../../db/connection';
import { statsSettings } from './settings-schema';

export const DEFAULT_TIMELINE_DAYS = 30;
export const MAX_TIMELINE_DAYS = 3650;

export class StatsSettingsService {
    constructor(private readonly db: AppDatabase, private readonly broadcast?: BroadcastPublisher) {}

    async getTimelineDays(): Promise<number> {
        const [row] = await this.db.select().from(statsSettings).where(eq(statsSettings.id, 'settings')).limit(1);
        return row?.timelineDays ?? DEFAULT_TIMELINE_DAYS;
    }

    async setTimelineDays(days: number): Promise<void> {
        if (!Number.isInteger(days) || days < 0 || days > MAX_TIMELINE_DAYS) throw new RangeError('Ungültige Anzahl an Tagen');
        await this.db.insert(statsSettings).values({ id: 'settings', timelineDays: days })
            .onConflictDoUpdate({ target: statsSettings.id, set: { timelineDays: days } });
        try {
            await this.broadcast?.(['public'], { id: randomUUID(), occurredAt: new Date().toISOString(), type: 'stats.settings.changed', action: 'UPDATED', entityId: 'stats-settings' });
        } catch { /* The persisted setting remains authoritative. */ }
    }
}
