<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import PostImage from '$lib/components/crewnow/PostImage.svelte';
    let { userId: _userId }: { userId: string } = $props();
    type Post = NonNullable<Awaited<ReturnType<typeof api.crewnow.timeline.get>>['data']>['items'][number];
    const gateway = getGatewayManager();
    let post = $state<Post | null>(null);
    let loading = $state(true);
    let error = $state(false);
    let request = 0;
    async function refresh() {
        const current = ++request;
        try {
            const response = await api.crewnow.timeline.get({ query: { limit: 1 } });
            if (response.error || !response.data) throw new Error();
            if (current === request) { post = response.data.items[0] ?? null; error = false; }
        } catch { if (current === request) error = true; }
        finally { if (current === request) loading = false; }
    }
    onMount(() => {
        void refresh();
        const timeline = gateway.onEvent('crewnow.timeline.changed', (event) => { if (event.entityId === 'crewnow-timeline') void refresh(); });
        const changed = gateway.onEvent('crewnow.post.changed', (event) => { if (post?.id === event.entityId) void refresh(); });
        const reaction = gateway.onEvent('reaction.changed', (event) => {
            if (post && event.entityId === `crewnow.post:${encodeURIComponent(post.id)}`) void refresh();
        });
        const connected = gateway.onConnected(() => void refresh());
        return () => { request++; timeline(); changed(); reaction(); connected(); };
    });
</script>
<section class="overflow-hidden rounded-2xl border border-surface-300-700/60 bg-surface-100-900/30" aria-labelledby="dashboard-crewnow">
    <header class="flex items-center justify-between gap-3 p-4"><h2 id="dashboard-crewnow" class="font-semibold">CrewNow</h2><a href="/crewnow" class="text-sm font-semibold text-primary-700-300 hover:underline">Zu CrewNow</a></header>
    {#if loading}<p class="p-4 text-sm text-surface-600-400" role="status">CrewNow wird geladen …</p>
    {:else if error}<p class="p-4 text-sm text-error-700-300" role="alert">CrewNow konnte nicht geladen werden.</p>
    {:else if !post}<p class="p-4 text-sm text-surface-600-400">Noch keine CrewNows.</p>
    {:else}
        <div class="px-4 pb-4">
            {#key post.id}
                <PostImage
                    backImageUrl={post.backImage.url}
                    frontImageUrl={post.frontImage.url}
                    caption={post.caption}
                    postId={post.id}
                    reactionCount={post.reactionCount}
                    reactionEmoji={post.reactionEmoji}
                    onReactionsChange={(count, emoji) => {
                        if (post) post = { ...post, reactionCount: count, reactionEmoji: emoji };
                    }}
                />
            {/key}
            <a href={`/crewnow/posts/${encodeURIComponent(post.id)}`} class="mt-3 block text-sm font-semibold text-primary-700-300 hover:underline">
                {post.author.name} · {new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(post.createdAt))}
            </a>
        </div>
    {/if}
</section>
