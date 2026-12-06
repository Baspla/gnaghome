import { and, asc, desc, eq, gt, isNotNull, lt, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { AppDatabase } from '../../db/connection';
import { err, ok, type BadRequestError, type ConflictError, type InternalError, type NotFoundError, type Result } from '../../lib/result';
import { createLogger } from '../../lib/logger';
import type { BroadcastPublisher } from '../../platform/realtime/service';
import { RealtimeChannels } from '$shared/constants';
import type { ActivityFeedChangedEvent, AniListSettingsChangedEvent, AniListUserStatsChangedEvent } from '$shared/dto/platform-event';
import { user } from '../../platform/users/schema';
import { AniListClient, type AniListActivity, type AniListStatistic, type AniListUser } from './client';
import { anilistAccount, anilistActivity, anilistUserStatusStatistic, type AniListActivityRecord } from './schema';
import type { WebhooksService, DiscordWebhookPayload } from '../../platform/webhooks/service';

const logger = createLogger('anilist');
export const ANILIST_CACHE_RETENTION_DAYS = 90;
export const ANILIST_CACHE_RETENTION_MS = ANILIST_CACHE_RETENTION_DAYS * 24 * 60 * 60 * 1_000;
const MAX_ACTIVITY_PAGES_PER_ACCOUNT = 100;
const MAX_WEBHOOK_DESCRIPTION_LENGTH = 4_000;
const MAX_WEBHOOK_TITLE_LENGTH = 80;

export type AniListProvider = Pick<AniListClient, 'lookupUser' | 'getUserById' | 'getActivityPage' | 'getStatistics'>;
export type AniListAccountSettings = {
    connected: boolean;
    username: string | null;
    anilistUserId: number | null;
    siteUrl: string | null;
};
export type AniListFeedItem = {
    id: string;
    type: 'anilist.list_activity';
    actor: { id: string; name: string; image: string | null };
    subject: null;
    target: { type: 'anilist.activity'; id: string };
    discussionId: null;
    commentCount: 0;
    reactionCount: 0;
    data: {
        activityId: number;
        activityUrl: string | null;
        mediaUrl: string | null;
        status: string | null;
        progress: string | null;
        mediaId: number | null;
        mediaType: 'ANIME' | 'MANGA' | null;
        titleEnglish: string | null;
        titleRomaji: string | null;
    };
    occurredAt: string;
};
type AniListWebhookActivity = { activity: AniListFeedItem; anilistUsername: string };
export type AniListFeedPage = { items: AniListFeedItem[]; hasMore: boolean };
export type AniListProfileStatistics = {
    connected: boolean;
    username: string | null;
    siteUrl: string | null;
    statistics: Array<{
        mediaType: 'ANIME' | 'MANGA';
        status: string;
        count: number;
        meanScore: number | null;
        minutesWatched: number | null;
        chaptersRead: number | null;
    }>;
};

function ellipsizeMediaTitle(title: string): string {
    const characters = Array.from(title.replace(/[\r\n]/g, ' '));
    if (characters.length <= MAX_WEBHOOK_TITLE_LENGTH) return characters.join('');
    return `${characters.slice(0, MAX_WEBHOOK_TITLE_LENGTH - 1).join('')}…`;
}

export function buildAniListWebhookPayloads(activities: readonly AniListWebhookActivity[]): DiscordWebhookPayload[] {
    if (activities.length === 0) return [];

    const lines = activities.map(({ activity, anilistUsername }) => {
        const title = ellipsizeMediaTitle(activity.data.titleEnglish ?? activity.data.titleRomaji ?? 'Unbekannt');
        const status = activity.data.status ?? '';
        const progress = activity.data.progress ?? '';
        const actor = anilistUsername;
        const mediaText = progress
            ? `${[status, progress].filter(Boolean).join(' ')} of ${title}`
            : [status, title].filter(Boolean).join(' ');
        return `• ${actor.replace(/[\r\n]/g, ' ')} ${mediaText.replace(/[\r\n]/g, ' ')}`;
    });

    const descriptions: string[] = [];
    let current = '';
    for (const line of lines) {
        const next = current ? `${current}\n${line}` : line;
        if (next.length <= MAX_WEBHOOK_DESCRIPTION_LENGTH) {
            current = next;
            continue;
        }
        if (current) {
            descriptions.push(current);
            current = '';
        }

        if (line.length <= MAX_WEBHOOK_DESCRIPTION_LENGTH) {
            current = line;
            continue;
        }

        let remaining = line;
        while (remaining.length > MAX_WEBHOOK_DESCRIPTION_LENGTH) {
            let splitAt = remaining.lastIndexOf(' ', MAX_WEBHOOK_DESCRIPTION_LENGTH);
            if (splitAt <= 0) splitAt = MAX_WEBHOOK_DESCRIPTION_LENGTH;
            descriptions.push(remaining.slice(0, splitAt));
            remaining = remaining.slice(splitAt).trimStart();
        }
        current = remaining;
    }
    if (current) descriptions.push(current);

    return descriptions.map((description) => ({
        embeds: [{
            title: `Neue AniList-Aktivitäten`,
            description,
            color: 0x560691,
        }],
        allowed_mentions: { parse: [] },
    }));
}

function validUsername(username: unknown): username is string {
    return typeof username === 'string' && username.trim().length > 0 && username.trim().length <= 64;
}

function validAniListUrl(value: string | null): string | null {
    if (!value) return null;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && (url.hostname === 'anilist.co' || url.hostname === 'www.anilist.co')
            ? url.toString()
            : null;
    } catch {
        return null;
    }
}

