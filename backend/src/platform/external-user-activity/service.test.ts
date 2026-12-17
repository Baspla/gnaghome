import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { Database } from 'bun:sqlite';
import * as schema from './schema';
import { ExternalUserActivityService, canonicalCycleAt } from './service';

let client: Database;
let db: ReturnType<typeof drizzle<typeof schema>>;
let service: ExternalUserActivityService;
let nextId: number;

describe('ExternalUserActivityService', () => {
    beforeEach(() => {
        client = new Database(':memory:');
        client.exec(`CREATE TABLE external_activity_snapshot (
            id TEXT PRIMARY KEY, user_id TEXT, provider TEXT NOT NULL, source_account_id TEXT,
            kind TEXT NOT NULL, external_id TEXT NOT NULL, cycle_at INTEGER NOT NULL,
            observed_at INTEGER NOT NULL, occurred_at INTEGER, started_at INTEGER, ended_at INTEGER,
            voice_flags INTEGER, tracked_count INTEGER, provenance TEXT, data TEXT NOT NULL, imported_at INTEGER NOT NULL
        );
        CREATE UNIQUE INDEX external_activity_snapshot_dedupe_uidx ON external_activity_snapshot(provider, source_account_id, kind, external_id, cycle_at);
        CREATE TABLE external_activity_cycle_status (
            provider TEXT NOT NULL, source_account_id TEXT NOT NULL, cycle_at INTEGER NOT NULL,
            status TEXT NOT NULL, observed_at INTEGER NOT NULL, detail TEXT,
            UNIQUE(provider, source_account_id, cycle_at)
        );`);
        db = drizzle(client, { schema });
        nextId = 0;
        service = new ExternalUserActivityService(db as never, () => `id-${++nextId}`);
    });
    afterEach(() => client.close());

    it('records live cycle status and provider identity even with obsolete import options', async () => {
        const input = {
            provider: 'steam', sourceAccountId: 'account-1', observedAt: new Date(300_000), status: 'complete' as const,
            snapshots: [{ kind: 'game' as const, externalId: 'game-1', data: { name: 'Game' } }],
            preserveCycleStatus: true, legacyRowId: 'old-row', importSource: 'gnagstats',
        };
        await service.ingestCycle(input);
        expect(client.query('SELECT status FROM external_activity_cycle_status').get()).toEqual({ status: 'complete' });
        expect(client.query('SELECT external_id, provenance FROM external_activity_snapshot').get()).toEqual({ external_id: 'game-1', provenance: null });
    });

    it('stores typed values and is idempotent while refreshing cycle status', async () => {
        const observedAt = new Date('2026-04-03T10:14:59.999Z');
        const input = {
            provider: 'discord', sourceAccountId: 'account-1', observedAt, status: 'partial' as const,
            snapshots: [
                { kind: 'voice' as const, externalId: 'voice-1', startedAt: 123, endedAt: 456,
                    data: { channelId: 'vc-1', state: 'active' as const, flags: 7 } },
                { kind: 'channel' as const, externalId: 'channel-1', data: { name: 'lobby', trackedCount: 9 } },
            ],
        };
        expect(await service.ingestCycle(input)).toMatchObject({ cycleAt: Date.parse('2026-04-03T10:10:00Z'), inserted: 2 });
        expect(await service.ingestCycle(input)).toMatchObject({ inserted: 0, received: 2 });
        const rows = client.query('SELECT * FROM external_activity_snapshot ORDER BY kind').all() as Record<string, unknown>[];
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({ kind: 'channel', tracked_count: 9, provenance: null });
        expect(rows[1]).toMatchObject({ kind: 'voice', started_at: 123, ended_at: 456, voice_flags: 7 });
        await service.ingestCycle({ ...input, status: 'complete' });
        expect(client.query('SELECT status FROM external_activity_cycle_status').get()).toEqual({ status: 'complete' });
    });

    it('uses the five minute canonical cycle and rejects invalid timestamps', () => {
        expect(canonicalCycleAt(899_999)).toBe(600_000);
        expect(() => canonicalCycleAt(Number.NaN)).toThrow('Activity timestamp must be finite');
    });

    it('invalidates stats for each cycle, including empty observations', async () => {
        const events: unknown[] = [];
        let changes = 0;
        const publish = async (...args: unknown[]) => { events.push(args); return { ok: true as const, value: null }; };
        service = new ExternalUserActivityService(db as never, () => `id-${++nextId}`, publish, () => changes++);
        const input = { provider: 'steam', sourceAccountId: 'a', observedAt: new Date(300_000), status: 'complete' as const,
            snapshots: [{ kind: 'game' as const, externalId: 'g', data: { name: 'Game' } }] };
        await service.ingestCycle(input);
        await service.ingestCycle({ ...input, observedAt: new Date(600_000), snapshots: [] });
        expect(events).toHaveLength(2);
        expect(changes).toBe(2);
        expect(events[0]).toMatchObject([['public'], { type: 'stats.changed', action: 'UPDATED', entityId: 'stats' }]);
    });
});
