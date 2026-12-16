import { eq, isNotNull } from 'drizzle-orm';
import type { AppDatabase } from '../../db';
import { steamAccount } from './schema';
import { SteamClient } from './client';
import { ok, err } from '../../lib/result';
import type { ExternalUserActivityService } from '../../platform/external-user-activity';
import { randomUUID } from 'node:crypto';
import type { BroadcastPublisher } from '../../platform/realtime/service';
import { RealtimeChannels } from '$shared/constants';

export class SteamService {
    constructor(private readonly db: AppDatabase, private readonly client: SteamClient, private readonly activity?: ExternalUserActivityService, private readonly broadcast?: BroadcastPublisher) {}
    async getSettings(userId: string) {
        const [row] = await this.db.select().from(steamAccount).where(eq(steamAccount.userId, userId)).limit(1);
        return { connected: Boolean(row?.steamId), steamId: row?.steamId ?? null, displayName: row?.displayName ?? null };
    }
    async link(userId: string, identifier: string, confirmSwitch = false) {
        if (!identifier.trim() || identifier.trim().length > 128) return err({ status: 400 as const, code: 'BAD_REQUEST' as const, message: 'Steam-Profil ungültig.' });
        let profile;
        try { profile = await this.client.lookup(identifier); } catch { return err({ status: 502 as const, code: 'PROVIDER_ERROR' as const, message: 'Steam-Profil konnte nicht geladen werden.' }); }
        if (!profile) return { ok: false as const, error: { status: 404, code: 'NOT_FOUND', message: 'Steam-Profil nicht gefunden.' } };
        const now = new Date();
        try {
            const [existing] = await this.db.select().from(steamAccount).where(eq(steamAccount.userId, userId)).limit(1);
            if (existing?.steamId && existing.steamId !== profile.steamId && !confirmSwitch) {
                return err({ status: 409 as const, code: 'CONFLICT' as const, message: 'Ein anderes Steam-Konto ist verknüpft. Bitte bestätige den Kontowechsel.' });
            }
            const [claimed] = await this.db.select({ userId: steamAccount.userId }).from(steamAccount).where(eq(steamAccount.steamId, profile.steamId)).limit(1);
            if (claimed && claimed.userId !== userId) return err({ status: 409 as const, code: 'CONFLICT' as const, message: 'Dieses Steam-Konto ist bereits mit einem anderen Konto verknüpft.' });
            await this.db.insert(steamAccount).values({ userId, steamId: profile.steamId, displayName: profile.name, createdAt: now, updatedAt: now })
                .onConflictDoUpdate({ target: steamAccount.userId, set: { steamId: profile.steamId, displayName: profile.name, updatedAt: now } });
        } catch (error) {
            return err({ status: 500 as const, code: 'INTERNAL_ERROR' as const, message: 'Das Steam-Konto konnte nicht verknüpft werden.' });
        }
        await this.publishSettingsChanged(userId);
        return ok({ connected: true, steamId: profile.steamId, displayName: profile.name });
    }
    async linkId(userId: string, steamId: string) {
        if (!/^\d{17}$/.test(steamId)) return err({ status: 400 as const, code: 'BAD_REQUEST' as const, message: 'Bitte gib eine gültige Steam-ID ein.' });
        try {
            const [claimed] = await this.db.select({ userId: steamAccount.userId }).from(steamAccount).where(eq(steamAccount.steamId, steamId)).limit(1);
            if (claimed && claimed.userId !== userId) return err({ status: 409 as const, code: 'CONFLICT' as const, message: 'Dieses Steam-Konto ist bereits mit einem anderen Konto verknüpft.' });
            const now = new Date();
            await this.db.insert(steamAccount).values({ userId, steamId, displayName: null, createdAt: now, updatedAt: now })
                .onConflictDoUpdate({ target: steamAccount.userId, set: { steamId, displayName: null, updatedAt: now } });
        } catch {
            return err({ status: 500 as const, code: 'INTERNAL_ERROR' as const, message: 'Das Steam-Konto konnte nicht verknüpft werden.' });
        }
        await this.publishSettingsChanged(userId);
        return ok(undefined);
    }
    async unlink(userId: string) {
        await this.db.update(steamAccount).set({ steamId: null, displayName: null, updatedAt: new Date() }).where(eq(steamAccount.userId, userId));
        await this.publishSettingsChanged(userId);
        return ok(undefined);
    }

    private async publishSettingsChanged(userId: string): Promise<void> {
        if (!this.broadcast) return;
        try {
            await this.broadcast([`user:${userId}`], { id: randomUUID(), occurredAt: new Date().toISOString(), type: 'steam.settings.changed', action: 'UPDATED', entityId: 'steam-settings' });
        } catch { /* Persisted settings remain authoritative; clients refetch on reconnect. */ }
    }

    async syncLinkedAccounts(cycleAt?: number) {
        if (!this.activity) return ok({ accountsSynced: 0, activitiesAdded: 0 });
        const accounts = await this.db.select().from(steamAccount).where(isNotNull(steamAccount.steamId));
        const observedAt = new Date();
        let activitiesAdded = 0;
        for (const account of accounts) {
            if (!account.steamId) continue;
            try {
                const profile = await this.client.lookup(account.steamId);
                if (!profile) throw new Error('Steam profile unavailable');
                const snapshots = profile?.game ? [{ kind: 'game' as const, externalId: `steam:${account.steamId}:${profile.gameId ?? profile.game}`, occurredAt: observedAt.getTime(), data: { gameId: profile.gameId ?? undefined, name: profile.game, state: 'playing' } }] : [];
                const result = await this.activity.ingestCycle({ provider: 'steam', sourceAccountId: account.steamId, userId: account.userId, observedAt, cycleAt, status: 'complete', snapshots });
                activitiesAdded += result.inserted;
                if (profile?.name && profile.name !== account.displayName) await this.db.update(steamAccount).set({ displayName: profile.name, updatedAt: observedAt }).where(eq(steamAccount.userId, account.userId));
            } catch {
                await this.activity.ingestCycle({ provider: 'steam', sourceAccountId: account.steamId, userId: account.userId, observedAt, cycleAt, status: 'failed', snapshots: [] });
            }
        }
        return ok({ accountsSynced: accounts.length, activitiesAdded });
    }
}
