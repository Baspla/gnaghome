import { expect, it, mock } from 'bun:test';
import { Elysia } from 'elysia';
import { createAuthMiddleware } from '../auth';
import { createAccountImportModule } from './module';

it('restricts imports to admins and reports each provider result', async () => {
    let admin = false;
    const auth = createAuthMiddleware(async () => ({ user: { id: 'a', name: 'A', email: 'a@x.test', emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date(), groups: admin ? '["admins"]' : '[]' }, session: { id: 's' } }), async () => new Response(), 'admins');
    const steam = { linkId: mock(async () => ({ ok: true as const, value: undefined })) };
    const discord = { linkAccount: mock(async () => ({ ok: false as const, error: { status: 409 as const, code: 'CONFLICT' as const, message: 'Belegt' } })) };
    const updateBirthday = mock(async () => ({ ok: true as const, value: undefined }));
    const app = new Elysia().use(createAccountImportModule(auth, { listUsers: async () => [{ id: 'u' }], updateBirthday } as never, steam as never, discord as never));
    const request = () => new Request('http://localhost/admin/account-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ people: [{ id: 'u', steamId: '76561198066260876', discordId: '197433566102028288', birthday: '05-10-1999' }] }) });
    expect((await app.handle(request())).status).toBe(403);
    expect(steam.linkId).not.toHaveBeenCalled();
    admin = true;
    const response = await app.handle(request());
    expect(response.status).toBe(200);
    expect(updateBirthday).toHaveBeenCalledWith('u', '1999-10-05');
    expect(await response.json()).toMatchObject({ results: [{ id: 'u', steam: { success: true }, discord: { success: false, message: 'Belegt' }, birthday: { success: true } }] });
});
