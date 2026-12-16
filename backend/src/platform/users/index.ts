import { Elysia, t } from 'elysia'
import { Modules } from '@gnaghome/shared/constants'
import type { AuthenticatedUser, createAuthMiddleware } from '../auth'

type UserServiceDependency = Pick<import('./service').UserService, 'getUserAsUser' | 'listUsers' | 'updateProfile'>;

function toUserProfile(
    userData: import('./schema').RedactedUser | import('./schema').UserWithProfile,
    currentUser: AuthenticatedUser,
) {
    const isCurrentUser = userData.id === currentUser.id;
    return {
        id: userData.id,
        name: userData.name,
        email: 'email' in userData ? userData.email : isCurrentUser ? currentUser.email : undefined,
        emailVerified: 'emailVerified' in userData ? userData.emailVerified : isCurrentUser ? currentUser.emailVerified : undefined,
        image: userData.image,
        createdAt: userData.createdAt,
        bio: userData.bio,
        birthday: userData.birthday,
        accentColor: userData.accentColor,
        isAdmin: isCurrentUser && currentUser.isAdmin,
    };
}

export function createUserModule(authMiddleware: ReturnType<typeof createAuthMiddleware>, userService: UserServiceDependency) {
    return new Elysia({ prefix: '/users', name: Modules.USER })
    .use(authMiddleware)
    .derive({ as: 'scoped' }, () => ({
        userService
    }))
    .get('/', async ({ user, userService, status }) => {
        if (!user.isAdmin) {
            return status(403, { error: { code: 'FORBIDDEN', message: 'Für diese Aktion sind Administratorrechte erforderlich.' } });
        }
        return await userService.listUsers();
    }, { auth: true })
    .get('/me', async ({ user, userService, status }) => {
        const result = await userService.getUserAsUser(user.id, user.id)
        if (!result.ok) {
            return status(result.error.status, { error: result.error })
        }
        return toUserProfile(result.value, user);
    }, { auth: true })
    .put('/me', async ({ user, userService, body, status }) => {
        const result = await userService.updateProfile(user.id, body);
        if (!result.ok) return status(result.error.status, { error: result.error });
        return result.value;
    }, {
        body: t.Object({
            bio: t.String({ maxLength: 300 }),
            accentColor: t.String({ pattern: '^#[0-9a-fA-F]{6}$' }),
            birthday: t.Optional(t.Union([t.String(), t.Null()])),
        }),
        auth: true,
    })
    .get('/:id', async ({ user, params, userService, status }) => {
        const result = await userService.getUserAsUser(user.id, params.id)
        if (!result.ok) {
            return status(result.error.status, { error: result.error })
        }
        return toUserProfile(result.value, user);
    }, {
        params: t.Object({
            id: t.String()
        }),
        auth: true
    })
}