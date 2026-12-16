import { Client, GatewayIntentBits, ActivityType, type Guild } from 'discord.js';
import type { DiscordBotGateway, DiscordGuildSnapshot, DiscordMemberSnapshot } from './service';

/** Live Discord gateway adapter. Presence and voice state intents are required for gnagstats-compatible collection. */
export class DiscordClient implements DiscordBotGateway {
    private readonly client = new Client({ intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences,
        GatewayIntentBits.GuildVoiceStates,
    ] });
    private loginPromise: Promise<string> | null = null;
    private token: string | null = null;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;

    async start(token: string): Promise<void> {
        if (!token.trim()) throw new Error('Discord bot token is required');
        this.token = token;
        try {
            this.loginPromise ??= this.client.login(token);
            await this.loginPromise;
        } catch (error) {
            this.loginPromise = null;
            this.retryTimer ??= setTimeout(() => {
                this.retryTimer = null;
                if (this.token) void this.start(this.token).catch(() => undefined);
            }, 30_000);
            this.retryTimer.unref?.();
            throw error;
        }
    }

    async stop(): Promise<void> {
        this.client.destroy();
        this.loginPromise = null;
        this.token = null;
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.retryTimer = null;
    }

    isReady(): boolean { return this.client.isReady(); }

    async getGuildSnapshots(guildIds: readonly string[]): Promise<DiscordGuildSnapshot[]> {
        if (!this.isReady()) throw new Error('Discord client is not ready');
        const snapshots: DiscordGuildSnapshot[] = [];
        for (const id of guildIds) {
            const guild = this.client.guilds.cache.get(id);
            if (!guild) throw new Error(`Configured Discord guild ${id} is unavailable`);
            if (!guild.members.cache.size) await guild.members.fetch();
            snapshots.push(await this.toSnapshot(guild));
        }
        return snapshots;
    }

    private async toSnapshot(guild: Guild): Promise<DiscordGuildSnapshot> {
        const members = [...guild.members.cache.values()];
        const voiceChannels = guild.channels.cache.filter(channel => channel.isVoiceBased()).map(channel => ({
            id: channel.id,
            name: channel.name,
            members: channel.members.map(member => this.memberSnapshot(member)),
        }));
        return { id: guild.id, voiceChannels, members: members.map(member => this.memberSnapshot(member)) };
    }

    private memberSnapshot(member: import('discord.js').GuildMember): DiscordMemberSnapshot {
        return {
            id: member.id,
            presenceAvailable: member.presence !== null,
            activities: (member.presence?.activities ?? []).filter(activity => activity.type === ActivityType.Playing).map(activity => ({ type: 'playing', name: activity.name })),
            voice: member.voice.channelId && member.voice.channel
                ? {
                    guildId: member.guild.id,
                    channelId: member.voice.channelId,
                    channelName: member.voice.channel.name,
                    selfDeaf: Boolean(member.voice.selfDeaf),
                    selfMute: Boolean(member.voice.selfMute),
                    selfStream: Boolean(member.voice.streaming),
                    selfVideo: Boolean(member.voice.selfVideo),
                }
                : null,
        };
    }
}
