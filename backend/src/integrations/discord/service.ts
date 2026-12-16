import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/connection';
import { err, ok, type BadRequestError, type ConflictError, type InternalError, type Result } from '../../lib/result';
import { createLogger } from '../../lib/logger';
import type { BroadcastPublisher } from '../../platform/realtime/service';
import type { DiscordSettingsChangedEvent } from '$shared/dto/platform-event';
import { discordAccount } from './schema';
import type { ExternalUserActivityService, ExternalActivitySnapshot } from '../../platform/external-user-activity/service';

const logger = createLogger('discord');
export type DiscordAccountSettings = { connected: boolean; discordId: string | null; displayName: string | null };
export type DiscordMemberSnapshot = {
    id: string;
    presenceAvailable?: boolean;
    activities: Array<{ type: 'playing' | string; name: string }>;
    voice: null | { guildId: string; channelId: string; channelName: string; selfDeaf?: boolean; selfMute?: boolean; selfStream?: boolean; selfVideo?: boolean };
};
export type DiscordGuildSnapshot = {
    id: string;
    voiceChannels: Array<{ id: string; name: string; members: DiscordMemberSnapshot[] }>;
    members: DiscordMemberSnapshot[];
};
/** Adapter implemented by the Discord bot runtime; gateway intents must include guilds, members, presences and voice states. */
export interface DiscordBotGateway {
    isReady(): boolean;
    getGuildSnapshots(guildIds: readonly string[]): Promise<DiscordGuildSnapshot[]>;
}
function validDiscordId(value: unknown): value is string {
    return typeof value === 'string' && /^\d{17,20}$/.test(value);
}
function settings(row: typeof discordAccount.$inferSelect | undefined): DiscordAccountSettings {
    const connected = !!row?.discordId;
    return { connected, discordId: connected ? row!.discordId : null, displayName: connected ? row!.displayName : null };
}

export class DiscordService {
    constructor(
        private readonly db: AppDatabase,
        private readonly broadcast: BroadcastPublisher = async () => ok(null),
        private readonly clock: () => Date = () => new Date(),
    ) {}

