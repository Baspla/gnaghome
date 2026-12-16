import { describe, expect, it } from 'bun:test';
import { parseGnagstatsMapping } from './gnagstats-source';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGnagstatsSnapshots } from './gnagstats-source';

describe('parseGnagstatsMapping', () => {
    it('maps Discord and Steam identities to application users', () => {
        expect(parseGnagstatsMapping({ people: [{ id: 'u1', discordId: 'd1', steamId: 's1' }] })).toEqual({ discordIdToUserId: { d1: 'u1' }, steamIdToUserId: { s1: 'u1' } });
    });
    it('rejects duplicate external identities assigned to different users', () => {
        expect(() => parseGnagstatsMapping({ people: [{ id: 'u1', steamId: 's1' }, { id: 'u2', steamId: 's1' }] })).toThrow('Duplicate steamId: s1');
    });
});

it('yields mapped and unmapped rows with their source row ids', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gnagstats-'));
    const path = join(dir, 'legacy.sqlite');
    const db = new Database(path);
    db.run('CREATE TABLE discord_game_activity (timestamp INTEGER, discord_id TEXT, game_name TEXT, collection_interval INTEGER)');
    db.run("INSERT INTO discord_game_activity VALUES (100, 'd1', 'A', 30), (101, 'unknown', 'B', NULL)");
    db.run('CREATE TABLE steam_game_activity (timestamp INTEGER, steam_id TEXT, game_name TEXT, collection_interval INTEGER)');
    db.run('CREATE TABLE discord_voice_activity (timestamp INTEGER, discord_id TEXT, channel_name TEXT, guild_id TEXT, mute INTEGER, deaf INTEGER, self_video INTEGER, self_stream INTEGER, collection_interval INTEGER)');
    db.run("INSERT INTO discord_voice_activity VALUES (102, 'd1', 'voice', 'g1', 1, 0, 1, 0, 45)");
    db.run('CREATE TABLE discord_voice_channels (timestamp INTEGER, channel_name TEXT, guild_id TEXT, user_count INTEGER, tracked_users INTEGER, collection_interval INTEGER)');
    db.run("INSERT INTO discord_voice_channels VALUES (103, 'voice', 'g1', 4, 2, NULL)");
    db.close();
    try {
        const rows = [...readGnagstatsSnapshots(path, { discordIdToUserId: { d1: 'u1' }, steamIdToUserId: {} }, 1)];
        expect(rows.map(row => [row.userId, row.sourceRowId, row.snapshot.kind])).toEqual([['u1', '1', 'game'], [undefined, '2', 'game'], ['u1', '1', 'voice'], [undefined, '1', 'channel']]);
        expect(rows[0]?.snapshot).toMatchObject({ kind: 'game', data: { collectionInterval: 30 } });
        expect(rows[1]?.snapshot).toMatchObject({ kind: 'game', data: { collectionInterval: null } });
        expect(rows[2]?.snapshot).toMatchObject({ kind: 'voice', data: { mute: true, deaf: false, selfVideo: true, selfStream: false, collectionInterval: 45 } });
        expect(rows[3]?.snapshot).toMatchObject({ kind: 'channel', data: { trackedUsers: 2, trackedCount: 2, collectionInterval: null } });
        expect(rows[2]).toMatchObject({ provider: 'discord', sourceAccountId: 'd1' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
