import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { DiscordService } from './service';
import { user } from '../../platform/users/schema';
import type { IngestCycleInput } from '../../platform/external-user-activity/service';
import { ExternalUserActivityService } from '../../platform/external-user-activity/service';
import { externalActivityCycleStatus } from '../../platform/external-user-activity/schema';
import { and, eq } from 'drizzle-orm';

describe('DiscordService', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let service: DiscordService;
    let broadcast: ReturnType<typeof mock>;

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        await database.db.insert(user).values([
            { id: 'u1', name: 'User 1', email: 'u1@example.test' },
            { id: 'u2', name: 'User 2', email: 'u2@example.test' },
        ]);
        broadcast = mock(async () => ({ ok: true as const, value: null }));
        service = new DiscordService(database.db, broadcast, () => new Date('2025-01-01T00:00:00Z'));
    });
    afterEach(() => database.close());

    it('links unique Discord identities and publishes private settings invalidations', async () => {
        expect((await service.linkAccount('u1', '12345678901234567')).ok).toBe(true);
        expect(await service.getAccountSettings('u1')).toEqual({ ok: true, value: {
            connected: true, discordId: '12345678901234567', displayName: null,
        } });
        expect(await service.linkAccount('u2', '12345678901234567')).toMatchObject({ ok: false, error: { status: 409 } });
        expect(broadcast).toHaveBeenCalledTimes(1);
        expect(broadcast.mock.calls[0]?.[0]).toEqual(['user:u1']);
    });

    it('rejects malformed identifiers and supports unlinking', async () => {
        expect(await service.linkAccount('u1', 'not-an-id')).toMatchObject({ ok: false, error: { status: 400 } });
        await service.linkAccount('u1', '12345678901234567');
        expect(await service.unlinkAccount('u1')).toEqual({ ok: true, value: undefined });
        expect(await service.getAccountSettings('u1')).toEqual({ ok: true, value: {
            connected: false, discordId: null, displayName: null,
        } });
    });

    it('requires confirmation to switch linked identities', async () => {
        await service.linkAccount('u1', '12345678901234567');
        expect(await service.linkAccount('u1', '22345678901234567')).toMatchObject({ ok: false, error: { status: 409 } });
        expect(await service.linkAccount('u1', '22345678901234567', true)).toMatchObject({ ok: true, value: { discordId: '22345678901234567' } });
    });

    it('records normalized Discord game, voice, and channel snapshots for the shared cycle', async () => {
        await service.linkAccount('u1', '12345678901234567');
        const ingestCycle = mock(async (_input: IngestCycleInput) => ({ cycleAt: 300_000, inserted: 1, received: 1 }));
        const gateway = {
            isReady: () => true,
            getGuildSnapshots: async () => [{
                id: 'guild',
                members: [{ id: '12345678901234567', activities: [{ type: 'playing', name: 'Game' }], voice: {
                    guildId: 'guild', channelId: 'channel', channelName: 'Voice', selfDeaf: false, selfMute: true,
                } }],
                voiceChannels: [{ id: 'channel', name: 'Voice', members: [{ id: '12345678901234567', activities: [], voice: {
                    guildId: 'guild', channelId: 'channel', channelName: 'Voice', selfDeaf: false, selfMute: true,
                } }] }],
            }],
        };
        const result = await service.collectCycle(gateway, { ingestCycle }, ['guild'], new Date('2025-01-01T00:05:00Z'));
        expect(result).toMatchObject({ ok: true, value: { accounts: 1, snapshots: 3 } });
        expect(ingestCycle.mock.calls.map(([input]) => [input.provider, input.cycleAt, input.status, input.snapshots.map(snapshot => snapshot.kind)])).toEqual([
            ['discord', new Date('2025-01-01T00:05:00Z').getTime(), 'complete', ['game', 'voice']],
            ['discord', new Date('2025-01-01T00:05:00Z').getTime(), 'complete', ['channel']],
        ]);
    });

    it('records failed cycles when the gateway is unavailable and preserves a completed cycle on a later retry failure', async () => {
        await service.linkAccount('u1', '12345678901234567');
        const activity = new ExternalUserActivityService(database.db);
        const cycleAt = new Date('2025-01-01T00:05:00Z');
        const failed = await service.collectCycle({ isReady: () => false, getGuildSnapshots: async () => [] }, activity, ['guild'], cycleAt);
        expect(failed).toMatchObject({ ok: false });
        const [failedStatus] = await database.db.select().from(externalActivityCycleStatus).where(and(
            eq(externalActivityCycleStatus.provider, 'discord'),
            eq(externalActivityCycleStatus.sourceAccountId, '12345678901234567'),
        ));
        expect(failedStatus?.status).toBe('failed');

        await service.collectCycle({
            isReady: () => true,
            getGuildSnapshots: async () => [{ id: 'guild', members: [{ id: '12345678901234567', activities: [], voice: null }], voiceChannels: [] }],
        }, activity, ['guild'], cycleAt);
        await service.collectCycle({ isReady: () => false, getGuildSnapshots: async () => [] }, activity, ['guild'], cycleAt);
        const [finalStatus] = await database.db.select().from(externalActivityCycleStatus).where(and(
            eq(externalActivityCycleStatus.provider, 'discord'),
            eq(externalActivityCycleStatus.sourceAccountId, '12345678901234567'),
        ));
        expect(finalStatus?.status).toBe('complete');
    });
});
