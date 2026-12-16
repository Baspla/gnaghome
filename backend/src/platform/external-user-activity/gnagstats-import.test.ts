import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGnagstatsImport } from './gnagstats-import';

describe('runGnagstatsImport', () => {
    it('resumes from durable cursor, validates mapped users, and does not duplicate rows', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'gnagstats-job-'));
        const source = join(dir, 'source.sqlite'); const mapping = join(dir, 'mapping.json');
        const legacy = new Database(source);
        legacy.run('CREATE TABLE discord_game_activity (timestamp INTEGER, discord_id TEXT, game_name TEXT)');
        legacy.run("INSERT INTO discord_game_activity VALUES (100,'d1','A'),(101,'d1','B'),(102,'unmapped','C')");
        legacy.exec('CREATE TABLE discord_voice_channels (timestamp INTEGER, channel_name TEXT, guild_id TEXT, user_count INTEGER, tracked_users INTEGER, collection_interval INTEGER)');
        legacy.run("INSERT INTO discord_voice_channels VALUES (103,'voice','g1',4,2,NULL),(104,'empty','g1',6,NULL,NULL)"); legacy.close();
        writeFileSync(mapping, JSON.stringify({ people: [{ id: 'u1', discordId: 'd1' }] }));
        const sqlite = new Database(':memory:');
        sqlite.exec(`CREATE TABLE user (id TEXT PRIMARY KEY); INSERT INTO user VALUES ('u1');
          CREATE TABLE account (account_id TEXT, user_id TEXT); INSERT INTO account VALUES ('oidc-subject', 'u1');
          CREATE TABLE external_activity_snapshot (id TEXT PRIMARY KEY,user_id TEXT,provider TEXT,source_account_id TEXT,kind TEXT,external_id TEXT,cycle_at INTEGER,observed_at INTEGER,occurred_at INTEGER,started_at INTEGER,ended_at INTEGER,voice_flags INTEGER,tracked_count INTEGER,provenance TEXT,data TEXT NOT NULL,imported_at INTEGER NOT NULL,UNIQUE(provider,source_account_id,kind,external_id,cycle_at));
          CREATE TABLE external_activity_cycle_status (provider TEXT,source_account_id TEXT,cycle_at INTEGER,status TEXT,observed_at INTEGER,detail TEXT,UNIQUE(provider,source_account_id,cycle_at));
          CREATE TABLE gnagstats_import_job (id TEXT PRIMARY KEY,fingerprint TEXT UNIQUE NOT NULL,source_path TEXT NOT NULL,mapping_path TEXT NOT NULL,status TEXT NOT NULL,cursor INTEGER NOT NULL,report TEXT NOT NULL,started_at INTEGER,updated_at INTEGER NOT NULL);`);
        const db = drizzle(sqlite) as never;
        try {
            sqlite.exec("CREATE TRIGGER fail_first BEFORE INSERT ON external_activity_snapshot BEGIN SELECT RAISE(ABORT, 'temporary failure'); END;");
            await expect(runGnagstatsImport(db, source, mapping, 1)).rejects.toThrow('temporary failure');
            expect(sqlite.query('SELECT cursor FROM gnagstats_import_job').get()).toEqual({ cursor: 0 });
            sqlite.exec('DROP TRIGGER fail_first');
            const report = await runGnagstatsImport(db, source, mapping, 1);
            expect(report).toMatchObject({ processed: 5, inserted: 4, unmapped: 1, failedRows: 0 });
            expect(sqlite.query('SELECT count(*) n FROM external_activity_snapshot').get()).toEqual({ n: 4 });
            expect(sqlite.query("SELECT tracked_count FROM external_activity_snapshot WHERE kind='channel' ORDER BY occurred_at").all()).toEqual([{ tracked_count: 2 }, { tracked_count: null }]);
            expect(sqlite.query('SELECT count(*) n FROM external_activity_cycle_status').get()).toEqual({ n: 0 });
            expect(await runGnagstatsImport(db, source, mapping, 1)).toEqual(report);
        } finally { sqlite.close(); rmSync(dir, { recursive: true, force: true }); }
    });

    it('resolves an OIDC account ID to its internal user ID and rejects ambiguous account IDs', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'gnagstats-account-'));
        const source = join(dir, 'source.sqlite'); const mapping = join(dir, 'mapping.json');
        const legacy = new Database(source);
        legacy.exec("CREATE TABLE discord_game_activity (timestamp INTEGER, discord_id TEXT, game_name TEXT); INSERT INTO discord_game_activity VALUES (100,'d1','A');"); legacy.close();
        writeFileSync(mapping, JSON.stringify({ people: [{ id: 'oidc-subject', discordId: 'd1' }] }));
        const sqlite = new Database(':memory:');
        sqlite.exec(`CREATE TABLE user (id TEXT PRIMARY KEY); INSERT INTO user VALUES ('u1'), ('u2');
          CREATE TABLE account (account_id TEXT, user_id TEXT); INSERT INTO account VALUES ('oidc-subject', 'u1'), ('oidc-subject', 'u2');
          CREATE TABLE external_activity_snapshot (id TEXT PRIMARY KEY,user_id TEXT,provider TEXT,source_account_id TEXT,kind TEXT,external_id TEXT,cycle_at INTEGER,observed_at INTEGER,occurred_at INTEGER,started_at INTEGER,ended_at INTEGER,voice_flags INTEGER,tracked_count INTEGER,provenance TEXT,data TEXT NOT NULL,imported_at INTEGER NOT NULL,UNIQUE(provider,source_account_id,kind,external_id,cycle_at));
          CREATE TABLE gnagstats_import_job (id TEXT PRIMARY KEY,fingerprint TEXT UNIQUE NOT NULL,source_path TEXT NOT NULL,mapping_path TEXT NOT NULL,status TEXT NOT NULL,cursor INTEGER NOT NULL,report TEXT NOT NULL,started_at INTEGER,updated_at INTEGER NOT NULL);`);
        try {
            await expect(runGnagstatsImport(drizzle(sqlite) as never, source, mapping)).rejects.toThrow('Ambiguous mapped user: oidc-subject');
            sqlite.exec("DELETE FROM account WHERE user_id = 'u2'");
            await runGnagstatsImport(drizzle(sqlite) as never, source, mapping);
            expect(sqlite.query('SELECT user_id FROM external_activity_snapshot').get()).toEqual({ user_id: 'u1' });
        } finally { sqlite.close(); rmSync(dir, { recursive: true, force: true }); }
    });

    it('rejects mappings to users absent from the application database', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'gnagstats-map-'));
        const source = join(dir, 'source.sqlite'); const mapping = join(dir, 'mapping.json');
        const legacy = new Database(source); legacy.run('CREATE TABLE discord_game_activity (timestamp INTEGER, discord_id TEXT, game_name TEXT)'); legacy.close();
        writeFileSync(mapping, JSON.stringify({ people: [{ id: 'missing', discordId: 'd1' }] }));
        const sqlite = new Database(':memory:'); sqlite.exec(`CREATE TABLE user (id TEXT PRIMARY KEY); CREATE TABLE account (account_id TEXT, user_id TEXT); CREATE TABLE gnagstats_import_job (id TEXT PRIMARY KEY,fingerprint TEXT UNIQUE NOT NULL,source_path TEXT NOT NULL,mapping_path TEXT NOT NULL,status TEXT NOT NULL,cursor INTEGER NOT NULL,report TEXT NOT NULL,started_at INTEGER,updated_at INTEGER NOT NULL);`);
        try { await expect(runGnagstatsImport(drizzle(sqlite) as never, source, mapping)).rejects.toThrow('Unknown mapped user: missing'); }
        finally { sqlite.close(); rmSync(dir, { recursive: true, force: true }); }
    });
});
