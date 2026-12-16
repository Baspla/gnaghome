import { expect, it } from 'bun:test';
import { Elysia } from 'elysia';
import { createAuthMiddleware } from '../auth';
import { createDatabaseOverviewModule } from './module';

it('only allows administrators to read database counts', async () => {
    let groups = '[]';
    let signedIn = true;
    const auth = createAuthMiddleware(async () => signedIn ? { user: { id: 'u', createdAt: new Date(), updatedAt: new Date(), name: 'U', email: 'u@example.test', emailVerified: true, groups, image: null }, session: { id: 's' } } : null, async () => new Response('auth'), 'admins');
    const app = new Elysia().use(createDatabaseOverviewModule(auth, { listTables: async () => ({ ok: true, value: { tables: [{ name: 'example', count: 2 }] } }) }));
    expect((await app.handle(new Request('http://localhost/admin/database'))).status).toBe(403);
    groups = '["admins"]';
    const response = await app.handle(new Request('http://localhost/admin/database'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ tables: [{ name: 'example', count: 2 }] });
    signedIn = false;
    expect((await app.handle(new Request('http://localhost/admin/database'))).status).toBe(401);
});
