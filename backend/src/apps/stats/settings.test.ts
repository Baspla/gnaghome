import { describe, expect, it, mock } from 'bun:test';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { StatsSettingsService } from './settings';

describe('stats timeline settings', () => {
    it('defaults to 30 days and persists validated changes', async () => {
        const client = new Database(':memory:');
        client.exec('CREATE TABLE stats_settings (id TEXT PRIMARY KEY, timeline_days INTEGER NOT NULL)');
        const publish = mock(async () => ({ ok: true as const, value: null }));
        const service = new StatsSettingsService(drizzle(client) as never, publish);
        expect(await service.getTimelineDays()).toBe(30);
        await service.setTimelineDays(90);
        expect(await service.getTimelineDays()).toBe(90);
        expect(publish).toHaveBeenCalledWith(['public'], expect.objectContaining({ type: 'stats.settings.changed', action: 'UPDATED', entityId: 'stats-settings' }));
        await expect(service.setTimelineDays(-1)).rejects.toThrow();
        await expect(service.setTimelineDays(1.5)).rejects.toThrow();
        expect(await service.getTimelineDays()).toBe(90);
        client.close();
    });
});
