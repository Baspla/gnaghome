import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createDatabase } from '../../db/connection';
import { user } from '../../platform/users/schema';
import { storedFile } from '../../platform/files/schema';
import type { FilesService } from '../../platform/files/service';
import { ExpenseService } from './service';

describe('ExpenseService', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let service: ExpenseService;
    const input = {
        kind: 'EXPENSE' as const, title: 'Abendessen', note: null, category: 'food',
        occurredAt: '2026-11-30T12:00:00.000Z', payerUserId: 'a', amountCents: 1001,
        allocations: [{ userId: 'a', amountCents: 501 }, { userId: 'b', amountCents: 500 }],
    };
    beforeEach(async () => {
        database = await createDatabase(':memory:');
        await database.db.insert(user).values([
            { id: 'a', name: 'Alice', email: 'a@example.test' },
            { id: 'b', name: 'Bob', email: 'b@example.test' },
            { id: 'c', name: 'Cara', email: 'c@example.test' },
        ]);
        service = new ExpenseService(database.db, () => new Date('2026-11-30T13:00:00.000Z'));
    });
    afterEach(() => database.close());

    it('records the creator separately from participants and calculates the ledger and history', async () => {
        const created = await service.create('c', input);
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        expect(created.value).toMatchObject({ createdByUserId: 'c', payerUserId: 'a', allocations: input.allocations });
        const overview = await service.getOverview();
        expect(overview.ok).toBe(true);
        if (!overview.ok) return;
        expect(overview.value.balances).toEqual([{ userId: 'a', balanceCents: 500 }, { userId: 'b', balanceCents: -500 }]);
        expect(overview.value.settlement?.transfers).toEqual([{ fromUserId: 'b', toUserId: 'a', amountCents: 500 }]);
        const history = await service.getHistory();
        expect(history.ok).toBe(true);
        if (history.ok) expect(history.value).toMatchObject([{ action: 'CREATED', actorUserId: 'c', transactionId: created.value.id, before: null, after: { title: 'Abendessen' } }]);
    });

    it('rejects malformed amounts, duplicate allocations, unknown people, and blank titles without writing history', async () => {
        for (const invalid of [
            { ...input, title: '  ' },
            { ...input, amountCents: 1.1 },
            { ...input, allocations: [] },
            { ...input, allocations: [{ userId: 'a', amountCents: 1000 }] },
            { ...input, allocations: [{ userId: 'a', amountCents: 1 }, { userId: 'a', amountCents: 1000 }] },
            { ...input, allocations: [{ userId: 'missing', amountCents: 1001 }] },
            { ...input, payerUserId: 'missing' },
            { ...input, occurredAt: 'invalid' },
        ]) expect((await service.create('c', invalid)).ok).toBe(false);
        expect(await service.getHistory()).toEqual({ ok: true, value: [] });
    });

    it('supports edits by another user and rejects stale versions without changing history', async () => {
        const created = await service.create('c', input);
        if (!created.ok) throw new Error('create failed');
        const updated = await service.update('b', created.value.id, 1, { ...input, title: 'Geändert', amountCents: 2000, allocations: [{ userId: 'b', amountCents: 2000 }] });
        expect(updated).toMatchObject({ ok: true, value: { version: 2, title: 'Geändert' } });
        const stale = await service.update('a', created.value.id, 1, input);
        expect(stale).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
        const history = await service.getHistory();
        if (!history.ok) throw new Error('history failed');
        expect(history.value).toHaveLength(2);
        expect(history.value.find((entry) => entry.action === 'UPDATED')).toMatchObject({ actorUserId: 'b', before: { title: 'Abendessen' }, after: { title: 'Geändert' } });
    });

    it('records only non-zero per-person allocation differences when the total amount is unchanged', async () => {
        const created = await service.create('c', input);
        if (!created.ok) throw new Error('create failed');
        const allocations = [
            { userId: 'a', amountCents: 400 },
            { userId: 'b', amountCents: 500 },
            { userId: 'c', amountCents: 101 },
        ];
        const updated = await service.update('c', created.value.id, 1, { ...input, allocations });
        expect(updated).toMatchObject({ ok: true, value: { amountCents: input.amountCents, allocations } });

        const history = await service.getHistory();
        if (!history.ok) throw new Error('history failed');
        const change = history.value.find((entry) => entry.action === 'UPDATED');
        expect(change?.after).toMatchObject({
            amountCents: input.amountCents,
            allocationDiffs: [
                { userId: 'a', amountCents: -101 },
                { userId: 'c', amountCents: 101 },
            ],
        });
        expect(change?.after?.allocations).toEqual(allocations);
    });

    it('uses the transfer recipient wording for expense summaries', async () => {
        const { participantSummary } = await import('../../../../frontend/src/lib/components/expenses/participant-summary');
        expect(participantSummary('EXPENSE', input.allocations)).toEqual({ preposition: 'für', recipient: '2 Personen' });
        expect(participantSummary('INCOME', [{ userId: 'a', amountCents: 1001 }])).toEqual({ preposition: 'für', recipient: 'a' });
        expect(participantSummary('TRANSFER', [{ userId: 'b', amountCents: 1001 }])).toEqual({ preposition: 'an', recipient: 'b' });
    });

    it('records deletion, removes balance effects, and restricts history deletion to admins', async () => {
        const created = await service.create('c', input);
        if (!created.ok) throw new Error('create failed');
        expect(await service.remove('b', created.value.id, 1)).toEqual({ ok: true, value: null });
        const overview = await service.getOverview();
        if (!overview.ok) throw new Error('overview failed');
        expect(overview.value.transactions).toEqual([]);
        expect(overview.value.balances).toEqual([]);
        const history = await service.getHistory();
        if (!history.ok) throw new Error('history failed');
        const deleted = history.value.find((entry) => entry.action === 'DELETED');
        expect(deleted).toMatchObject({ actorUserId: 'b', before: { title: 'Abendessen' }, after: null });
        if (!deleted) throw new Error('history entry missing');
        expect(await service.deleteHistoryEntry(false, deleted.id)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
        expect(await service.deleteHistoryEntry(true, deleted.id)).toEqual({ ok: true, value: null });
        const remaining = await service.getHistory();
        if (!remaining.ok) throw new Error('history failed');
        expect(remaining.value).toHaveLength(1);
    });

    it('rolls back a transaction if its change history cannot be saved', async () => {
        await database.db.run('CREATE TRIGGER reject_expense_history BEFORE INSERT ON expense_change BEGIN SELECT RAISE(ABORT, \'history failed\'); END');
        expect(await service.create('c', input)).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } });
        const overview = await service.getOverview();
        if (!overview.ok) throw new Error('overview failed');
        expect(overview.value.transactions).toEqual([]);
        expect(await service.getHistory()).toEqual({ ok: true, value: [] });
    });

    it('reverses income balances and applies settlement transfers', async () => {
        expect((await service.create('c', { ...input, kind: 'INCOME' })).ok).toBe(true);
        expect((await service.create('c', { ...input, kind: 'TRANSFER', amountCents: 300,
            payerUserId: 'a', allocations: [{ userId: 'b', amountCents: 300 }] })).ok).toBe(true);
        const overview = await service.getOverview();
        if (!overview.ok) throw new Error('overview failed');
        expect(overview.value.balances).toEqual([{ userId: 'a', balanceCents: -200 }, { userId: 'b', balanceCents: 200 }]);
    });

    it('rejects a deleted transaction or unknown history entry', async () => {
        expect(await service.remove('b', 'missing', 1)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
        expect(await service.update('b', 'missing', 1, input)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
        expect(await service.deleteHistoryEntry(true, 'missing')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    });

    it('previews weighted splits without saving anything and validates participant identities', async () => {
        const preview = await service.preview({ ...input, allocations: undefined, participants: [
            { userId: 'a', weight: 1 }, { userId: 'b', weight: 2 },
        ] });
        expect(preview).toMatchObject({ ok: true, value: { allocations: [
            { userId: 'a', amountCents: 334 }, { userId: 'b', amountCents: 667 },
        ] } });
        const invalid = await service.preview({ ...input, allocations: undefined, participants: [{ userId: 'missing', weight: 1 }] });
        expect(invalid).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
        expect(await service.getHistory()).toEqual({ ok: true, value: [] });
        const overview = await service.getOverview();
        if (!overview.ok) throw new Error('overview failed');
        expect(overview.value.transactions).toEqual([]);
    });

    it('only includes transactions in a user summary when the user is actually involved', async () => {
        const first = await service.create('c', input);
        const second = await service.create('c', { ...input, kind: 'TRANSFER', payerUserId: 'b',
            amountCents: 200, allocations: [{ userId: 'a', amountCents: 200 }] });
        if (!first.ok || !second.ok) throw new Error('create failed');
        const alice = await service.getUserPage('a');
        expect(alice).toMatchObject({ ok: true, value: { balanceCents: 300 } });
        if (alice.ok) expect(alice.value.transactions).toHaveLength(2);
        const creator = await service.getUserPage('c');
        expect(creator).toMatchObject({ ok: true, value: { transactions: [], balanceCents: 0 } });
        expect(await service.getUserPage('missing')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    });

    it('treats malformed participant objects as bad requests rather than internal failures', async () => {
        const malformed = { ...input, allocations: [null] } as unknown as typeof input;
        expect(await service.create('c', malformed)).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
        const invalidPreview = { ...input, allocations: undefined, participants: [null] } as unknown as Parameters<ExpenseService['preview']>[0];
        expect(await service.preview(invalidPreview)).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    });

    it('attaches at most three caller-owned pending photos and finalizes them for authenticated readers', async () => {
        const calls: unknown[][] = [];
        const files = {
            getOwnedPendingUpload: async (fileId: string, uploaderUserId: string) => uploaderUserId === 'c' && fileId !== 'someone-elses-photo'
                ? { ok: true as const, value: { id: fileId, uploadedByUserId: uploaderUserId, url: `/api/v1/files/${fileId}`, status: 'pending' } as never }
                : { ok: false as const, error: { status: 403 as const, code: 'FORBIDDEN' as const, message: 'Only the uploader can attach this file' } },
            finalizeUpload: async (fileId: string, uploaderUserId: string, isPrivate: boolean) => {
                calls.push(['finalize', fileId, uploaderUserId, isPrivate]);
                return { ok: true as const, value: { id: fileId, url: `/api/v1/files/${fileId}` } as never };
            },
            deleteFile: async (fileId: string) => {
                calls.push(['delete', fileId]);
                return { ok: true as const, value: null };
            },
            getAttachedFile: async (fileId: string) => ({ ok: true as const, value: { id: fileId, url: `/api/v1/files/${fileId}` } as never }),
            discardPendingUpload: async () => ({ ok: true as const, value: null }),
        } satisfies Pick<FilesService, 'getOwnedPendingUpload' | 'getAttachedFile' | 'finalizeUpload' | 'deleteFile' | 'discardPendingUpload'>;
        const withFiles = new ExpenseService(database.db, () => new Date('2026-11-30T13:00:00Z'), undefined, files);
        const create = (attachmentIds: string[]) => withFiles.create('c', { ...input, attachmentIds } as Parameters<ExpenseService['create']>[1]);

        await database.db.insert(storedFile).values(['photo-1', 'photo-2', 'photo-3', 'someone-elses-photo'].map((id) => ({
            id, storageKey: `${id}.png`, uploadedByUserId: id === 'someone-elses-photo' ? 'b' : 'c', mimeType: 'image/png', size: 10,
            status: 'pending' as const, isPrivate: true, expiresAt: new Date(Date.now() + 60_000),
        })));
        const created = await create(['photo-1', 'photo-2', 'photo-3']);
        expect(created).toMatchObject({ ok: true, value: { attachments: [
            { id: 'photo-1', url: '/api/v1/files/photo-1' },
            { id: 'photo-2', url: '/api/v1/files/photo-2' },
            { id: 'photo-3', url: '/api/v1/files/photo-3' },
        ] } });
        expect(calls).toEqual([
            ['finalize', 'photo-1', 'c', false],
            ['finalize', 'photo-2', 'c', false],
            ['finalize', 'photo-3', 'c', false],
        ]);
        expect((await create(['1', '2', '3', '4'])).ok).toBe(false);
        expect((await create(['someone-elses-photo'])).ok).toBe(false);
        const overview = await withFiles.getOverview();
        if (overview.ok) expect(overview.value.transactions).toHaveLength(1);
    });

    it('deletes removed photo files when editing and all attached photos when deleting a transaction', async () => {
        const deleted: string[] = [];
        const files = {
            getOwnedPendingUpload: async (fileId: string, uploaderUserId: string) => ({
                ok: true as const,
                value: { id: fileId, uploadedByUserId: uploaderUserId, url: `/api/v1/files/${fileId}`, status: 'pending' } as never,
            }),
            finalizeUpload: async (fileId: string) => ({ ok: true as const, value: { id: fileId, url: `/api/v1/files/${fileId}` } as never }),
            deleteFile: async (fileId: string) => { deleted.push(fileId); return { ok: true as const, value: null }; },
            getAttachedFile: async (fileId: string) => ({ ok: true as const, value: { id: fileId, url: `/api/v1/files/${fileId}` } as never }),
            discardPendingUpload: async () => ({ ok: true as const, value: null }),
        } satisfies Pick<FilesService, 'getOwnedPendingUpload' | 'getAttachedFile' | 'finalizeUpload' | 'deleteFile' | 'discardPendingUpload'>;
        const withFiles = new ExpenseService(database.db, () => new Date('2026-11-30T13:00:00Z'), undefined, files);
        await database.db.insert(storedFile).values(['keep', 'remove'].map((id) => ({
            id, storageKey: `${id}.png`, uploadedByUserId: 'c', mimeType: 'image/png', size: 10,
            status: 'pending' as const, isPrivate: true, expiresAt: new Date(Date.now() + 60_000),
        })));
        const created = await withFiles.create('c', { ...input, attachmentIds: ['keep', 'remove'] } as Parameters<ExpenseService['create']>[1]);
        if (!created.ok) throw new Error('create failed');

        const updated = await withFiles.update('b', created.value.id, 1, { ...input, title: 'Geändert', attachmentIds: ['keep'] } as Parameters<ExpenseService['update']>[3]);
        expect(updated).toMatchObject({ ok: true, value: { attachments: [{ id: 'keep' }] } });
        expect(deleted).toEqual(['remove']);
        expect(await withFiles.remove('b', created.value.id, 2)).toEqual({ ok: true, value: null });
        expect(deleted).toEqual(['remove', 'keep']);
    });

    it('retries file finalization after a transaction has been saved', async () => {
        let finalized = false;
        let finalizeCalls = 0;
        const files = {
            getOwnedPendingUpload: async (fileId: string, uploaderUserId: string) => ({
                ok: true as const, value: { id: fileId, uploadedByUserId: uploaderUserId, status: 'pending', url: `/api/v1/files/${fileId}` } as never,
            }),
            getAttachedFile: async (fileId: string) => finalized
                ? { ok: true as const, value: { id: fileId, url: `/api/v1/files/${fileId}` } as never }
                : { ok: false as const, error: { status: 404 as const, code: 'NOT_FOUND' as const, message: 'Attached file not found' } },
            finalizeUpload: async (fileId: string) => {
                finalizeCalls++;
                if (finalizeCalls > 1) finalized = true;
                return finalized
                    ? { ok: true as const, value: { id: fileId, url: `/api/v1/files/${fileId}` } as never }
                    : { ok: false as const, error: { status: 500 as const, code: 'INTERNAL_ERROR' as const, message: 'Temporary failure' } };
            },
            deleteFile: async () => ({ ok: true as const, value: null }),
            discardPendingUpload: async () => ({ ok: true as const, value: null }),
        } satisfies Pick<FilesService, 'getOwnedPendingUpload' | 'getAttachedFile' | 'finalizeUpload' | 'deleteFile' | 'discardPendingUpload'>;
        await database.db.insert(storedFile).values({
            id: 'retry-photo', storageKey: 'retry-photo.png', uploadedByUserId: 'c', mimeType: 'image/png', size: 10,
            status: 'pending', isPrivate: true, expiresAt: new Date(Date.now() + 60_000),
        });
        const withFiles = new ExpenseService(database.db, () => new Date('2026-11-30T13:00:00Z'), undefined, files);
        const created = await withFiles.create('c', { ...input, attachmentIds: ['retry-photo'] } as Parameters<ExpenseService['create']>[1]);
        expect(created.ok).toBe(true);
        expect(finalizeCalls).toBe(1);

        const overview = await withFiles.getOverview();
        expect(finalizeCalls).toBe(2);
        expect(overview).toMatchObject({ ok: true, value: { transactions: [{ attachments: [{ id: 'retry-photo' }] }] } });
    });

    it('rolls back an update and deletion when history insertion fails', async () => {
        const created = await service.create('c', input);
        if (!created.ok) throw new Error('create failed');
        await database.db.run('CREATE TRIGGER reject_expense_history BEFORE INSERT ON expense_change BEGIN SELECT RAISE(ABORT, \'history failed\'); END');
        expect(await service.update('a', created.value.id, 1, { ...input, title: 'Changed' })).toMatchObject({ ok: false });
        expect(await service.remove('a', created.value.id, 1)).toMatchObject({ ok: false });
        const overview = await service.getOverview();
        if (!overview.ok) throw new Error('overview failed');
        expect(overview.value.transactions).toMatchObject([{ id: created.value.id, title: 'Abendessen', version: 1, allocations: input.allocations }]);
        const history = await service.getHistory();
        if (!history.ok) throw new Error('history failed');
        expect(history.value).toHaveLength(1);
    });
});