    async getAccountSettings(userId: string): Promise<Result<DiscordAccountSettings, InternalError>> {
        try {
            const [row] = await this.db.select().from(discordAccount).where(eq(discordAccount.userId, userId)).limit(1);
            return ok(settings(row));
        } catch (error) {
            logger.error('failed to read Discord settings', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Discord-Einstellungen konnten nicht geladen werden.' });
        }
    }

    async linkAccount(userId: string, identifier: string, confirmSwitch = false): Promise<Result<DiscordAccountSettings, BadRequestError | ConflictError | InternalError>> {
        if (!validDiscordId(identifier)) return err({ status: 400, code: 'BAD_REQUEST', message: 'Bitte gib eine gültige Discord-ID ein.' });
        try {
            const [claimed] = await this.db.select({ userId: discordAccount.userId }).from(discordAccount)
                .where(and(eq(discordAccount.discordId, identifier), sql`${discordAccount.userId} <> ${userId}`)).limit(1);
            if (claimed) return err({ status: 409, code: 'CONFLICT', message: 'Dieses Discord-Konto ist bereits verknüpft.' });
            const now = this.clock();
            const [existing] = await this.db.select().from(discordAccount).where(eq(discordAccount.userId, userId)).limit(1);
            if (existing?.discordId && existing.discordId !== identifier && !confirmSwitch) {
                return err({ status: 409, code: 'CONFLICT', message: 'Ein anderes Discord-Konto ist verknüpft. Bitte bestätige den Kontowechsel.' });
            }
            await this.db.insert(discordAccount).values({ userId, discordId: identifier, displayName: null, createdAt: existing?.createdAt ?? now, updatedAt: now })
                .onConflictDoUpdate({ target: discordAccount.userId, set: { discordId: identifier, displayName: null, updatedAt: now } });
            await this.publishSettingsChanged(userId);
            return ok({ connected: true, discordId: identifier, displayName: null });
        } catch (error) {
            logger.error('failed to link Discord account', { userId, error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Das Discord-Konto konnte nicht verknüpft werden.' });
        }
    }

    async unlinkAccount(userId: string): Promise<Result<void, InternalError>> {
        try {
            const now = this.clock();
            await this.db.insert(discordAccount).values({ userId, discordId: null, displayName: null, createdAt: now, updatedAt: now })
                .onConflictDoUpdate({ target: discordAccount.userId, set: { discordId: null, displayName: null, updatedAt: now } });
            await this.publishSettingsChanged(userId);
            return ok(undefined);
        } catch (error) {
            logger.error('failed to unlink Discord account', { userId, error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Das Discord-Konto konnte nicht getrennt werden.' });
        }
    }

    /** Collect one gnagstats-compatible five-minute observation through the shared activity platform contract. */
    async collectCycle(gateway: DiscordBotGateway, activity: Pick<ExternalUserActivityService, 'ingestCycle'>, guildIds: readonly string[], scheduledFor: Date | null = null): Promise<Result<{ accounts: number; snapshots: number }, InternalError>> {
        const observedAt = this.clock();
        const cycleAt = scheduledFor?.getTime() ?? observedAt.getTime();
        try {
            const links = await this.db.select({ userId: discordAccount.userId, discordId: discordAccount.discordId })
                .from(discordAccount).where(sql`${discordAccount.discordId} IS NOT NULL`);
            const userByDiscordId = new Map(links.flatMap(link => link.discordId ? [[link.discordId, link.userId] as const] : []));
            if (!gateway.isReady()) {
                await this.recordFailedAccountCycles(activity, links, observedAt, cycleAt);
                return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Der Discord-Bot ist nicht bereit.' });
            }
            let guilds: DiscordGuildSnapshot[];
            try {
                guilds = await gateway.getGuildSnapshots(guildIds);
            } catch (error) {
                await this.recordFailedAccountCycles(activity, links, observedAt, cycleAt);
                logger.warn('Discord gateway snapshot unavailable; failed cycles recorded', { error: String(error) });
                return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Discord-Guild-Daten konnten nicht geladen werden.' });
            }
            let snapshotCount = 0;
            const seenUsers = new Set<string>();
            for (const guild of guilds) {
                const byMember = new Map(guild.members.map(member => [member.id, member]));
                for (const channel of guild.voiceChannels) for (const member of channel.members) if (!byMember.has(member.id)) byMember.set(member.id, member);
                for (const [discordId, userId] of userByDiscordId) {
                    const member = byMember.get(discordId);
                    if (!member) continue;
                    seenUsers.add(discordId);
                    const snapshots: ExternalActivitySnapshot[] = member.activities.filter(a => a.type === 'playing' && a.name.trim()).map(a => ({
                        kind: 'game', externalId: `discord:${discordId}:${a.name}`, occurredAt: observedAt.getTime(), data: { name: a.name, state: 'active' },
                    }));
                    const voiceChannel = guild.voiceChannels.find(channel => channel.members.some(candidate => candidate.id === discordId));
                    const voice = voiceChannel ? member.voice : null;
                    if (voice && voiceChannel) snapshots.push({
                        kind: 'voice', externalId: `discord:${discordId}:${guild.id}:${voiceChannel.id}`, occurredAt: observedAt.getTime(),
                        data: { serverId: guild.id, channelId: voiceChannel.id, channelName: voiceChannel.name, state: 'active', flags: (voice.selfDeaf ? 1 : 0) | (voice.selfMute ? 2 : 0) | (voice.selfStream ? 4 : 0) | (voice.selfVideo ? 8 : 0) },
                    });
                    await activity.ingestCycle({ provider: 'discord', sourceAccountId: discordId, userId, observedAt, cycleAt, status: member.presenceAvailable === false ? 'partial' : 'complete', snapshots });
                    snapshotCount += snapshots.length;
                }
                for (const channel of guild.voiceChannels) {
                    if (!channel.members.length) continue;
                    const trackedCount = channel.members.filter(member => userByDiscordId.has(member.id)).length;
                    await activity.ingestCycle({ provider: 'discord', sourceAccountId: guild.id, observedAt, cycleAt, status: 'complete', snapshots: [{
                        kind: 'channel', externalId: `discord:${guild.id}:${channel.id}`, occurredAt: observedAt.getTime(),
                        data: { serverId: guild.id, name: channel.name, memberCount: channel.members.length, trackedCount },
                    }] });
                    snapshotCount++;
                }
            }
            for (const [discordId, userId] of userByDiscordId) if (!seenUsers.has(discordId)) {
                await activity.ingestCycle({ provider: 'discord', sourceAccountId: discordId, userId, observedAt, cycleAt, status: 'partial', snapshots: [] });
            }
            return ok({ accounts: links.length, snapshots: snapshotCount });
        } catch (error) {
            logger.error('Discord collection failed', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Discord-Aktivitäten konnten nicht gesammelt werden.' });
        }
    }

    private async recordFailedAccountCycles(
        activity: Pick<ExternalUserActivityService, 'ingestCycle'>,
        links: Array<{ userId: string; discordId: string | null }>,
        observedAt: Date,
        cycleAt: number,
    ): Promise<void> {
        for (const link of links) {
            if (!link.discordId) continue;
            await activity.ingestCycle({ provider: 'discord', sourceAccountId: link.discordId, userId: link.userId, observedAt, cycleAt, status: 'failed', snapshots: [] });
        }
    }

    private async publishSettingsChanged(userId: string): Promise<void> {
        const event: DiscordSettingsChangedEvent = { id: randomUUID(), occurredAt: this.clock().toISOString(), type: 'discord.settings.changed', action: 'UPDATED', entityId: 'discord-settings' };
        try {
            const result = await this.broadcast([`user:${userId}`], event);
            if (!result.ok) logger.warn('Discord settings invalidation failed; clients will recover by refetching', { error: result.error.message });
        } catch (error) {
            logger.warn('Discord settings invalidation failed; clients will recover by refetching', { error: String(error) });
        }
    }
}
