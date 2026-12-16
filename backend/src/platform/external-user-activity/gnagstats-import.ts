import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../../db/connection';
import { user } from '../users/schema';
import { account } from '../auth/schema';
import { gnagstatsImportJob } from './schema';
import { ExternalUserActivityService } from './service';
import { parseGnagstatsMapping, readGnagstatsSnapshots } from './gnagstats-source';

type Report = { processed: number; inserted: number; unmapped: number; failedRows: number; errors: string[] };
const MAX_REPORTED_ERRORS = 100;

/** Processes one durable import increment; startup may safely call this again after interruption. */
export async function runGnagstatsImport(db: AppDatabase, sourcePath: string, mappingPath: string, batchSize = 250) {
    const [sourceStat, mappingText] = await Promise.all([stat(sourcePath), readFile(mappingPath, 'utf8')]);
    const mapping = parseGnagstatsMapping(JSON.parse(mappingText));
    const mappedUsers = new Set((await db.select({ id: user.id }).from(user)).map(({ id }) => id));
    const accounts = await db.select({ accountId: account.accountId, userId: account.userId }).from(account);
    const resolvedUsers = new Map<string, string>();
    for (const id of new Set([...Object.values(mapping.discordIdToUserId), ...Object.values(mapping.steamIdToUserId)])) {
        const matches = new Set(accounts.filter((entry) => entry.accountId === id && mappedUsers.has(entry.userId)).map((entry) => entry.userId));
        if (mappedUsers.has(id)) matches.add(id);
        if (matches.size === 0) throw new Error(`Unknown mapped user: ${id}`);
        if (matches.size > 1) throw new Error(`Ambiguous mapped user: ${id}`);
        resolvedUsers.set(id, [...matches][0]);
    }
    for (const lookup of [mapping.discordIdToUserId, mapping.steamIdToUserId]) {
        for (const [externalId, mappedId] of Object.entries(lookup)) lookup[externalId] = resolvedUsers.get(mappedId)!;
    }
    const fingerprint = createHash('sha256').update(`${sourcePath}:${sourceStat.size}:${sourceStat.mtimeMs}:`).update(mappingText).update(JSON.stringify(mapping)).digest('hex');
    const prior = await db.select().from(gnagstatsImportJob).where(eq(gnagstatsImportJob.fingerprint, fingerprint)).get();
    const job = prior ?? { id: crypto.randomUUID(), fingerprint, sourcePath, mappingPath, status: 'pending' as const, cursor: 0, report: JSON.stringify({ processed: 0, inserted: 0, unmapped: 0, failedRows: 0, errors: [] }), startedAt: null, updatedAt: Date.now() };
    if (job.status === 'completed') return JSON.parse(job.report) as Report;
    if (!prior) await db.insert(gnagstatsImportJob).values(job);
    const report = JSON.parse(job.report) as Report;
    // A failed row is retried at the durable cursor. The previous failure is
    // resolved if this attempt succeeds, so start a fresh attempt report.
    if (job.status === 'failed') { report.failedRows = 0; report.errors = []; }
    await db.update(gnagstatsImportJob).set({ status: 'running', startedAt: job.startedAt ?? Date.now(), updatedAt: Date.now() }).where(eq(gnagstatsImportJob.id, job.id));
    const activity = new ExternalUserActivityService(db);
    let cursor = 0;
    try {
        for (const row of readGnagstatsSnapshots(sourcePath, mapping)) {
            if (cursor < job.cursor) { cursor++; continue; }
            try {
                if (!row.userId && row.snapshot.kind !== 'channel') {
                    // Leave unattributed history out of the activity table. A
                    // changed mapping creates a new fingerprint and retries it.
                    report.unmapped++;
                } else {
                    await activity.ingestCycle({ provider: row.provider, sourceAccountId: row.sourceAccountId, userId: row.userId, observedAt: new Date(row.snapshot.occurredAt ?? 0), status: 'partial', snapshots: [row.snapshot], importSource: 'gnagstats', legacyRowId: `${row.sourceTable}:${row.sourceRowId}`, preserveCycleStatus: true });
                    // Count logically imported rows, including a deduplicated
                    // retry after a crash between ingest and checkpoint.
                    report.inserted++;
                }
            } catch (error) {
                report.failedRows++;
                if (report.errors.length < MAX_REPORTED_ERRORS) report.errors.push(`${row.sourceTable}:${row.sourceRowId}: ${String(error)}`);
                await db.update(gnagstatsImportJob).set({ status: 'failed', cursor, report: JSON.stringify(report), updatedAt: Date.now() }).where(eq(gnagstatsImportJob.id, job.id));
                throw error;
            }
            report.processed++;
            cursor++;
            if (report.processed % batchSize === 0) await db.update(gnagstatsImportJob).set({ cursor, report: JSON.stringify(report), updatedAt: Date.now() }).where(eq(gnagstatsImportJob.id, job.id));
        }
        await db.update(gnagstatsImportJob).set({ status: report.failedRows ? 'failed' : 'completed', cursor, report: JSON.stringify(report), updatedAt: Date.now() }).where(eq(gnagstatsImportJob.id, job.id));
        return report;
    } catch (error) {
        if (report.errors.length < MAX_REPORTED_ERRORS && report.errors[report.errors.length - 1] !== String(error)) report.errors.push(String(error));
        await db.update(gnagstatsImportJob).set({ status: 'failed', cursor, report: JSON.stringify(report), updatedAt: Date.now() }).where(eq(gnagstatsImportJob.id, job.id));
        throw error;
    }
}
