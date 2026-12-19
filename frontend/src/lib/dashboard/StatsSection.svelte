<script lang="ts">
    import { onMount } from 'svelte';
    import { statsApi } from '$lib/api';
    import CurrentGroups from '$lib/components/stats/CurrentGroups.svelte';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';

    let { userId: _userId }: { userId: string } = $props();
    type Current = NonNullable<Awaited<ReturnType<typeof statsApi.dashboard.get>>['data']>['current'];
    const gateway = getGatewayManager();
    let current = $state<Current | null>(null);
    let loading = $state(true);
    let error = $state(false);
    let request = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
        const id = ++request;
        const now = new Date();
        const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        try {
            const response = await statsApi.dashboard.get({ query: { day, week: day, timezone } });
            if (response.error || !response.data) throw new Error();
            if (id === request) { current = response.data.current; error = false; }
        } catch { if (id === request) error = true; }
        finally { if (id === request) loading = false; }
    }

    onMount(() => {
        void refresh();
        const changed = gateway.onEvent('stats.changed', (event) => {
            if (event.entityId !== 'stats') return;
            clearTimeout(timer);
            timer = setTimeout(() => void refresh(), 500);
        });
        const settings = gateway.onEvent('stats.settings.changed', (event) => {
            if (event.entityId === 'stats-settings') void refresh();
        });
        const connected = gateway.onConnected(() => void refresh());
        return () => { request++; clearTimeout(timer); changed(); settings(); connected(); };
    });
</script>

<section class="min-w-0 overflow-hidden rounded-2xl border border-surface-300-700/60 bg-surface-100-900/30" aria-labelledby="dashboard-stats">
    <header class="flex items-center justify-between gap-3 p-4">
        <h2 id="dashboard-stats" class="font-semibold">Statistiken</h2>
        <a href="/stats" class="text-sm font-semibold text-primary-700-300 hover:underline">Zu den Statistiken</a>
    </header>
    {#if loading}
        <p class="p-4 text-sm text-surface-600-400" role="status">Aktivitäten werden geladen …</p>
    {:else if error}
        <p class="p-4 text-sm text-error-700-300" role="alert">Aktuelle Aktivitäten konnten nicht geladen werden.</p>
    {:else if current}
        {#if current.observedAt}
            <p class="px-4 pb-3 text-xs text-surface-600-400">Letzte Erfassung: {new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(current.observedAt))}</p>
        {:else}
            <p class="px-4 pb-3 text-sm text-surface-600-400">Noch keine Aktivitäten erfasst.</p>
        {/if}
        <div class="grid gap-3 px-4 pb-4">
            <CurrentGroups kind="voice" groups={current.chatting} />
            <CurrentGroups kind="game" groups={current.playing} />
        </div>
    {/if}
</section>
