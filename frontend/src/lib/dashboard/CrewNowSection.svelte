<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import InlineText from '$lib/components/InlineText.svelte';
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
        const connected = gateway.onConnected(() => void refresh());
        return () => { request++; timeline(); changed(); connected(); };
    });
</script>
<section class="overflow-hidden rounded-2xl border border-surface-300-700/60 bg-surface-100-900/30" aria-labelledby="dashboard-crewnow">
    <header class="flex items-center justify-between gap-3 p-4"><h2 id="dashboard-crewnow" class="font-semibold">CrewNow</h2><a href="/crewnow" class="text-sm font-semibold text-primary-700-300 hover:underline">Zu CrewNow</a></header>
    {#if loading}<p class="p-4 text-sm text-surface-600-400" role="status">CrewNow wird geladen …</p>
    {:else if error}<p class="p-4 text-sm text-error-700-300" role="alert">CrewNow konnte nicht geladen werden.</p>
    {:else if !post}<p class="p-4 text-sm text-surface-600-400">Noch keine CrewNows.</p>
    {:else}
        <a href={`/crewnow/posts/${encodeURIComponent(post.id)}`} class="block px-4 pb-4 hover:underline">
            <div class="grid grid-cols-2 gap-2"><img class="aspect-square w-full rounded-xl object-cover" src={post.backImage.url} alt="CrewNow-Foto" /><img class="aspect-square w-full rounded-xl object-cover" src={post.frontImage.url} alt="CrewNow-Frontfoto" /></div>
            <p class="mt-3 text-sm font-semibold">{post.author.name} · {new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(post.createdAt))}</p>
            {#if post.caption}<p class="mt-1 text-sm"><InlineText text={post.caption} /></p>{/if}
        </a>
    {/if}
</section>
