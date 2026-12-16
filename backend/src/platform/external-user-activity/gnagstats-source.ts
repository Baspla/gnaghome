// @ts-ignore Bun provides the `bun:sqlite` module at runtime.
import { Database } from 'bun:sqlite';
import type { ExternalActivitySnapshot } from './service';

export type GnagstatsMapping = {
    discordIdToUserId: Record<string, string>;
    steamIdToUserId: Record<string, string>;
};
export type GnagstatsImportRow = { userId?: string; provider: 'discord' | 'steam'; sourceAccountId: string; snapshot: ExternalActivitySnapshot; sourceTable: string; sourceRowId: string; sourceRow: Record<string, unknown> };

export function parseGnagstatsMapping(value: unknown): GnagstatsMapping {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Mapping must be a JSON object');
    const people = (value as { people?: unknown }).people;
    if (!Array.isArray(people)) throw new Error('Mapping must contain a people array');
    const discordIdToUserId: Record<string, string> = {};
    const steamIdToUserId: Record<string, string> = {};
    for (const [index, raw] of people.entries()) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`people[${index}] must be an object`);
        const person = raw as Record<string, unknown>;
        if (typeof person.id !== 'string' || !person.id.trim()) throw new Error(`people[${index}].id must be a non-empty string`);
        for (const [key, dest] of [['discordId', discordIdToUserId], ['steamId', steamIdToUserId]] as const) {
            if (person[key] === undefined || person[key] === null || person[key] === '') continue;
            if (typeof person[key] !== 'string') throw new Error(`people[${index}].${key} must be a string`);
            const externalId = person[key] as string;
            if (dest[externalId] && dest[externalId] !== person.id) throw new Error(`Duplicate ${key}: ${externalId}`);
            dest[externalId] = person.id;
        }
    }
    return { discordIdToUserId, steamIdToUserId };
}

export function* readGnagstatsSnapshots(databasePath: string, mapping: GnagstatsMapping, batchSize = 500): Generator<GnagstatsImportRow> {
    if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error('batchSize must be a positive integer');
    const db = new Database(databasePath, { readonly: true });
    try {
        const read = function* (table: string, idField: string, convert: (row: Record<string, unknown>) => Omit<GnagstatsImportRow, 'sourceTable' | 'sourceRowId' | 'sourceRow'>) {
            if (!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) return;
            let lastRowId = 0;
            for (;;) {
                const rows = db.query(`SELECT rowid, * FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`).all(lastRowId, batchSize) as Record<string, unknown>[];
                if (!rows.length) break;
                for (const row of rows) yield { ...convert(row), sourceTable: table, sourceRowId: String(row[idField]), sourceRow: row };
                lastRowId = Number(rows[rows.length - 1].rowid);
                if (rows.length < batchSize) break;
            }
        };
        const ts = (r: Record<string, unknown>) => Number(r.timestamp) * 1000;
        yield* read('discord_game_activity', 'rowid', r => ({ provider: 'discord', sourceAccountId: String(r.discord_id), userId: mapping.discordIdToUserId[String(r.discord_id)], snapshot: { kind: 'game', externalId: `discord:${r.discord_id}:${r.timestamp}:${r.game_name}`, occurredAt: ts(r), data: { name: String(r.game_name), state: 'active', collectionInterval: interval(r.collection_interval) } } }));
        yield* read('steam_game_activity', 'rowid', r => ({ provider: 'steam', sourceAccountId: String(r.steam_id), userId: mapping.steamIdToUserId[String(r.steam_id)], snapshot: { kind: 'game', externalId: `steam:${r.steam_id}:${r.timestamp}:${r.game_name}`, occurredAt: ts(r), data: { name: String(r.game_name), state: 'active', collectionInterval: interval(r.collection_interval) } } }));
        yield* read('discord_voice_activity', 'rowid', r => ({ provider: 'discord', sourceAccountId: String(r.discord_id), userId: mapping.discordIdToUserId[String(r.discord_id)], snapshot: { kind: 'voice', externalId: `discord:${r.discord_id}:${r.timestamp}:${r.guild_id}:${r.channel_name}`, occurredAt: ts(r), data: { serverId: String(r.guild_id), channelName: String(r.channel_name), state: 'active', mute: bool(r.mute), deaf: bool(r.deaf), selfMute: bool(r.self_mute), selfDeaf: bool(r.self_deaf), selfVideo: bool(r.self_video), selfStream: bool(r.self_stream), collectionInterval: interval(r.collection_interval) } } }));
        yield* read('discord_voice_channels', 'rowid', r => ({ provider: 'discord', sourceAccountId: String(r.guild_id), snapshot: { kind: 'channel', externalId: `discord:${r.guild_id}:${r.channel_name}:${r.timestamp}`, occurredAt: ts(r), data: { serverId: String(r.guild_id), name: String(r.channel_name), memberCount: Number(r.user_count), trackedUsers: r.tracked_users, trackedCount: r.tracked_users == null ? null : Number(r.tracked_users), collectionInterval: interval(r.collection_interval) } } }));
    } finally { db.close(); }
}

function bool(value: unknown): boolean | null {
    if (value === null || value === undefined) return null;
    return value === true || value === 1 || value === '1';
}

function interval(value: unknown): number | null {
    return value == null ? null : Number(value);
}
