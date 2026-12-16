import type { AppDatabase } from '../../db/connection';
import { sql } from 'drizzle-orm';
import { externalActivityCycleStatus, externalActivitySnapshot } from './schema';

export const EXTERNAL_ACTIVITY_CYCLE_MS = 5 * 60 * 1000;
export function canonicalCycleAt(timestamp: number): number {
    if (!Number.isFinite(timestamp)) throw new TypeError('Activity timestamp must be finite');
    return Math.floor(timestamp / EXTERNAL_ACTIVITY_CYCLE_MS) * EXTERNAL_ACTIVITY_CYCLE_MS;
}
export type ExternalActivitySnapshot =
    | { kind: 'game'; externalId: string; occurredAt?: number; startedAt?: number; endedAt?: number; data: { gameId?: string; name: string; state?: string; collectionInterval?: number | null } }
    | { kind: 'voice'; externalId: string; occurredAt?: number; startedAt?: number; endedAt?: number; data: { serverId?: string; channelId?: string; channelName?: string; state: 'joined' | 'left' | 'active'; flags?: number; mute?: boolean | null; deaf?: boolean | null; selfMute?: boolean | null; selfDeaf?: boolean | null; selfVideo?: boolean | null; selfStream?: boolean | null; collectionInterval?: number | null } }
    | { kind: 'channel'; externalId: string; occurredAt?: number; data: { serverId?: string; name: string; memberCount?: number; trackedCount?: number | null; trackedUsers?: unknown; collectionInterval?: number | null } };

export interface IngestCycleInput {
    provider: string;
    sourceAccountId: string;
    userId?: string;
    observedAt: Date;
    /** Scheduled cycle identity, preserved across retries; observedAt remains the actual observation time. */
    cycleAt?: number;
    status: 'complete' | 'partial' | 'failed';
    snapshots: ExternalActivitySnapshot[];
    importSource?: string;
    /** Distinguishes repeated legacy rows that lack a provider-native identity. */
    legacyRowId?: string;
    /** Historical imports must not change the live provider completeness signal. */
    preserveCycleStatus?: boolean;
}

/** Persists provider observations against a shared UTC five-minute cycle. Repeated imports are ignored by provider identity. */
export class ExternalUserActivityService {
    constructor(private readonly db: AppDatabase, private readonly id: () => string = () => crypto.randomUUID()) {}

    async ingestCycle(input: IngestCycleInput) {
        const observedAt = input.observedAt.getTime();
        const cycleAt = input.cycleAt === undefined ? canonicalCycleAt(observedAt) : canonicalCycleAt(input.cycleAt);
        let inserted = 0;
        await this.db.transaction(async (tx) => {
            if (!input.preserveCycleStatus) await tx.insert(externalActivityCycleStatus).values({
                provider: input.provider, sourceAccountId: input.sourceAccountId, cycleAt,
                status: input.status, observedAt, detail: input.importSource ?? null,
            }).onConflictDoUpdate({
                target: [externalActivityCycleStatus.provider, externalActivityCycleStatus.sourceAccountId, externalActivityCycleStatus.cycleAt],
                set: {
                    status: sql`CASE WHEN ${externalActivityCycleStatus.status} = 'complete' AND excluded.status = 'failed' THEN 'complete' ELSE excluded.status END`,
                    observedAt,
                    detail: input.importSource ?? null,
                },
            });
            for (const [index, snapshot] of input.snapshots.entries()) {
                const result = await tx.insert(externalActivitySnapshot).values({
                    id: this.id(), userId: input.userId ?? null, provider: input.provider,
                    sourceAccountId: input.sourceAccountId, kind: snapshot.kind,
                    externalId: input.legacyRowId ? `${snapshot.externalId}:${input.legacyRowId}:${index}` : snapshot.externalId,
                    cycleAt, observedAt, occurredAt: snapshot.occurredAt ?? null,
                    startedAt: 'startedAt' in snapshot ? snapshot.startedAt ?? null : null,
                    endedAt: 'endedAt' in snapshot ? snapshot.endedAt ?? null : null,
                    voiceFlags: snapshot.kind === 'voice' ? snapshot.data.flags ?? null : null,
                    trackedCount: snapshot.kind === 'channel' ? snapshot.data.trackedCount ?? null : null,
                    provenance: input.importSource ?? null,
                    data: JSON.stringify(snapshot.data), importedAt: Date.now(),
                }).onConflictDoNothing().returning({ id: externalActivitySnapshot.id });
                inserted += result.length;
            }
        });
        return { cycleAt, inserted, received: input.snapshots.length };
    }
}
