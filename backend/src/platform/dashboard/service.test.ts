import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { user } from '../users/schema';
import { DashboardPreferencesService } from './service';

describe('dashboard preferences', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let service: DashboardPreferencesService;
    const broadcast = mock(async () => ({ ok: true as const, value: null }));
    beforeEach(async () => {
        database = await createDatabase(':memory:');
        await database.db.insert(user).values([
            { id: 'one', name: 'One', email: 'one@example.test' },
            { id: 'two', name: 'Two', email: 'two@example.test' },
        ]);
        broadcast.mockClear();
        service = new DashboardPreferencesService(database.db, broadcast);
    });
    afterEach(() => database.close());
    it('persists ordered visibility per user and publishes a private event', async () => {
        const sections = [{ id: 'expenses', visible: false }, { id: 'activity', visible: true }];
        expect(await service.updatePreferences('one', sections)).toMatchObject({ ok: true, value: { sections } });
        expect(await service.getPreferences('one')).toMatchObject({ ok: true, value: { sections } });
        expect(await service.getPreferences('two')).toMatchObject({ ok: true, value: { sections: [] } });
        expect(broadcast).toHaveBeenCalledWith(['user:one'], expect.objectContaining({ type: 'dashboard.preferences.changed', entityId: 'dashboard-preferences', action: 'UPDATED' }));
    });
    it('rejects duplicate or malformed identifiers without saving', async () => {
        expect(await service.updatePreferences('one', [{ id: 'activity', visible: true }, { id: 'activity', visible: false }])).toMatchObject({ ok: false, error: { status: 400 } });
        expect(await service.updatePreferences('one', [{ id: '', visible: true }])).toMatchObject({ ok: false, error: { status: 400 } });
        expect(await service.getPreferences('one')).toMatchObject({ ok: true, value: { sections: [] } });
    });
});

describe('dashboard preferences API', () => {
    it('requires authentication and scopes reads and writes to the authenticated user', async () => {
        const { createAuthMiddleware } = await import('../auth');
        const { createDashboardModule } = await import('./module');
        const { Elysia } = await import('elysia');
        const database = await createDatabase(':memory:');
        try {
            await database.db.insert(user).values([{ id: 'one', name: 'One', email: 'one@example.test' }, { id: 'two', name: 'Two', email: 'two@example.test' }]);
            let authenticated = true;
            const auth = createAuthMiddleware(async () => authenticated ? { user: { id: 'one', name: 'One', email: 'one@example.test', createdAt: new Date(), updatedAt: new Date(), emailVerified: true, groups: '[]', image: null }, session: { id: 'session' } } : null, async () => new Response('auth'));
            const service = new DashboardPreferencesService(database.db);
            const app = new Elysia().use(createDashboardModule(auth, service));
            const response = await app.handle(new Request('http://localhost/dashboard/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sections: [{ id: 'expenses', visible: false }] }) }));
            expect(response.status).toBe(200);
            expect(await service.getPreferences('two')).toMatchObject({ ok: true, value: { sections: [] } });
            authenticated = false;
            expect((await app.handle(new Request('http://localhost/dashboard/preferences'))).status).toBe(401);
        } finally { database.close(); }
    });
});
