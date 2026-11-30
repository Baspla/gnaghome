import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Elysia } from 'elysia';
import { createDatabase } from '../../db/connection';
import { ok } from '../../lib/result';
import { createAuthMiddleware } from '../../platform/auth';
import { user } from '../../platform/users/schema';
import { ExpenseService } from './service';
import { createExpenseModule } from './module';

describe('expense HTTP MVP', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let service: ExpenseService;
    let authenticated = true;
    let admin = false;
    let actor = 'a';
    const broadcast = mock(async () => ok(null));
    const input = { kind: 'EXPENSE', title: 'Essen', note: null, category: 'other', occurredAt: '2026-11-30T12:00:00.000Z', payerUserId: 'b', amountCents: 1000, allocations: [{ userId: 'a', amountCents: 500 }, { userId: 'b', amountCents: 500 }] };
    function app() {
        const auth = createAuthMiddleware(async () => authenticated ? { user: { id: actor, name: actor, email: `${actor}@example.test`, emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date(), groups: admin ? '["admins"]' : '[]' }, session: { id: 'session' } } : null, async () => new Response('auth'), 'admins');
        return new Elysia().use(createExpenseModule(auth, service));
    }
    function request(path: string, method = 'GET', body?: unknown) {
        return app().handle(new Request(`http://localhost/expenses${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    }
    beforeEach(async () => {
        authenticated = true; admin = false; actor = 'a'; broadcast.mockClear();
        database = await createDatabase(':memory:');
        await database.db.insert(user).values([{ id: 'a', name: 'Alice', email: 'a@example.test' }, { id: 'b', name: 'Bob', email: 'b@example.test' }]);
        service = new ExpenseService(database.db, () => new Date('2026-11-30T13:00:00Z'), broadcast);
    });
    afterEach(() => database.close());
    it('requires authentication for reads and writes', async () => {
        authenticated = false;
        expect((await request('/overview')).status).toBe(401);
        expect((await request('/transactions/unknown')).status).toBe(401);
        expect((await request('/transactions', 'POST', input)).status).toBe(401);
    });
    it('creates, edits and deletes as different users and publishes collection changes', async () => {
        const createdResponse = await request('/transactions', 'POST', input);
        expect(createdResponse.status).toBe(200);
        const created = await createdResponse.json() as { id: string; version: number };
        actor = 'b';
        expect((await request(`/transactions/${created.id}`, 'PUT', { ...input, version: 1, title: 'Neu' })).status).toBe(200);
        expect((await request(`/transactions/${created.id}`, 'PUT', { ...input, version: 1 })).status).toBe(409);
        const overview = await (await request('/overview')).json() as { transactions: Array<{ title: string }>; users: Array<{ id: string }> };
        expect(overview.transactions[0]?.title).toBe('Neu');
        expect(overview.users).toHaveLength(2);
        expect((await request(`/transactions/${created.id}`, 'DELETE', { version: 2 })).status).toBe(200);
        const history = await (await request('/history')).json() as Array<{ action: string }>;
        expect(history.map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED', 'UPDATED']);
        expect(broadcast).toHaveBeenCalledTimes(3);
        expect(broadcast.mock.calls[0]).toMatchObject([['public'], { type: 'expenses.changed', entityId: 'expenses', action: 'CREATED' }]);
    });
    it('allows only admins to delete history entries', async () => {
        await request('/transactions', 'POST', input);
        const history = await (await request('/history')).json() as Array<{ id: string }>;
        expect((await request(`/history/${history[0]!.id}`, 'DELETE')).status).toBe(403);
        admin = true;
        expect((await request(`/history/${history[0]!.id}`, 'DELETE')).status).toBe(200);
    });
    it('rejects malformed mutations and leaves the ledger untouched', async () => {
        expect((await request('/transactions', 'POST', { ...input, allocations: [{ userId: 'missing', amountCents: 1000 }] })).status).toBe(400);
        expect((await request('/transactions', 'POST', { ...input, amountCents: 1.5 })).status).toBe(422);
        const overview = await (await request('/overview')).json() as { transactions: unknown[] };
        expect(overview.transactions).toEqual([]);
    });
    it('returns an individual transaction and 404 after deletion', async () => {
        const created = await (await request('/transactions', 'POST', input)).json() as { id: string };
        const response = await request(`/transactions/${created.id}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ id: created.id, title: 'Essen', allocations: input.allocations });
        await request(`/transactions/${created.id}`, 'DELETE', { version: 1 });
        expect((await request(`/transactions/${created.id}`)).status).toBe(404);
    });
});