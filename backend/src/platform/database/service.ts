import type { AppDatabase } from '../../db/connection';
import { err, ok } from '../../lib/result';

export class DatabaseOverviewService {
    constructor(private readonly db: AppDatabase) {}

    async listTables() {
        try {
            const names = this.db.$client.query("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
            const tables = names.map(({ name }) => {
                const quoted = `"${name.replaceAll('"', '""')}"`;
                const row = this.db.$client.query(`SELECT COUNT(*) AS count FROM ${quoted}`).get() as { count: number };
                return { name, count: row.count };
            });
            return ok({ tables });
        } catch {
            return err({ status: 500 as const, code: 'INTERNAL_ERROR' as const, message: 'Datenbankübersicht konnte nicht geladen werden.' });
        }
    }
}
