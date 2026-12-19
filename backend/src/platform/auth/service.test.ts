import { expect, it } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { createAuth } from './service';

it('allows Better Auth to initialize and serve session requests', async () => {
    const connection = await createDatabase(':memory:');
    try {
        const auth = createAuth(connection.db, { upsertUserAsSystem: async () => ({ ok: true, value: null }) } as never);
        const response = await auth.handler(new Request('http://localhost:5173/auth/get-session'));
        expect(response.status).toBe(200);
        expect(await response.json()).toBeNull();
    } finally {
        connection.close();
    }
});
