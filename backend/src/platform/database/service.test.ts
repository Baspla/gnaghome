import { expect, it } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { DatabaseOverviewService } from './service';

it('discovers tables dynamically and counts their rows including quoted identifiers', async () => {
    const database = await createDatabase(':memory:');
    try {
        database.db.$client.exec('CREATE TABLE "odd""name" (value TEXT); INSERT INTO "odd""name" VALUES (\'a\'), (\'b\')');
        const result = await new DatabaseOverviewService(database.db).listTables();
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.value.tables).toContainEqual({ name: 'odd"name', count: 2 });
    } finally { database.close(); }
});
