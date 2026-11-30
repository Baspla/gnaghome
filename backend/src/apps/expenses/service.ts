import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../../db/connection';
import { err, ok, type BadRequestError, type ConflictError, type ForbiddenError, type InternalError, type NotFoundError, type Result } from '../../lib/result';
import { user } from '../../platform/users/schema';
import { allocateWeightedShares, calculateTransactionBalances, type Allocation, type TransactionKind, type UserBalance, type WeightedParticipant } from './calculations';
import { suggestSettlements, type SettlementSuggestion } from './settlement';
import { expenseAllocation, expenseAttachment, expenseChange, expenseTransaction } from './schema';
import type { BroadcastPublisher } from '../../platform/realtime/service';
import type { FilesService } from '../../platform/files/service';
import type { ActivityFeedService } from '../../platform/activity-feed/service';
import type { NotificationsService } from '../../platform/notifications/service';
import type { ReactionsService } from '../../platform/reactions/service';
import { createLogger } from '../../lib/logger';

const logger = createLogger('expenses');
export const EXPENSE_REACTION_TARGET = 'expenses.transaction';
export function expenseTransactionExists(db: Pick<AppDatabase, 'select'>, id: string): boolean {
    return !!db.select({ id: expenseTransaction.id }).from(expenseTransaction).where(eq(expenseTransaction.id, id)).get();
}

export type ExpenseInput = {
    kind: TransactionKind;
    title: string;
    note: string | null;
    category: string;
    occurredAt: string;
    payerUserId: string;
    amountCents: number;
    allocations: Allocation[];
    attachmentIds?: string[];
};
type ExpenseRow = typeof expenseTransaction.$inferSelect;
type ExpenseChangeAfter = Expense & { allocationDiffs?: Allocation[] };
export type ExpenseAttachmentSummary = { id: string; url: string };
type Expense = ExpenseRow & { allocations: Allocation[]; attachments: ExpenseAttachmentSummary[] };
type ErrorResult = BadRequestError | ConflictError | ForbiddenError | NotFoundError | InternalError;
const bad = (message: string): BadRequestError => ({ status: 400, code: 'BAD_REQUEST', message });
const notFound = (): NotFoundError => ({ status: 404, code: 'NOT_FOUND', message: 'Eintrag nicht gefunden.' });
const conflict = (): ConflictError => ({ status: 409, code: 'CONFLICT', message: 'Die Transaktion wurde inzwischen geändert.' });

