import { Elysia, t } from 'elysia';
import type { createAuthMiddleware } from '../auth';
import type { UserService } from '../users/service';
import type { SteamService } from '../../integrations/steam/service';
import type { DiscordService } from '../../integrations/discord/service';

export function createAccountImportModule(auth: ReturnType<typeof createAuthMiddleware>, users: Pick<UserService, 'listUsers' | 'updateBirthday'>, steam: Pick<SteamService, 'linkId'>, discord: Pick<DiscordService, 'linkAccount'>) {
    return new Elysia({ prefix: '/admin/account-import', name: 'account-import' }).use(auth)
        .post('/', async ({ user, body, status }) => {
            if (!user.isAdmin) return status(403, { error: { code: 'FORBIDDEN', message: 'Für diese Aktion sind Administratorrechte erforderlich.' } });
            const userIds = new Set((await users.listUsers()).map(item => item.id));
            const results = [];
            for (const person of body.people) {
                const result: { id: string; steam?: { success: boolean; message?: string }; discord?: { success: boolean; message?: string }; birthday?: { success: boolean; message?: string } } = { id: person.id };
                if (!userIds.has(person.id)) {
                    const missing = { success: false, message: 'Benutzer nicht gefunden.' };
                    if (person.steamId !== undefined) result.steam = missing;
                    if (person.discordId !== undefined) result.discord = missing;
                    if (person.birthday !== undefined) result.birthday = missing;
                } else {
                    if (person.steamId !== undefined) {
                        const linked = await steam.linkId(person.id, person.steamId);
                        result.steam = linked.ok ? { success: true } : { success: false, message: linked.error.message };
                    }
                    if (person.discordId !== undefined) {
                        const linked = await discord.linkAccount(person.id, person.discordId, true);
                        result.discord = linked.ok ? { success: true } : { success: false, message: linked.error.message };
                    }
                }
                if (userIds.has(person.id) && person.birthday !== undefined) {
                    const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(person.birthday);
                    const saved = match ? await users.updateBirthday(person.id, `${match[3]}-${match[2]}-${match[1]}`) : null;
                    result.birthday = saved?.ok ? { success: true } : { success: false, message: saved ? saved.error.message : 'Geburtsdatum muss im Format TT-MM-JJJJ angegeben werden.' };
                }
                results.push(result);
            }
            return { results };
        }, { auth: true, body: t.Object({ people: t.Array(t.Object({ id: t.String({ minLength: 1, maxLength: 128 }), steamId: t.Optional(t.String({ maxLength: 128 })), discordId: t.Optional(t.String({ maxLength: 128 })), birthday: t.Optional(t.String({ maxLength: 128 })) }), { minItems: 1, maxItems: 1000 }) }) });
}
