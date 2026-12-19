<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import ActivityItem from '$lib/components/activity-feed/ActivityItem.svelte';
    import type { Activity } from '$lib/components/activity-feed/types';
    let { userId: _userId }: { userId: string } = $props();
    const gateway = getGatewayManager();
    let items = $state<Activity[]>([]);
    let loading = $state(true);
    let error = $state(false);
    let request = 0;
    async function refresh() {
        const current = ++request;
        try {
            const response = await api['activity-feed'].get({ query: { limit: 5 } });
            if (response.error || !response.data) throw new Error();
            if (current === request) { items = response.data.items as Activity[]; error = false; }
        } catch { if (current === request) error = true; }
        finally { if (current === request) loading = false; }
    }
    onMount(() => {
        void refresh();
        const off = gateway.onEvent('activity-feed.changed', (event) => { if (event.entityId === 'activity-feed') void refresh(); });
        const reaction = gateway.onEvent('reaction.changed', (event) => {
            if (items.some((item) => item.target && `${item.target.type}:${encodeURIComponent(item.target.id)}` === event.entityId)) void refresh();
        });
        const connected = gateway.onConnected(() => void refresh());
        return () => { request++; off(); reaction(); connected(); };
    });
</script>
<section class="overflow-hidden rounded-2xl border border-surface-300-700/60 bg-surface-100-900/30" aria-labelledby="dashboard-activity">
    <header class="flex items-center justify-between gap-3 p-4"><h2 id="dashboard-activity" class="font-semibold">Aktivitäten</h2><a href="/activity" class="text-sm font-semibold text-primary-700-300 hover:underline">Alle Aktivitäten</a></header>
    {#if loading}<p class="p-4 text-sm text-surface-600-400" role="status">Aktivitäten werden geladen …</p>
    {:else if error}<p class="p-4 text-sm text-error-700-300" role="alert">Aktivitäten konnten nicht geladen werden.</p>
    {:else if items.length === 0}<p class="p-4 text-sm text-surface-600-400">Noch keine Aktivitäten.</p>
    {:else}<ul class="divide-y divide-surface-300-700/40">{#each items as activity (activity.id)}<ActivityItem {activity} />{/each}</ul>{/if}
</section>