function allocationDiffs(previous: Allocation[], next: Allocation[]): Allocation[] {
    const differences = new Map<string, number>();
    for (const allocation of previous) differences.set(allocation.userId, (differences.get(allocation.userId) ?? 0) - allocation.amountCents);
    for (const allocation of next) differences.set(allocation.userId, (differences.get(allocation.userId) ?? 0) + allocation.amountCents);
    return [...differences]
        .filter(([, amountCents]) => amountCents !== 0)
        .map(([userId, amountCents]) => ({ userId, amountCents }))
        .sort((a, b) => a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
}
const internal = (): InternalError => ({ status: 500, code: 'INTERNAL_ERROR', message: 'Die Daten konnten nicht verarbeitet werden.' });

export class ExpenseService {
    constructor(
        private readonly db: AppDatabase,
        private readonly clock: () => Date = () => new Date(),
        private readonly broadcast: BroadcastPublisher = async () => ok(null),
        private readonly files?: Pick<FilesService, 'getOwnedPendingUpload' | 'getAttachedFile' | 'finalizeUpload' | 'deleteFile' | 'discardPendingUpload'>,
        private readonly social?: {
            activities: Pick<ActivityFeedService, 'recordActivity' | 'invalidateFeed'>;
            notifications: Pick<NotificationsService, 'notifyUsers' | 'notifyAll'>;
            reactions: Pick<ReactionsService, 'deleteTargetReactionsInTransaction'>;
        },
    ) {}

    private async notify(action: 'created' | 'updated' | 'deleted', actorUserId: string, current: Pick<Expense, 'id' | 'title' | 'payerUserId' | 'allocations'>, previous?: Pick<Expense, 'payerUserId' | 'allocations'>) {
        if (!this.social) return;
        const involved = new Set([current.payerUserId, ...current.allocations.map((item) => item.userId),
            ...(previous ? [previous.payerUserId, ...previous.allocations.map((item) => item.userId)] : [])]);
        involved.delete(actorUserId);
        const payload = {
            title: action === 'created' ? 'Neue Transaktion' : action === 'updated' ? 'Transaktion geändert' : 'Transaktion gelöscht',
            body: current.title.slice(0, 240),
            url: action === 'deleted' ? '/expenses/history' : `/expenses/transactions/${encodeURIComponent(current.id)}`,
        };
        try {
            await this.social.notifications.notifyUsers(`expenses.transaction.${action}.with-me`, [...involved], payload);
            await this.social.notifications.notifyAll(`expenses.transaction.${action}.without-me`, [actorUserId, ...involved], payload);
        } catch (error) { logger.warn('expense notification failed', { error: String(error) }); }
    }

    async canViewTransaction(_userId: string, id: string): Promise<boolean> {
        try { return expenseTransactionExists(this.db, id); } catch { return false; }
    }

    async getActivityTarget(id: string): Promise<Result<boolean, InternalError>> {
        try { return ok(expenseTransactionExists(this.db, id)); } catch { return err(internal()); }
    }

    private async publish(action: 'CREATED' | 'UPDATED' | 'DELETED') {
        try {
            await this.broadcast(['public'], { id: crypto.randomUUID(), occurredAt: this.clock().toISOString(), type: 'expenses.changed', action, entityId: 'expenses' });
        } catch { /* Persistent state is authoritative; reconnect refreshes the collection. */ }
    }

    private async invalidateActivityFeed(action: 'CREATED' | 'UPDATED'): Promise<void> {
        try { await this.social?.activities.invalidateFeed(action); }
        catch (error) { logger.warn('expense activity publication failed', { error: String(error) }); }
    }

    private validate(input: ExpenseInput): Result<ExpenseInput, BadRequestError> {
        if (!input || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200
            || (input.note !== null && (typeof input.note !== 'string' || input.note.length > 4000))
            || typeof input.category !== 'string' || !input.category.trim() || input.category.length > 80
            || typeof input.occurredAt !== 'string' || !Number.isFinite(Date.parse(input.occurredAt))
            || !Array.isArray(input.allocations) || input.allocations.length > 100
            || (input.attachmentIds !== undefined && (!Array.isArray(input.attachmentIds) || input.attachmentIds.length > 3
                || input.attachmentIds.some((id) => typeof id !== 'string' || !id.trim() || id.length > 128)
                || new Set(input.attachmentIds).size !== input.attachmentIds.length))
            || !Number.isSafeInteger(input.amountCents) || input.amountCents > 100_000_000) {
            return err(bad('Ungültige Transaktionsdaten.'));
        }
        const calculated = calculateTransactionBalances(input.kind, input.payerUserId, input.amountCents, input.allocations);
        if (!calculated.ok) return calculated;
        const ids = [...new Set([input.payerUserId, ...input.allocations.map((item) => item.userId)])];
        const existing = this.db.select({ id: user.id }).from(user).where(inArray(user.id, ids)).all();
        if (existing.length !== ids.length) return err(bad('Mindestens eine Person wurde nicht gefunden.'));
        return ok({ ...input, title: input.title.trim(), category: input.category.trim(), note: input.note?.trim() || null,
            occurredAt: new Date(input.occurredAt).toISOString(), allocations: [...input.allocations].sort((a, b) => a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0) });
    }

    private attachmentRows(id: string) {
        return this.db.select().from(expenseAttachment).where(eq(expenseAttachment.transactionId, id)).all()
            .sort((a, b) => a.position - b.position || a.fileId.localeCompare(b.fileId));
    }

    private async validateAttachmentIds(ids: string[], uploaderUserId: string, existingIds: string[] = []): Promise<Result<void, ErrorResult>> {
        if (!this.files && ids.some((id) => !existingIds.includes(id))) {
            return err(bad('Fotos können derzeit nicht angehängt werden.'));
        }
        for (const id of ids) {
            if (existingIds.includes(id)) continue;
            const upload = await this.files!.getOwnedPendingUpload(id, uploaderUserId);
            if (!upload.ok) return err(upload.error);
        }
        return ok(undefined);
    }

    private async resolveAttachments(transactionId: string): Promise<ExpenseAttachmentSummary[]> {
        const rows = this.attachmentRows(transactionId);
        const result: ExpenseAttachmentSummary[] = [];
        for (const row of rows) {
            let file = await this.files?.getAttachedFile(row.fileId, row.uploadedByUserId);
            if (!file?.ok) {
                const pending = await this.files?.getOwnedPendingUpload(row.fileId, row.uploadedByUserId);
                if (pending?.ok) {
                    await this.files?.finalizeUpload(row.fileId, row.uploadedByUserId, false);
                    file = await this.files?.getAttachedFile(row.fileId, row.uploadedByUserId);
                }
            }
            if (file?.ok) result.push({ id: row.fileId, url: file.value.url });
        }
        return result;
    }

    async discardPendingUpload(uploaderUserId: string, fileId: string): Promise<Result<null, ErrorResult>> {
        if (!this.files) return err(bad('Der Upload kann derzeit nicht entfernt werden.'));
        try {
            const [referenced] = await this.db.select({ fileId: expenseAttachment.fileId })
                .from(expenseAttachment).where(eq(expenseAttachment.fileId, fileId)).limit(1);
            if (referenced) return err({ status: 409, code: 'CONFLICT', message: 'Das Foto gehört bereits zu einer Transaktion.' });
            const result = await this.files.discardPendingUpload(fileId, uploaderUserId);
            return result.ok ? ok(null) : err(result.error);
        } catch { return err(internal()); }
    }

    private async completeAttachments(ids: string[], uploaderUserId: string): Promise<void> {
        for (const id of ids) await this.files?.finalizeUpload(id, uploaderUserId, false);
    }

    private async removeAttachments(ids: string[]): Promise<void> {
        for (const id of ids) await this.files?.deleteFile(id);
    }

    private find(id: string): Omit<Expense, 'attachments'> | null {
        const row = this.db.select().from(expenseTransaction).where(eq(expenseTransaction.id, id)).get();
        if (!row) return null;
        const allocations = this.db.select({ userId: expenseAllocation.userId, amountCents: expenseAllocation.amountCents })
            .from(expenseAllocation).where(eq(expenseAllocation.transactionId, id)).all()
            .sort((a, b) => a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
        return { ...row, allocations };
    }

    async getTransaction(id: string): Promise<Result<Expense, NotFoundError | InternalError>> {
        try {
            const transaction = this.find(id);
            return transaction ? ok({ ...transaction, attachments: await this.resolveAttachments(id) }) : err(notFound());
        } catch { return err(internal()); }
    }

    async preview(input: Omit<ExpenseInput, 'allocations'> & { allocations?: undefined; participants: WeightedParticipant[] }): Promise<Result<{ transaction: ExpenseInput; allocations: Allocation[]; balances: UserBalance[] }, BadRequestError | InternalError>> {
        try {
            if (!input || !Array.isArray(input.participants) || input.participants.length > 100) return err(bad('Ungültige Aufteilung.'));
            const shares = allocateWeightedShares(input.amountCents, input.participants);
            if (!shares.ok) return shares;
            const { participants: _participants, allocations: _allocations, ...fields } = input;
            const valid = this.validate({ ...fields, allocations: shares.value });
            if (!valid.ok) return valid;
            const balances = calculateTransactionBalances(valid.value.kind, valid.value.payerUserId, valid.value.amountCents, valid.value.allocations);
            if (!balances.ok) return balances;
            return ok({ transaction: valid.value, allocations: valid.value.allocations, balances: balances.value });
        } catch { return err(internal()); }
    }

    async create(actorUserId: string, input: ExpenseInput): Promise<Result<Expense, ErrorResult>> {
        try {
            const valid = this.validate(input);
            if (!valid.ok) return valid;
            const attachmentIds = valid.value.attachmentIds ?? [];
            const validAttachments = await this.validateAttachmentIds(attachmentIds, actorUserId);
            if (!validAttachments.ok) return validAttachments;
            const now = this.clock().toISOString();
            const { allocations, attachmentIds: _attachmentIds, ...fields } = valid.value;
            const row = { ...fields, id: crypto.randomUUID(), createdByUserId: actorUserId, version: 1, createdAt: now, updatedAt: now };
            const attachments = attachmentIds.map((id) => ({ id, url: `/api/v1/files/${id}` }));
            const snapshot = { ...row, allocations, attachments };
            this.db.transaction((tx) => {
                tx.insert(expenseTransaction).values(row).run();
                tx.insert(expenseAllocation).values(allocations.map((allocation) => ({ ...allocation, transactionId: row.id }))).run();
                if (attachmentIds.length) tx.insert(expenseAttachment).values(attachmentIds.map((fileId, position) => ({ transactionId: row.id, fileId, uploadedByUserId: actorUserId, position }))).run();
                tx.insert(expenseChange).values({ id: crypto.randomUUID(), transactionId: row.id, actorUserId, action: 'CREATED', occurredAt: now, after: JSON.stringify(snapshot) }).run();
                if (this.social) {
                    const ids = [...new Set([row.payerUserId, ...allocations.map((item) => item.userId), actorUserId])];
                    const names = new Map(tx.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids)).all().map((person) => [person.id, person.name]));
                    const activity = this.social.activities.recordActivity({
                        type: 'expenses.transaction.created', actorUserId, target: { type: EXPENSE_REACTION_TARGET, id: row.id },
                        data: { kind: row.kind, title: row.title, amountCents: row.amountCents, payerUserId: row.payerUserId, participantUserIds: allocations.map((item) => item.userId),
                            actorName: names.get(actorUserId) ?? '', people: [...new Set([row.payerUserId, ...allocations.map((item) => item.userId)])].map((id) => ({ id, name: names.get(id) ?? '' })) },
                        occurredAt: new Date(now),
                    }, tx);
                    if (!activity.ok) throw new Error('Expense activity could not be saved');
                }
            });
            await this.completeAttachments(attachmentIds, actorUserId);
            await this.publish('CREATED');
            await this.invalidateActivityFeed('CREATED');
            await this.notify('created', actorUserId, snapshot);
            return ok(snapshot);
        } catch { return err(internal()); }
    }

    async update(actorUserId: string, id: string, version: number, input: ExpenseInput): Promise<Result<Expense, ErrorResult>> {
        try {
            const valid = this.validate(input);
            if (!valid.ok) return valid;
            const previousBeforeUpdate = this.find(id);
            if (!previousBeforeUpdate) return err(notFound());
            if (!Number.isSafeInteger(version) || previousBeforeUpdate.version !== version) return err(conflict());
            const oldAttachments = this.attachmentRows(id);
            const oldIds = oldAttachments.map((attachment) => attachment.fileId);
            const attachmentIds = valid.value.attachmentIds ?? oldIds;
            const validAttachments = await this.validateAttachmentIds(attachmentIds, actorUserId, oldIds);
            if (!validAttachments.ok) return validAttachments;
            const addedIds = attachmentIds.filter((fileId) => !oldIds.includes(fileId));
            const removedIds = oldIds.filter((fileId) => !attachmentIds.includes(fileId));
            const now = this.clock().toISOString();
            const result = this.db.transaction((tx) => {
                const previous = this.find(id);
                if (!previous) return err(notFound());
                if (!Number.isSafeInteger(version) || previous.version !== version) return err(conflict());
                const { allocations, attachmentIds: _attachmentIds, ...fields } = valid.value;
                const next = { ...previous, ...fields, allocations, version: previous.version + 1, updatedAt: now };
                const diffs = allocationDiffs(previous.allocations, allocations);
                const before = { ...previous, attachments: oldAttachments.map((file) => ({ id: file.fileId, url: `/api/v1/files/${file.fileId}` })) };
                const after: ExpenseChangeAfter = { ...next, attachments: attachmentIds.map((fileId) => ({ id: fileId, url: `/api/v1/files/${fileId}` })), ...(diffs.length ? { allocationDiffs: diffs } : {}) };
                tx.update(expenseTransaction).set({ ...fields, version: next.version, updatedAt: now }).where(eq(expenseTransaction.id, id)).run();
                tx.delete(expenseAllocation).where(eq(expenseAllocation.transactionId, id)).run();
                tx.insert(expenseAllocation).values(allocations.map((allocation) => ({ ...allocation, transactionId: id }))).run();
                tx.delete(expenseAttachment).where(eq(expenseAttachment.transactionId, id)).run();
                if (attachmentIds.length) tx.insert(expenseAttachment).values(attachmentIds.map((fileId, position) => ({
                    transactionId: id,
                    fileId,
                    uploadedByUserId: oldAttachments.find((old) => old.fileId === fileId)?.uploadedByUserId ?? actorUserId,
                    position,
                }))).run();
                tx.insert(expenseChange).values({ id: crypto.randomUUID(), transactionId: id, actorUserId, action: 'UPDATED', occurredAt: now, before: JSON.stringify(before), after: JSON.stringify(after) }).run();
                return ok({ transaction: { ...next, attachments: after.attachments }, previous });
            });
            if (result.ok) {
                await this.completeAttachments(addedIds, actorUserId);
                await this.removeAttachments(removedIds);
                const validResult = await this.getTransaction(id);
                if (validResult.ok) result.value.transaction.attachments = validResult.value.attachments;
                await this.publish('UPDATED');
                await this.notify('updated', actorUserId, result.value.transaction, result.value.previous);
                return ok(result.value.transaction);
            }
            return result;
        } catch { return err(internal()); }
    }

    async remove(actorUserId: string, id: string, version: number): Promise<Result<null, ErrorResult>> {
        try {
            const result = this.db.transaction((tx) => {
                const previous = this.find(id);
                if (!previous) return err(notFound());
                if (!Number.isSafeInteger(version) || previous.version !== version) return err(conflict());
                const attachments = this.attachmentRows(id).map((file) => ({ id: file.fileId, url: `/api/v1/files/${file.fileId}` }));
                tx.insert(expenseChange).values({ id: crypto.randomUUID(), transactionId: id, actorUserId, action: 'DELETED', occurredAt: this.clock().toISOString(), before: JSON.stringify({ ...previous, attachments }) }).run();
                tx.delete(expenseAttachment).where(eq(expenseAttachment.transactionId, id)).run();
                this.social?.reactions.deleteTargetReactionsInTransaction(EXPENSE_REACTION_TARGET, id, tx);
                tx.delete(expenseTransaction).where(eq(expenseTransaction.id, id)).run();
                return ok({ previous, attachmentIds: attachments.map((attachment) => attachment.id) });
            });
            if (result.ok) {
                await this.removeAttachments(result.value.attachmentIds);
                await this.publish('DELETED');
                await this.invalidateActivityFeed('UPDATED');
                await this.notify('deleted', actorUserId, result.value.previous);
                return ok(null);
            }
            return result;
        } catch { return err(internal()); }
    }

    async getHistory(): Promise<Result<Array<{ id: string; transactionId: string; actorUserId: string | null; action: string; occurredAt: string; before: Expense | null; after: ExpenseChangeAfter | null }>, InternalError>> {
        try {
            const rows = this.db.select().from(expenseChange).orderBy(desc(expenseChange.occurredAt), desc(expenseChange.id)).all();
            return ok(rows.map((row) => ({ ...row, before: row.before ? JSON.parse(row.before) as Expense : null, after: row.after ? JSON.parse(row.after) as ExpenseChangeAfter : null })));
        } catch { return err(internal()); }
    }

    async deleteHistoryEntry(isAdmin: boolean, id: string): Promise<Result<null, ErrorResult>> {
        if (!isAdmin) return err({ status: 403, code: 'FORBIDDEN', message: 'Nur Administratoren dürfen Verlaufseinträge entfernen.' });
        try {
            const deleted = this.db.delete(expenseChange).where(eq(expenseChange.id, id)).returning({ id: expenseChange.id }).all();
            if (!deleted.length) return err(notFound());
            await this.publish('UPDATED');
            return ok(null);
        } catch { return err(internal()); }
    }

    async getUserPage(userId: string): Promise<Result<{ user: { id: string; name: string; image: string | null }; transactions: Expense[]; balanceCents: number }, NotFoundError | InternalError>> {
        try {
            const person = this.db.select({ id: user.id, name: user.name, image: user.image }).from(user).where(eq(user.id, userId)).get();
            if (!person) return err(notFound());
            const overview = await this.getOverview();
            if (!overview.ok) return overview;
            return ok({ user: person, transactions: overview.value.transactions.filter((transaction) =>
                transaction.payerUserId === userId || transaction.allocations.some((allocation) => allocation.userId === userId)),
            balanceCents: overview.value.balances.find((balance) => balance.userId === userId)?.balanceCents ?? 0 });
        } catch { return err(internal()); }
    }

    async getOverview(): Promise<Result<{ users: Array<{ id: string; name: string; image: string | null }>; transactions: Expense[]; balances: UserBalance[]; settlement: SettlementSuggestion | null; settlementError: string | null }, InternalError>> {
        try {
            const rows = this.db.select().from(expenseTransaction).orderBy(desc(expenseTransaction.occurredAt), desc(expenseTransaction.id)).all();
            const transactions = await Promise.all(rows.map(async (row) => ({ ...this.find(row.id)!, attachments: await this.resolveAttachments(row.id) })));
            const totals = new Map<string, bigint>();
            for (const transaction of transactions) {
                const result = calculateTransactionBalances(transaction.kind, transaction.payerUserId, transaction.amountCents, transaction.allocations);
                if (!result.ok) return err(internal());
                for (const balance of result.value) totals.set(balance.userId, (totals.get(balance.userId) ?? 0n) + BigInt(balance.balanceCents));
            }
            const balances: UserBalance[] = [];
            for (const [userId, balance] of totals) {
                if (balance > BigInt(Number.MAX_SAFE_INTEGER) || balance < BigInt(Number.MIN_SAFE_INTEGER)) return err(internal());
                balances.push({ userId, balanceCents: Number(balance) });
            }
            balances.sort((a, b) => a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
            const suggestion = suggestSettlements(balances);
            const users = this.db.select({ id: user.id, name: user.name, image: user.image }).from(user).orderBy(asc(user.name), asc(user.id)).all();
            return ok({ users, transactions, balances, settlement: suggestion.ok ? suggestion.value : null, settlementError: suggestion.ok ? null : suggestion.error.message });
        } catch { return err(internal()); }
    }
}