function activityRow(userId: string, providerUserId: number, activity: AniListActivity, now: Date) {
    return {
        id: `anilist:${encodeURIComponent(userId)}:${String(activity.id).padStart(16, '0')}`,
        userId,
        anilistUserId: providerUserId,
        anilistActivityId: activity.id,
        activityType: 'ListActivity' as const,
        occurredAt: new Date(activity.createdAt * 1_000),
        siteUrl: validAniListUrl(activity.siteUrl),
        mediaId: activity.media?.id ?? null,
        mediaSiteUrl: validAniListUrl(activity.media?.siteUrl ?? null),
        mediaType: activity.media?.type ?? null,
        mediaTitleEnglish: activity.media?.title.english ?? null,
        mediaTitleRomaji: activity.media?.title.romaji ?? null,
        status: activity.status,
        progress: activity.progress,
        createdAt: now,
    };
}

function settingsFromRow(row: typeof anilistAccount.$inferSelect | undefined): AniListAccountSettings {
    const connected = row?.anilistUserId !== null && row?.anilistUserId !== undefined
        && typeof row.username === 'string' && row.username.trim().length > 0;
    return {
        connected,
        username: connected ? row!.username : null,
        anilistUserId: connected ? row!.anilistUserId : null,
        siteUrl: connected ? validAniListUrl(row!.siteUrl) : null,
    };
}

export class AniListService {
    constructor(
        private readonly db: AppDatabase,
        private readonly provider: AniListProvider = new AniListClient(),
        private readonly broadcast: BroadcastPublisher = async () => ok(null),
        private readonly clock: () => Date = () => new Date(),
        private readonly webhooks?: Pick<WebhooksService, 'trigger'>,
    ) {}

