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
    const app = new Elysia().use(createAccountImportModule(auth, { resolveOAuthAccountId: async (id: string) => ({ ok: true, value: id === 'oauth-id' ? 'u' : id }), updateBirthday } as never, steam as never, discord as never));
    const request = () => new Request('http://localhost/admin/account-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ people: [{ id: 'oauth-id', steamId: '76561198066260876', discordId: '197433566102028288', birthday: '05-10-1999' }] }) });
    expect((await app.handle(request())).status).toBe(403);
    expect(steam.linkId).not.toHaveBeenCalled();
    admin = true;
    const response = await app.handle(request());
    expect(response.status).toBe(200);
    expect(steam.linkId).toHaveBeenCalledWith('u', '76561198066260876');
    expect(discord.linkAccount).toHaveBeenCalledWith('u', '197433566102028288', true);
    expect(updateBirthday).toHaveBeenCalledWith('u', '1999-10-05');
    expect(await response.json()).toMatchObject({ results: [{ id: 'oauth-id', steam: { success: true }, discord: { success: false, message: 'Belegt' }, birthday: { success: true } }] });
});

it('reports unresolved OAuth IDs without changing any account or birthday', async () => {
    const auth = createAuthMiddleware(async () => ({ user: { id: 'a', name: 'A', email: 'a@x.test', emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date(), groups: '["admins"]' }, session: { id: 's' } }), async () => new Response(), 'admins');
    const updateBirthday = mock(async () => ({ ok: true as const, value: undefined }));
    const linkId = mock(async () => ({ ok: true as const, value: undefined }));
    const linkAccount = mock(async () => ({ ok: true as const, value: undefined }));
    const app = new Elysia().use(createAccountImportModule(auth, { resolveOAuthAccountId: async () => ({ ok: false, error: { status: 409, code: 'CONFLICT', message: 'Nicht eindeutig' } }), updateBirthday } as never, { linkId } as never, { linkAccount } as never));
    const response = await app.handle(new Request('http://localhost/admin/account-import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ people: [{ id: 'duplicate', steamId: '76561198066260876', discordId: '197433566102028288', birthday: '05-10-1999' }] }) }));
    expect(await response.json()).toMatchObject({ results: [{ id: 'duplicate', steam: { success: false, message: 'Nicht eindeutig' }, discord: { success: false }, birthday: { success: false } }] });
    expect(linkId).not.toHaveBeenCalled();
    expect(linkAccount).not.toHaveBeenCalled();
    expect(updateBirthday).not.toHaveBeenCalled();
});
