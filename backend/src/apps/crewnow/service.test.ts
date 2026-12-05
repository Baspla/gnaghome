import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../../db/connection';
import { ok } from '../../lib/result';
import { ActivityFeedService } from '../../platform/activity-feed/service';
import { user } from '../../platform/users/schema';
import { FilesService } from '../../platform/files/service';
import { LocalFileStorage } from '../../platform/files/storage';
import { CrewNowService } from './service';
import { DiscussionsService } from '../../platform/discussions/service';
import { ReactionsService } from '../../platform/reactions/service';

const PNG_BYTES = Uint8Array.from(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pJ8AAAAASUVORK5CYII=',
    'base64',
));

describe('CrewNowService', () => {
    let database: Awaited<ReturnType<typeof createDatabase>>;
    let directory: string;
    let files: FilesService;
    let service: CrewNowService;
    let recordActivity: ReturnType<typeof mock>;
    let invalidateFeed: ReturnType<typeof mock>;
    let notifyAll: ReturnType<typeof mock>;
    let notifyUsers: ReturnType<typeof mock>;
    let discussions: DiscussionsService;
    let reactions: ReactionsService;
    let broadcast: ReturnType<typeof mock>;
    let webhookTrigger: ReturnType<typeof mock>;

    async function uploadImage(userId = 'user-1') {
        const result = await files.uploadFile(userId, PNG_BYTES);
        if (!result.ok) throw new Error(result.error.message);
        return result.value.id;
    }

    beforeEach(async () => {
        database = await createDatabase(':memory:');
        directory = await mkdtemp(join(tmpdir(), 'gnaghome-crewnow-'));
        files = new FilesService(database.db, new LocalFileStorage(directory));
        recordActivity = mock(async () => ok({}));
        invalidateFeed = mock(async () => {});
        const activityFeed = { recordActivity, invalidateFeed } as unknown as ActivityFeedService;
        discussions = new DiscussionsService(database.db, async () => ok(null));
        reactions = new ReactionsService(database.db);
        broadcast = mock(async () => ok(null));
        webhookTrigger = mock(async (_webhookId: string, _payload: { content: string }) => ok({ triggered: false }));
        notifyAll = mock(async () => {});
        notifyUsers = mock(async () => {});
        service = new CrewNowService(database.db, files, activityFeed, discussions, { notifyAll, notifyUsers }, broadcast, reactions);
        await database.db.insert(user).values([
            { id: 'user-1', name: 'Alice', email: 'alice@example.test' },
            { id: 'user-2', name: 'Bob', email: 'bob@example.test' },
            { id: 'user-3', name: 'Cara', email: 'cara@example.test' },
            { id: 'user-4', name: 'Drew', email: 'drew@example.test' },
            { id: 'user-5', name: 'Eli', email: 'eli@example.test' },
        ]);
    });

    afterEach(async () => {
        database.close();
        await rm(directory, { recursive: true, force: true });
    });

    it('lets CrewNow compose and invoke the daily reminder webhook through the shared transport', async () => {
        service = new CrewNowService(
            database.db,
            files,
            { recordActivity, invalidateFeed } as unknown as ActivityFeedService,
            discussions,
            { notifyAll, notifyUsers } as never,
            broadcast as never,
            reactions,
            { trigger: webhookTrigger } as never,
            'https://gnaghome.example.com',
        );

        await service.triggerDailyReminderWebhook();

        expect(webhookTrigger).toHaveBeenCalledWith('crewnow.daily-reminder', {
            content: 'Zeit für einen CrewNow?\nTeile deinen Moment mit der Gruppe.',
            components: [{
                type: 1,
                components: [{
                    type: 2,
                    style: 5,
                    label: 'Zu CrewNow',
                    url: 'https://gnaghome.example.com/crewnow/create',
                }],
            }],
        });
    });

    it('creates a post with two images, optional caption, and validated tagged users', async () => {
        const backImageFileId = await uploadImage();
        const frontImageFileId = await uploadImage();

        const result = await service.createPost('user-1', {
            id: 'post-1',
            backImageFileId,
            frontImageFileId,
            caption: 'An afternoon together',
            taggedUserIds: ['user-2', 'user-3'],
        });

        expect(result).toMatchObject({
            ok: true,
            value: {
                id: 'post-1',
                reactionCount: 0,
                reactionEmoji: null,
                caption: 'An afternoon together',
                author: { id: 'user-1', name: 'Alice' },
                taggedUsers: [{ id: 'user-2', name: 'Bob' }, { id: 'user-3', name: 'Cara' }],
            },
        });
        expect(recordActivity).toHaveBeenCalledTimes(1);
        expect(broadcast).toHaveBeenCalledWith(['public'], expect.objectContaining({
            type: 'crewnow.post.changed',
            occurredAt: expect.any(String),
            action: 'CREATED',
            entityId: 'post-1',
        }));
        expect(recordActivity.mock.calls[0]?.[0]).toMatchObject({
            type: 'crewnow.image_posted',
            actorUserId: 'user-1',
            target: { type: 'crewnow.post', id: 'post-1' },
            data: { imageFileId: backImageFileId },
        });
        const createdPost = result.ok ? result.value : null;
        expect(createdPost?.discussionId).toBeTruthy();
        if (createdPost?.discussionId) {
            expect(typeof createdPost.discussionId).toBe('string');
            expect(await discussions.getDiscussion(createdPost.discussionId)).toMatchObject({ ok: true, value: { targetType: 'crewnow.post', targetId: 'post-1' } });
        }
        expect(invalidateFeed).not.toHaveBeenCalled();
        expect(notifyAll).toHaveBeenCalledWith('crewnow.post.new', ['user-1', 'user-2', 'user-3'], expect.objectContaining({
            url: '/crewnow/posts/post-1',
        }));
        expect(notifyUsers).toHaveBeenCalledWith('crewnow.post.tagged', ['user-2', 'user-3'], expect.objectContaining({
            url: '/crewnow/posts/post-1',
        }));
        expect((await files.getFile(backImageFileId, 'user-2')).ok).toBe(true);
        expect((await files.getFile(frontImageFileId, 'user-2')).ok).toBe(true);
    });

    it('returns the persisted discussion comment count with CrewNow post summaries', async () => {
        const created = await service.createPost('user-1', {
            id: 'post-comment-count',
            backImageFileId: await uploadImage(),
            frontImageFileId: await uploadImage(),
            caption: null,
            taggedUserIds: [],
        });
        expect(created.ok).toBe(true);
        if (!created.ok) return;

        expect(created.value.commentCount).toBe(0);
        expect(await discussions.createMessage(created.value.discussionId!, 'user-2', 'Eins'))
            .toMatchObject({ ok: true });
        expect(await discussions.createMessage(created.value.discussionId!, 'user-3', 'Zwei'))
            .toMatchObject({ ok: true });

        expect(await service.getPost('user-2', 'post-comment-count')).toMatchObject({
            ok: true,
            value: { discussionId: created.value.discussionId, commentCount: 2 },
        });
        expect(await service.getTimeline('user-2')).toMatchObject({
            ok: true,
            value: { items: [{ id: 'post-comment-count', commentCount: 2 }] },
        });
    });

    it('returns a sampled existing reaction with post and timeline summaries', async () => {
        await service.createPost('user-1', {
            id: 'post-viewer-reaction',
            backImageFileId: await uploadImage(),
            frontImageFileId: await uploadImage(),
            caption: null,
            taggedUserIds: [],
        });
        await reactions.toggleReaction('crewnow.post', 'post-viewer-reaction', 'user-2', '❤️');
        await reactions.toggleReaction('crewnow.post', 'post-viewer-reaction', 'user-3', '🔥');

        const post = await service.getPost('user-2', 'post-viewer-reaction');
        expect(post).toMatchObject({
            ok: true,
            value: { reactionCount: 2 },
        });
        if (!post.ok || post.value.reactionEmoji === null) throw new Error('expected a sampled reaction emoji');
        expect(['❤️', '🔥']).toContain(post.value.reactionEmoji);
        const timeline = await service.getTimeline('user-2');
        expect(timeline).toMatchObject({
            ok: true,
            value: { items: [{ id: 'post-viewer-reaction', reactionCount: 2 }] },
        });
        if (!timeline.ok || timeline.value.items[0]?.reactionEmoji == null) throw new Error('expected a sampled timeline reaction emoji');
        expect(['❤️', '🔥']).toContain(timeline.value.items[0].reactionEmoji);
    });

    it('does not duplicate the post or activity when creation is retried with the same ID', async () => {
        const backImageFileId = await uploadImage();
        const frontImageFileId = await uploadImage();
        const input = { id: 'post-retry', backImageFileId, frontImageFileId, caption: null, taggedUserIds: [] };

        const first = await service.createPost('user-1', input);
        const retry = await service.createPost('user-1', input);

        expect(first.ok).toBe(true);
        expect(retry).toMatchObject({ ok: true, value: { id: 'post-retry', created: false } });
        expect(recordActivity).toHaveBeenCalledTimes(2);
        expect(notifyAll).toHaveBeenCalledTimes(1);
        expect(notifyUsers).toHaveBeenCalledTimes(1);
    });

    it('does not let a different post attach images that are already attached to another post', async () => {
        const backImageFileId = await uploadImage();
        const frontImageFileId = await uploadImage();
        const first = await service.createPost('user-1', {
            id: 'post-original', backImageFileId, frontImageFileId, caption: null, taggedUserIds: [],
        });
        expect(first.ok).toBe(true);

        const reused = await service.createPost('user-1', {
            id: 'post-reused', backImageFileId, frontImageFileId, caption: null, taggedUserIds: [],
        });
        expect(reused).toMatchObject({ ok: false, error: { status: 409 } });
        expect(await service.getPost('user-1', 'post-reused')).toMatchObject({ ok: false, error: { status: 404 } });
    });

    it('rejects missing tagged users and does not make their private data observable', async () => {
        const result = await service.createPost('user-1', {
            id: 'bad-tag',
            backImageFileId: await uploadImage(),
            frontImageFileId: await uploadImage(),
            caption: null,
            taggedUserIds: ['does-not-exist'],
        });

        expect(result).toMatchObject({ ok: false, error: { status: 400 } });
        expect(recordActivity).not.toHaveBeenCalled();
    });

    it('allows only the author to edit caption and tags; an edit refreshes feed activity without adding another item', async () => {
        const post = await service.createPost('user-1', {
            id: 'post-edit',
            backImageFileId: await uploadImage(),
            frontImageFileId: await uploadImage(),
            caption: 'Before',
            taggedUserIds: ['user-2'],
        });
        expect(post.ok).toBe(true);

        const denied = await service.updatePost('user-2', 'post-edit', {
            caption: 'Not allowed',
            taggedUserIds: ['user-3'],
        });
        expect(denied).toMatchObject({ ok: false, error: { status: 403 } });

        const edited = await service.updatePost('user-1', 'post-edit', {
            caption: 'After',
            taggedUserIds: ['user-3', 'user-4'],
        });
        expect(edited).toMatchObject({
            ok: true,
            value: { caption: 'After', taggedUsers: [{ id: 'user-3' }, { id: 'user-4' }] },
        });
        expect(recordActivity).toHaveBeenCalledTimes(1);
        expect(invalidateFeed).toHaveBeenCalledTimes(1);
        expect(broadcast).toHaveBeenCalledWith(['public'], expect.objectContaining({
            type: 'crewnow.post.changed',
            action: 'UPDATED',
            entityId: 'post-edit',
        }));
        expect(notifyAll).toHaveBeenCalledTimes(1);
        expect(notifyUsers).toHaveBeenCalledTimes(1);
    });

    it('returns a chronological cursor-paginated timeline and a post by ID to any signed-in viewer', async () => {
        for (const id of ['post-a', 'post-b', 'post-c']) {
            const result = await service.createPost('user-1', {
                id,
                backImageFileId: await uploadImage(),
                frontImageFileId: await uploadImage(),
                caption: null,
                taggedUserIds: [],
            });
            expect(result.ok).toBe(true);
        }

        const firstPage = await service.getTimeline('user-2', { limit: 2 });
        expect(firstPage.ok).toBe(true);
        if (!firstPage.ok) return;
        expect(firstPage.value.items).toHaveLength(2);
        expect(firstPage.value.nextCursor).not.toBeNull();

        const secondPage = await service.getTimeline('user-2', {
            limit: 2,
            before: firstPage.value.nextCursor ?? undefined,
        });
        expect(secondPage).toMatchObject({ ok: true, value: { items: [{ id: 'post-a' }], nextCursor: null } });
        expect(await service.getPost('user-2', 'post-b')).toMatchObject({ ok: true, value: { id: 'post-b' } });
    });

    it('allows only the author to delete a post and removes its image files', async () => {
        const backImageFileId = await uploadImage();
        const frontImageFileId = await uploadImage();
        await service.createPost('user-1', {
            id: 'post-delete', backImageFileId, frontImageFileId, caption: null, taggedUserIds: [],
        });
        const post = await service.getPost('user-1', 'post-delete');
        expect(post.ok).toBe(true);
        const discussionId = post.ok ? post.value.discussionId : null;

        expect(await service.deletePost('user-2', 'post-delete')).toMatchObject({ ok: false, error: { status: 403 } });
        expect(await service.deletePost('user-1', 'post-delete')).toEqual({ ok: true, value: null });
        expect(await service.getPost('user-2', 'post-delete')).toMatchObject({ ok: false, error: { status: 404 } });
        expect(await files.getFile(backImageFileId, 'user-1')).toMatchObject({ ok: false });
        expect(await files.getFile(frontImageFileId, 'user-1')).toMatchObject({ ok: false });
        expect(invalidateFeed).toHaveBeenCalledTimes(1);
        expect(broadcast).toHaveBeenCalledWith(['public'], expect.objectContaining({
            type: 'crewnow.post.changed',
            action: 'DELETED',
            entityId: 'post-delete',
        }));
        if (discussionId) expect(await discussions.getDiscussion(discussionId)).toMatchObject({ ok: false, error: { status: 404 } });
    });

    it('summarizes authored posts, photo tags, reactions, and comments for a profile', async () => {
        const first = await service.createPost('user-1', {
            id: 'post-stats-1',
            backImageFileId: await uploadImage(),
            frontImageFileId: await uploadImage(),
            caption: null,
            taggedUserIds: ['user-2'],
        });
        const second = await service.createPost('user-2', {
            id: 'post-stats-2',
            backImageFileId: await uploadImage('user-2'),
            frontImageFileId: await uploadImage('user-2'),
            caption: null,
            taggedUserIds: ['user-1', 'user-3'],
        });
        expect(first.ok).toBe(true);
        expect(second.ok).toBe(true);
        if (!first.ok) throw new Error('post setup failed');

        await reactions.toggleReaction('crewnow.post', 'post-stats-1', 'user-3', '❤️');
        await reactions.toggleReaction('crewnow.post', 'post-stats-1', 'user-4', '🔥');
        await discussions.createMessage(first.value.discussionId!, 'user-3', 'Schön!');

        expect(await service.getUserStats('user-1')).toEqual({
            ok: true,
            value: { postCount: 1, taggedCount: 1, reactionCount: 2, commentCount: 1 },
        });
        expect(await service.getUserStats('user-3')).toEqual({
            ok: true,
            value: { postCount: 0, taggedCount: 1, reactionCount: 0, commentCount: 0 },
        });
        expect(await service.getUserStats('does-not-exist')).toMatchObject({ ok: false, error: { status: 404 } });
    });

    it('publishes user stats changes for the author and tagged users when a post changes', async () => {
        const statsEntities = () => broadcast.mock.calls
            .map((call) => call[1] as { type: string; entityId: string })
            .filter((event) => event.type === 'crewnow.user-stats.changed')
            .map((event) => event.entityId);

        expect(await service.createPost('user-1', {
            id: 'post-stats-events',
            backImageFileId: await uploadImage(),
            frontImageFileId: await uploadImage(),
            caption: null,
            taggedUserIds: ['user-2'],
        })).toMatchObject({ ok: true });
        expect(statsEntities()).toEqual(expect.arrayContaining(['user-1', 'user-2']));

        broadcast.mockClear();
        expect(await service.updatePost('user-1', 'post-stats-events', {
            caption: 'Neu',
            taggedUserIds: ['user-3'],
        })).toMatchObject({ ok: true });
        expect(statsEntities()).toEqual(expect.arrayContaining(['user-2', 'user-3']));

        broadcast.mockClear();
        expect(await service.deletePost('user-1', 'post-stats-events')).toEqual({ ok: true, value: null });
        expect(statsEntities()).toEqual(expect.arrayContaining(['user-1', 'user-3']));
    });

    it('discards only the authenticated user’s unreferenced pending upload', async () => {
        const pending = await uploadImage();
        const otherUserUpload = await uploadImage('user-2');
        expect(await service.discardPendingUpload('user-1', pending)).toEqual({ ok: true, value: null });
        expect(await files.getFile(pending, 'user-1')).toMatchObject({ ok: false });
        expect(await service.discardPendingUpload('user-1', otherUserUpload)).toMatchObject({ ok: false, error: { status: 403 } });
    });

    it('does not discard a pending image once a post references it', async () => {
        const backImageFileId = await uploadImage();
        const frontImageFileId = await uploadImage();
        await service.createPost('user-1', {
            id: 'post-attached', backImageFileId, frontImageFileId, caption: null, taggedUserIds: [],
        });
        expect(await service.discardPendingUpload('user-1', backImageFileId)).toMatchObject({
            ok: false,
            error: { status: 409 },
        });
        expect((await files.getFile(backImageFileId, 'user-2')).ok).toBe(true);
    });
});