    async getAccountSettings(userId: string): Promise<Result<AniListAccountSettings, InternalError>> {
        try {
            const [row] = await this.db.select().from(anilistAccount).where(eq(anilistAccount.userId, userId)).limit(1);
            return ok(settingsFromRow(row));
        } catch (error) {
            logger.error('failed to read AniList account settings', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'AniList-Einstellungen konnten nicht geladen werden.' });
        }
    }

    async linkAccount(
        userId: string,
        username: string,
        confirmSwitch = false,
    ): Promise<Result<AniListAccountSettings, BadRequestError | NotFoundError | ConflictError | InternalError>> {
        if (!validUsername(username)) {
            return err({ status: 400, code: 'BAD_REQUEST', message: 'Bitte gib einen gültigen AniList-Benutzernamen ein.' });
        }
        let account: AniListUser | null;
        try {
            account = await this.provider.lookupUser(username.trim());
        } catch (error) {
            logger.warn('AniList account lookup failed', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: error instanceof Error ? error.message : 'AniList ist derzeit nicht erreichbar.' });
        }
        if (!account) return err({ status: 404, code: 'NOT_FOUND', message: 'Dieser AniList-Benutzername wurde nicht gefunden.' });
        const normalizedAccount: AniListUser = { ...account, siteUrl: validAniListUrl(account.siteUrl) };

        try {
            const [existing] = await this.db.select().from(anilistAccount)
                .where(eq(anilistAccount.userId, userId)).limit(1);
            if (existing?.anilistUserId !== null && existing?.anilistUserId !== undefined
                && existing.anilistUserId !== account.id && !confirmSwitch) {
                return err({ status: 409, code: 'CONFLICT', message: 'Ein anderes AniList-Konto ist verknüpft. Bitte bestätige den Kontowechsel.' });
            }
            const now = this.clock();
            const sameAccount = existing?.anilistUserId === account.id;
            if (!sameAccount) {
                const [claimed] = await this.db.select({ userId: anilistAccount.userId }).from(anilistAccount)
                    .where(and(eq(anilistAccount.anilistUserId, account.id), sql`${anilistAccount.userId} <> ${userId}`)).limit(1);
                if (claimed) return err({ status: 409, code: 'CONFLICT', message: 'Dieses AniList-Konto ist bereits mit einem anderen Gnaghome-Konto verknüpft.' });
            }
            const startAt = sameAccount
                ? existing.activityStartAt ?? now
                : now;
            const initialWatermark = sameAccount
                ? existing.activityWatermarkAt
                : Math.floor(now.getTime() / 1_000);
            await this.db.insert(anilistAccount).values({
                userId,
                anilistUserId: account.id,
                username: normalizedAccount.name,
                siteUrl: normalizedAccount.siteUrl,
                activityStartAt: startAt,
                activityWatermarkAt: initialWatermark,
                lastActivitySyncAt: sameAccount ? existing.lastActivitySyncAt : null,
                lastStatsSyncAt: sameAccount ? existing.lastStatsSyncAt : null,
                createdAt: existing?.createdAt ?? now,
                updatedAt: now,
            }).onConflictDoUpdate({
                target: anilistAccount.userId,
                set: {
                    anilistUserId: account.id,
                    username: normalizedAccount.name,
                    siteUrl: normalizedAccount.siteUrl,
                    activityStartAt: startAt,
                    activityWatermarkAt: initialWatermark,
                    lastActivitySyncAt: sameAccount ? existing.lastActivitySyncAt : null,
                    lastStatsSyncAt: sameAccount ? existing.lastStatsSyncAt : null,
                    updatedAt: now,
                },
            });
            await Promise.all([
                this.publishSettingsChanged(userId),
                this.publishStatsChanged(userId),
                this.publishFeedChanged(),
            ]);
            return ok({ connected: true, username: normalizedAccount.name, anilistUserId: account.id, siteUrl: normalizedAccount.siteUrl });
        } catch (error) {
            logger.error('failed to link AniList account', { userId, error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Das AniList-Konto konnte nicht verknüpft werden.' });
        }
    }

    async unlinkAccount(userId: string): Promise<Result<null, InternalError>> {
        try {
            const now = this.clock();
            await this.db.insert(anilistAccount).values({
                userId,
                anilistUserId: null,
                username: null,
                siteUrl: null,
                activityStartAt: null,
                activityWatermarkAt: null,
                lastActivitySyncAt: null,
                lastStatsSyncAt: null,
                createdAt: now,
                updatedAt: now,
            }).onConflictDoUpdate({
                target: anilistAccount.userId,
                set: {
                    anilistUserId: null,
                    username: null,
                    siteUrl: null,
                    activityStartAt: null,
                    activityWatermarkAt: null,
                    lastActivitySyncAt: null,
                    lastStatsSyncAt: null,
                    updatedAt: now,
                },
            });
            await Promise.all([
                this.publishSettingsChanged(userId),
                this.publishStatsChanged(userId),
                this.publishFeedChanged(),
            ]);
            return ok(null);
        } catch (error) {
            logger.error('failed to unlink AniList account', { userId, error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Die AniList-Verknüpfung konnte nicht aufgehoben werden.' });
        }
    }

    async getProfileStatistics(userId: string): Promise<Result<AniListProfileStatistics, InternalError>> {
        try {
            const [account] = await this.db.select().from(anilistAccount)
                .where(and(eq(anilistAccount.userId, userId), isNotNull(anilistAccount.anilistUserId))).limit(1);
            if (!account || account.anilistUserId === null) {
                return ok({ connected: false, username: null, siteUrl: null, statistics: [] });
            }
            const statistics = await this.db.select({
                mediaType: anilistUserStatusStatistic.mediaType,
                status: anilistUserStatusStatistic.status,
                count: anilistUserStatusStatistic.count,
                meanScore: anilistUserStatusStatistic.meanScore,
                minutesWatched: anilistUserStatusStatistic.minutesWatched,
                chaptersRead: anilistUserStatusStatistic.chaptersRead,
            }).from(anilistUserStatusStatistic).where(and(
                eq(anilistUserStatusStatistic.userId, userId),
                eq(anilistUserStatusStatistic.anilistUserId, account.anilistUserId),
                gt(anilistUserStatusStatistic.fetchedAt, new Date(this.clock().getTime() - ANILIST_CACHE_RETENTION_MS)),
            )).orderBy(asc(anilistUserStatusStatistic.mediaType), asc(anilistUserStatusStatistic.status));
            return ok({
                connected: true,
                username: account.username,
                siteUrl: validAniListUrl(account.siteUrl),
                statistics: statistics as AniListProfileStatistics['statistics'],
            });
        } catch (error) {
            logger.error('failed to load AniList profile statistics', { userId, error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'AniList-Statistiken konnten nicht geladen werden.' });
        }
    }

    async listFeedActivities(options: {
        limit: number;
        before?: { occurredAt: Date; id: string };
    }): Promise<Result<AniListFeedPage, BadRequestError | InternalError>> {
        if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 100
            || (options.before && (!Number.isFinite(options.before.occurredAt.getTime())
                || typeof options.before.id !== 'string' || !options.before.id.trim()))) {
            return err({ status: 400, code: 'BAD_REQUEST', message: 'Ungültige AniList-Feed-Paginierung.' });
        }
        try {
            const now = this.clock();
            const lowerBound = new Date(now.getTime() - ANILIST_CACHE_RETENTION_MS);
            const cursorCondition = options.before ? or(
                lt(anilistActivity.occurredAt, options.before.occurredAt),
                and(eq(anilistActivity.occurredAt, options.before.occurredAt), lt(anilistActivity.id, options.before.id)),
            ) : undefined;
            const rows = await this.db.select({
                activity: anilistActivity,
                account: { userId: user.id, name: user.name, image: user.image },
            }).from(anilistActivity)
                .innerJoin(anilistAccount, and(
                    eq(anilistAccount.userId, anilistActivity.userId),
                    eq(anilistAccount.anilistUserId, anilistActivity.anilistUserId),
                    isNotNull(anilistAccount.anilistUserId),
                    isNotNull(anilistAccount.activityStartAt),
                ))
                .innerJoin(user, eq(user.id, anilistAccount.userId))
                .where(and(
                    gt(anilistActivity.occurredAt, lowerBound),
                    sql`${anilistActivity.occurredAt} >= ${anilistAccount.activityStartAt}`,
                    cursorCondition,
                ))
                .orderBy(desc(anilistActivity.occurredAt), desc(anilistActivity.id))
                .limit(options.limit + 1);
            const hasMore = rows.length > options.limit;
            const items = rows.slice(0, options.limit).map(({ activity, account }) => this.toFeedItem(activity, account));
            return ok({ items, hasMore });
        } catch (error) {
            logger.error('failed to read cached AniList feed entries', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'AniList-Aktivitäten konnten nicht geladen werden.' });
        }
    }

    async syncLinkedAccounts(): Promise<Result<{ accountsSynced: number; activitiesAdded: number }, InternalError>> {
        let accountsSynced = 0;
        let activitiesAdded = 0;
        let failedAccounts = 0;
        const addedActivities: AniListWebhookActivity[] = [];
        try {
            const cleanup = await this.cleanupExpiredCache(this.clock());
            if (!cleanup.ok) return err(cleanup.error);
            const accounts = await this.db.select().from(anilistAccount)
                .where(isNotNull(anilistAccount.anilistUserId))
                .orderBy(asc(anilistAccount.userId));
            for (const account of accounts) {
                if (account.anilistUserId === null || !account.username || !account.activityStartAt) continue;
                try {
                    const result = await this.syncAccount(
                        account.userId,
                        account.anilistUserId,
                        account.activityStartAt,
                        account.activityWatermarkAt,
                        (activities) => addedActivities.push(...activities),
                    );
                    accountsSynced++;
                    activitiesAdded += result.activitiesAdded;
                } catch (error) {
                    failedAccounts++;
                    logger.warn('AniList account sync failed; continuing with other accounts', {
                        userId: account.userId,
                        anilistUserId: account.anilistUserId,
                        error: String(error),
                    });
                }
            }
            if (failedAccounts > 0) {
                await this.sendActivityWebhook(addedActivities);
                return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Mindestens ein AniList-Konto konnte nicht synchronisiert werden.' });
            }
            await this.sendActivityWebhook(addedActivities);
            return ok({ accountsSynced, activitiesAdded });
        } catch (error) {
            logger.error('AniList sync failed', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'AniList-Synchronisierung ist fehlgeschlagen.' });
        }
    }

    async cleanupExpiredCache(now = this.clock()): Promise<Result<{ activities: number; statistics: number }, InternalError>> {
        if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
            logger.warn('ignoring invalid AniList retention cleanup time');
            now = this.clock();
        }
        const cutoff = new Date(now.getTime() - ANILIST_CACHE_RETENTION_MS);
        try {
            const [activities, statistics] = await Promise.all([
                this.db.delete(anilistActivity).where(lt(anilistActivity.occurredAt, cutoff)).returning({ id: anilistActivity.id }),
                this.db.delete(anilistUserStatusStatistic).where(lt(anilistUserStatusStatistic.fetchedAt, cutoff))
                    .returning({ anilistUserId: anilistUserStatusStatistic.anilistUserId }),
            ]);
            return ok({ activities: activities.length, statistics: statistics.length });
        } catch (error) {
            logger.error('AniList cache retention cleanup failed', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'AniList-Cache konnte nicht bereinigt werden.' });
        }
    }

    private async syncAccount(
        userId: string,
        anilistUserId: number,
        activityStartAt: Date,
        watermark: number | null,
        onActivitiesInserted: (activities: AniListWebhookActivity[]) => void,
    ): Promise<{ activitiesAdded: number }> {
        const now = this.clock();
        const currentUser = await this.provider.getUserById(anilistUserId);
        if (!currentUser) throw new Error('AniList account is no longer available');
        if (currentUser.id !== anilistUserId) throw new Error('AniList username no longer resolves to the linked account');
        try {
            await this.db.update(anilistAccount).set({
                username: currentUser.name,
                siteUrl: validAniListUrl(currentUser.siteUrl),
                updatedAt: now,
            }).where(and(eq(anilistAccount.userId, userId), eq(anilistAccount.anilistUserId, anilistUserId)));
        } catch (error) {
            throw new AniListPersistenceError('Failed to refresh AniList account metadata', { cause: error });
        }

        const lowerBound = Math.max(
            Math.floor(activityStartAt.getTime() / 1_000) - 1,
            (watermark ?? Math.floor(activityStartAt.getTime() / 1_000)) - 1,
        );
        const collected: AniListActivity[] = [];
        let nextWatermark = watermark ?? Math.floor(activityStartAt.getTime() / 1_000);
        let pageNumber = 1;
        let hasNextPage = true;
        while (hasNextPage) {
            if (pageNumber > MAX_ACTIVITY_PAGES_PER_ACCOUNT) throw new Error('AniList activity catch-up exceeded the per-run page limit');
            const page = await this.provider.getActivityPage(anilistUserId, lowerBound, pageNumber);
            collected.push(...page.activities.filter((activity) => activity.createdAt * 1_000 >= activityStartAt.getTime()));
            if (page.activities.length > 0) {
                nextWatermark = Math.max(nextWatermark, ...page.activities.map((activity) => activity.createdAt));
            }
            hasNextPage = page.hasNextPage;
            pageNumber++;
        }
        const oldestFirst = [...new Map(collected.map((activity) => [activity.id, activity])).values()]
            .sort((left, right) => left.createdAt - right.createdAt || left.id - right.id);
        const rows = oldestFirst.map((activity) => activityRow(userId, anilistUserId, activity, now));
        let newActivityIds: string[] = [];
        try {
            await this.db.transaction(async (tx) => {
                const inserted = rows.length > 0
                    ? await tx.insert(anilistActivity).values(rows)
                        .onConflictDoNothing({ target: [anilistActivity.userId, anilistActivity.anilistUserId, anilistActivity.anilistActivityId] })
                        .returning({ id: anilistActivity.id })
                    : [];
                newActivityIds = inserted.map((row) => row.id);
                await tx.update(anilistAccount).set({
                    activityWatermarkAt: nextWatermark,
                    lastActivitySyncAt: now,
                    updatedAt: now,
                }).where(and(eq(anilistAccount.userId, userId), eq(anilistAccount.anilistUserId, anilistUserId)));
            });
        } catch (error) {
            logger.warn('AniList activity persistence failed for linked account', { userId, anilistUserId, error: String(error) });
            throw new AniListPersistenceError('Failed to persist AniList activities', { cause: error });
        }

        const insertedIds = new Set(newActivityIds);
        const activityById = new Map(rows.filter((row) => insertedIds.has(row.id)).map((row) => [row.id, row]));
        const [owner] = await this.db.select({ userId: user.id, name: user.name, image: user.image })
            .from(user).where(eq(user.id, userId)).limit(1);
        if (owner && newActivityIds.length > 0) {
            const newActivities = newActivityIds.flatMap((id) => {
                const row = activityById.get(id);
                return row ? [{
                    activity: this.toFeedItem(row as AniListActivityRecord, owner),
                    anilistUsername: currentUser.name,
                }] : [];
            });
            onActivitiesInserted(newActivities);
            await this.publishFeedChanged();
        }

        let statsChanged = false;
        try {
            const statistics = await this.provider.getStatistics(anilistUserId);
            await this.replaceStatistics(userId, anilistUserId, statistics, now);
            statsChanged = true;
        } catch (error) {
            logger.warn('AniList statistics refresh failed; previous cache retained', { userId, anilistUserId, error: String(error) });
            if (error instanceof AniListPersistenceError) throw error;
        }

        if (statsChanged) await this.publishStatsChanged(userId);
        return { activitiesAdded: newActivityIds.length };
    }

    private async sendActivityWebhook(activities: AniListWebhookActivity[]): Promise<void> {
        if (!this.webhooks || activities.length === 0) return;
        for (const payload of buildAniListWebhookPayloads(activities)) {
            const result = await this.webhooks.trigger('anilist.activity-update', payload);
            if (!result.ok) logger.warn('AniList activity webhook failed', { error: result.error.message });
        }
    }

    private async replaceStatistics(userId: string, anilistUserId: number, statistics: AniListStatistic[], fetchedAt: Date): Promise<void> {
        const rows = statistics.map((statistic) => ({
            userId,
            anilistUserId,
            mediaType: statistic.mediaType,
            status: statistic.status,
            count: statistic.count,
            meanScore: statistic.meanScore,
            minutesWatched: statistic.minutesWatched,
            chaptersRead: statistic.chaptersRead,
            fetchedAt,
        }));
        try {
            await this.db.transaction(async (tx) => {
                await tx.delete(anilistUserStatusStatistic).where(and(
                    eq(anilistUserStatusStatistic.userId, userId),
                    eq(anilistUserStatusStatistic.anilistUserId, anilistUserId),
                ));
                if (rows.length > 0) await tx.insert(anilistUserStatusStatistic).values(rows);
                await tx.update(anilistAccount).set({ lastStatsSyncAt: fetchedAt, updatedAt: fetchedAt })
                    .where(and(eq(anilistAccount.userId, userId), eq(anilistAccount.anilistUserId, anilistUserId)));
            });
        } catch (error) {
            throw new AniListPersistenceError('Failed to persist AniList statistics', { cause: error });
        }
    }

    private toFeedItem(activity: AniListActivityRecord, owner: { userId: string; name: string; image: string | null }): AniListFeedItem {
        return {
            id: activity.id,
            type: 'anilist.list_activity',
            actor: { id: owner.userId, name: owner.name, image: owner.image },
            subject: null,
            target: { type: 'anilist.activity', id: String(activity.anilistActivityId) },
            discussionId: null,
            commentCount: 0,
            reactionCount: 0,
            data: {
                activityId: activity.anilistActivityId,
                activityUrl: validAniListUrl(activity.siteUrl),
                mediaUrl: validAniListUrl(activity.mediaSiteUrl),
                status: activity.status,
                progress: activity.progress,
                mediaId: activity.mediaId,
                mediaType: activity.mediaType,
                titleEnglish: activity.mediaTitleEnglish,
                titleRomaji: activity.mediaTitleRomaji,
            },
            occurredAt: activity.occurredAt.toISOString(),
        };
    }

    private async publishFeedChanged(): Promise<void> {
        const event: ActivityFeedChangedEvent = {
            id: randomUUID(), occurredAt: this.clock().toISOString(), type: 'activity-feed.changed',
            action: 'UPDATED', entityId: 'activity-feed',
        };
        await this.publish([RealtimeChannels.PUBLIC], event);
    }

    private async publishStatsChanged(userId: string): Promise<void> {
        const event: AniListUserStatsChangedEvent = {
            id: randomUUID(), occurredAt: this.clock().toISOString(), type: 'anilist.user-stats.changed',
            action: 'UPDATED', entityId: userId,
        };
        await this.publish([RealtimeChannels.PUBLIC], event);
    }

    private async publishSettingsChanged(userId: string): Promise<void> {
        const event: AniListSettingsChangedEvent = {
            id: randomUUID(), occurredAt: this.clock().toISOString(), type: 'anilist.settings.changed',
            action: 'UPDATED', entityId: 'anilist-settings',
        };
        await this.publish([`user:${userId}`], event);
    }

    private async publish(channels: Parameters<BroadcastPublisher>[0], event: Parameters<BroadcastPublisher>[1]): Promise<void> {
        try {
            const result = await this.broadcast(channels, event);
            if (!result.ok) logger.warn('AniList realtime invalidation failed; clients will recover by refetching', { error: result.error.message });
        } catch (error) {
            logger.warn('AniList realtime invalidation failed; clients will recover by refetching', { error: String(error) });
        }
    }
}

class AniListPersistenceError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'AniListPersistenceError';
    }
}