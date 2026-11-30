import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { ok } from '../../lib/result';
import { ActivityFeedService } from '../../platform/activity-feed/service';
import { NOTIFICATION_TOPICS } from '../../platform/notifications/catalog';
import { NotificationsService } from '../../platform/notifications/service';
import { ReactionsService } from '../../platform/reactions/service';
import { user } from '../../platform/users/schema';
import { ExpenseService, EXPENSE_REACTION_TARGET, expenseTransactionExists } from './service';
import { Elysia } from 'elysia';
import { createAuthMiddleware } from '../../platform/auth';
import { createActivityFeedModule } from '../../platform/activity-feed/module';
import { UserService } from '../../platform/users/service';
import { createReactionsModule } from '../../platform/reactions/module';
import { eq } from 'drizzle-orm';

describe('expense social integration', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let activities: ActivityFeedService;
    let notifications: NotificationsService;
    let reactions: ReactionsService;
    let expenses: ExpenseService;
    let sent: Array<{ endpoint: string; url: string }>;
    const input = {
        kind: 'EXPENSE' as const, title: 'Abendessen :party:', note: null, category: 'food',
        occurredAt: '2026-11-30T12:00:00.000Z', payerUserId: 'a', amountCents: 1000,
        allocations: [{ userId: 'b', amountCents: 1000 }],
    };

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        await database.db.insert(user).values(['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), email: `${id}@example.test` })));
        sent = [];
        activities = new ActivityFeedService(database.db, async () => ok(null));
        notifications = new NotificationsService(database.db, async (subscription, payload) => { sent.push({ endpoint: subscription.endpoint, url: payload.url }); });
        reactions = new ReactionsService(database.db);
        expenses = new ExpenseService(database.db, undefined, undefined, undefined, { activities, notifications, reactions });
        expect((await notifications.registerTopics(NOTIFICATION_TOPICS)).ok).toBe(true);
        for (const id of ['a', 'b', 'c', 'd']) {
            await notifications.saveSubscription(id, { endpoint: `https://fcm.googleapis.com/${id}`, keys: { p256dh: 'key', auth: 'secret' } });
        }
    });
    afterEach(() => database.close());

    it('routes six opt-in topics using payer, allocation and pre/post edit involvement, excluding the actor', async () => {
        const topics = (await notifications.getSettings('a'));
        if (!topics.ok) throw new Error('settings failed');
        const expenseTopics = topics.value.topics.filter((topic) => topic.appId === 'expenses');
        expect(expenseTopics).toHaveLength(6);
        expect(expenseTopics.every((topic) => !topic.enabled)).toBe(true);
        for (const id of ['a', 'b', 'c', 'd']) for (const topic of expenseTopics) {
            await notifications.setPreference(id, topic.id, true);
        }
        // A participant opting out of one topic must not receive that action.
        await notifications.setPreference('b', 'expenses.transaction.created.with-me', false);
        await notifications.setPreference('a', 'expenses.transaction.created.without-me', false);
        await notifications.setPreference('d', 'expenses.transaction.created.with-me', false);
        const created = await expenses.create('c', input);
        if (!created.ok) throw new Error('create failed');
        expect(sent.map((item) => item.endpoint).sort()).toEqual(['https://fcm.googleapis.com/a', 'https://fcm.googleapis.com/d']);
        sent = [];
        for (const id of ['a', 'b', 'd']) await notifications.setPreference(id, 'expenses.transaction.updated.without-me', false);
        const updated = await expenses.update('c', created.value.id, 1, {
            ...input, kind: 'TRANSFER', payerUserId: 'd', allocations: [{ userId: 'c', amountCents: 1000 }],
        });
        expect(updated.ok).toBe(true);
        expect(sent.map((item) => item.endpoint).sort()).toEqual(['https://fcm.googleapis.com/a', 'https://fcm.googleapis.com/b', 'https://fcm.googleapis.com/d']);
        sent = [];
        for (const id of ['a', 'b']) await notifications.setPreference(id, 'expenses.transaction.deleted.with-me', false);
        await notifications.setPreference('c', 'expenses.transaction.deleted.without-me', false);
        expect((await expenses.remove('d', created.value.id, 2)).ok).toBe(true);
        expect(sent.map((item) => item.endpoint).sort()).toEqual(['https://fcm.googleapis.com/a', 'https://fcm.googleapis.com/b', 'https://fcm.googleapis.com/c']);
        expect(sent.every((item) => item.url === '/expenses/history')).toBe(true);
    });

    it('does not notify the creator even when they are both payer and allocated participant', async () => {
        await notifications.setPreference('a', 'expenses.transaction.created.with-me', true);
        await notifications.setPreference('a', 'expenses.transaction.created.without-me', true);
        await notifications.setPreference('b', 'expenses.transaction.created.without-me', true);
        const created = await expenses.create('a', { ...input, allocations: [{ userId: 'a', amountCents: 1000 }] });
        expect(created.ok).toBe(true);
        expect(sent.map((item) => item.endpoint)).toEqual(['https://fcm.googleapis.com/b']);
    });

    it('records one creation snapshot, retains it on deletion, and cleans up reactions', async () => {
        const created = await expenses.create('c', input);
        if (!created.ok) throw new Error('create failed');
        await reactions.toggleReaction('expenses.transaction', created.value.id, 'b', '❤️');
        expect((await expenses.update('c', created.value.id, 1, { ...input, title: 'Changed' })).ok).toBe(true);
        expect((await expenses.remove('c', created.value.id, 2)).ok).toBe(true);
        expect(await reactions.getReactions('expenses.transaction', created.value.id, 'b')).toMatchObject({ ok: true, value: { count: 0 } });
        const feed = await activities.getFeed('a', {}, () => true);
        if (!feed.ok) throw new Error('feed failed');
        expect(feed.value.items).toHaveLength(1);
        expect(feed.value.items[0]).toMatchObject({ type: 'expenses.transaction.created', actorUserId: 'c', targetType: 'expenses.transaction', targetId: created.value.id,
            data: { kind: 'EXPENSE', title: input.title, amountCents: 1000, payerUserId: 'a', participantUserIds: ['b'] } });
    });

    it('rolls back creation when activity persistence fails', async () => {
        await database.db.run("CREATE TRIGGER reject_expense_activity BEFORE INSERT ON activity_feed_item BEGIN SELECT RAISE(ABORT, 'activity failed'); END");
        expect(await expenses.create('c', input)).toMatchObject({ ok: false });
        expect(await expenses.getHistory()).toEqual({ ok: true, value: [] });
        const overview = await expenses.getOverview();
        expect(overview.ok && overview.value.transactions).toEqual([]);
    });

    it('returns the creation snapshot in the feed and marks the deleted target without hiding the activity', async () => {
        const created = await expenses.create('c', input);
        if (!created.ok) throw new Error('create failed');
        const auth = createAuthMiddleware(async () => ({ user: { id: 'a', name: 'A', email: 'a@example.test', emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date(), groups: '[]' }, session: { id: 's' } }), async () => new Response());
        const app = new Elysia().use(createActivityFeedModule(auth, activities, new UserService(database.db, async () => ok(null)), undefined, undefined, reactions, undefined, expenses));
        const read = async () => (await (await app.handle(new Request('http://localhost/activity-feed'))).json()) as { items: Array<Record<string, unknown>> };
        expect((await read()).items).toMatchObject([{ target: { type: 'expenses.transaction', id: created.value.id }, targetDeleted: false, data: { title: input.title } }]);
        await reactions.toggleReaction('expenses.transaction', created.value.id, 'b', '❤️');
        expect((await read()).items).toMatchObject([{ targetDeleted: false, reactionCount: 1 }]);
        await expenses.remove('c', created.value.id, 1);
        expect((await read()).items).toMatchObject([{ target: { type: 'expenses.transaction', id: created.value.id }, targetDeleted: true, data: { title: input.title } }]);
        const history = await expenses.getHistory();
        if (!history.ok) throw new Error('history failed');
        for (const entry of history.value) await expenses.deleteHistoryEntry(true, entry.id);
        expect((await read()).items).toMatchObject([{ targetDeleted: true, data: { title: input.title } }]);
        await database.db.delete(user).where(eq(user.id, 'b'));
        await database.db.delete(user).where(eq(user.id, 'c'));
        const deleted = (await read()).items;
        expect(deleted).toMatchObject([{ actor: null, targetDeleted: true, data: { actorName: 'C' } }]);
        expect((deleted[0]!.data as { people: unknown[] }).people).toContainEqual({ id: 'b', name: 'B', image: null, deleted: true });
    });

    it('rechecks target existence inside the reaction write after access was granted', async () => {
        const guarded = new ReactionsService(database.db, undefined, undefined, undefined, undefined, undefined,
            (target, tx) => target.targetType !== EXPENSE_REACTION_TARGET || expenseTransactionExists(tx, target.targetId));
        const created = await expenses.create('c', input);
        if (!created.ok) throw new Error('create failed');
        expect(await expenses.canViewTransaction('b', created.value.id)).toBe(true);
        await expenses.remove('c', created.value.id, 1);
        expect((await guarded.toggleReaction('expenses.transaction', created.value.id, 'b', '❤️')).ok).toBe(false);
        expect(await guarded.getReactions('expenses.transaction', created.value.id, 'b')).toMatchObject({ ok: true, value: { count: 0 } });
    });

    it('authorizes reaction endpoints only for authenticated users and existing expense targets', async () => {
        const created = await expenses.create('c', input);
        if (!created.ok) throw new Error('create failed');
        let signedIn = true;
        const auth = createAuthMiddleware(async () => signedIn ? ({ user: { id: 'a', name: 'A', email: 'a@example.test', emailVerified: true, image: null, createdAt: new Date(), updatedAt: new Date(), groups: '[]' }, session: { id: 's' } }) : null, async () => new Response());
        const app = new Elysia().use(createReactionsModule(auth, reactions, (viewer, type, id) => type === EXPENSE_REACTION_TARGET ? expenses.canViewTransaction(viewer, id) : Promise.resolve(false)));
        const url = `http://localhost/reactions/targets/expenses.transaction/${created.value.id}`;
        signedIn = false;
        expect((await app.handle(new Request(url))).status).toBe(401);
        signedIn = true;
        expect((await app.handle(new Request(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emoji: '❤️' }) }))).status).toBe(200);
        expect((await app.handle(new Request(url))).status).toBe(200);
        await expenses.remove('c', created.value.id, 1);
        expect((await app.handle(new Request(url))).status).toBe(404);
        expect((await app.handle(new Request(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ emoji: '❤️' }) }))).status).toBe(404);
    });

    it('keeps committed ledger writes successful when downstream notifications fail', async () => {
        const failing = new ExpenseService(database.db, undefined, undefined, undefined, {
            activities, reactions, notifications: { notifyUsers: async () => { throw new Error('offline'); }, notifyAll: async () => { throw new Error('offline'); } },
        });
        const created = await failing.create('c', input);
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        expect((await failing.update('c', created.value.id, 1, input)).ok).toBe(true);
        expect((await failing.remove('c', created.value.id, 2)).ok).toBe(true);
        expect(await failing.getHistory()).toMatchObject({ ok: true, value: expect.any(Array) });
    });

    it('keeps reactions intact if deletion rolls back and sends no side effects on a stale edit', async () => {
        const created = await expenses.create('c', input);
        if (!created.ok) throw new Error('create failed');
        await reactions.toggleReaction(EXPENSE_REACTION_TARGET, created.value.id, 'a', '🔥');
        sent = [];
        expect(await expenses.update('c', created.value.id, 9, input)).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
        expect(sent).toEqual([]);
        await database.db.run("CREATE TRIGGER reject_expense_delete BEFORE DELETE ON expense_transaction BEGIN SELECT RAISE(ABORT, 'delete failed'); END");
        expect((await expenses.remove('c', created.value.id, 1)).ok).toBe(false);
        expect(await reactions.getReactions(EXPENSE_REACTION_TARGET, created.value.id, 'a')).toMatchObject({ ok: true, value: { count: 1 } });
        expect(await expenses.canViewTransaction('a', created.value.id)).toBe(true);
    });

    it('validates typed expense activity payloads', async () => {
        const data = { kind: 'EXPENSE' as const, title: 'Test', amountCents: 100, payerUserId: 'a', participantUserIds: ['b'], actorName: 'C', people: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] };
        const input = { type: 'expenses.transaction.created' as const, actorUserId: 'c', target: { type: 'expenses.transaction' as const, id: 'test' }, data };
        expect((await activities.recordActivity(input)).ok).toBe(true);
        for (const invalid of [
            { ...input, data: { ...data, amountCents: 0 } },
            { ...input, data: { ...data, participantUserIds: ['b', 'b'] } },
            { ...input, data: { ...data, people: [{ id: 'a', name: 'A' }, { id: 'a', name: 'A' }] } },
            { ...input, target: { type: 'callit.prediction', id: 'test' } },
        ]) expect((await activities.recordActivity(invalid as never)).ok).toBe(false);
    });
});