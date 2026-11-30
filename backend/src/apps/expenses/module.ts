import { Elysia, t } from 'elysia';
import type { createAuthMiddleware } from '../../platform/auth';
import type { ExpenseService } from './service';

const fields = {
    kind: t.Union([t.Literal('EXPENSE'), t.Literal('INCOME'), t.Literal('TRANSFER')]),
    title: t.String({ minLength: 1, maxLength: 200 }),
    note: t.Union([t.String({ maxLength: 4000 }), t.Null()]),
    category: t.String({ minLength: 1, maxLength: 80 }),
    occurredAt: t.String({ minLength: 1 }),
    payerUserId: t.String({ minLength: 1, maxLength: 128 }),
    amountCents: t.Integer({ minimum: 1, maximum: 100000000 }),
    allocations: t.Array(t.Object({ userId: t.String({ minLength: 1, maxLength: 128 }), amountCents: t.Integer({ minimum: 0 }) }), { minItems: 1, maxItems: 100 }),
    attachmentIds: t.Optional(t.Array(t.String({ minLength: 1, maxLength: 128 }), { maxItems: 3 })),
};
const idParams = t.Object({ id: t.String({ minLength: 1, maxLength: 128 }) });

export function createExpenseModule(auth: ReturnType<typeof createAuthMiddleware>, service: ExpenseService) {
    return new Elysia({ prefix: '/expenses', name: 'expenses' }).use(auth)
        .get('/overview', async ({ status }) => {
            const result = await service.getOverview();
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true })
        .get('/history', async ({ status }) => {
            const result = await service.getHistory();
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true })
        .get('/users/:id', async ({ params, status }) => {
            const result = await service.getUserPage(params.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true, params: idParams })
        .get('/transactions/:id', async ({ params, status }) => {
            const result = await service.getTransaction(params.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true, params: idParams })
        .delete('/uploads/:id', async ({ user, params, status }) => {
            const result = await service.discardPendingUpload(user.id, params.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return { success: true };
        }, { auth: true, params: idParams })
        .post('/transactions', async ({ user, body, status }) => {
            const result = await service.create(user.id, body);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true, body: t.Object(fields) })
        .put('/transactions/:id', async ({ user, params, body, status }) => {
            const { version, ...input } = body;
            const result = await service.update(user.id, params.id, version, input);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return result.value;
        }, { auth: true, params: idParams, body: t.Object({ ...fields, version: t.Integer({ minimum: 1 }) }) })
        .delete('/transactions/:id', async ({ user, params, body, status }) => {
            const result = await service.remove(user.id, params.id, body.version);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return { deleted: true };
        }, { auth: true, params: idParams, body: t.Object({ version: t.Integer({ minimum: 1 }) }) })
        .delete('/history/:id', async ({ user, params, status }) => {
            const result = await service.deleteHistoryEntry(user.isAdmin, params.id);
            if (!result.ok) return status(result.error.status, { error: result.error });
            return { deleted: true };
        }, { auth: true, params: idParams });
}