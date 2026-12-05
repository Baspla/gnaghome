<script lang="ts">
    import { trackerSymbolPreview } from "$lib/components/callit/format";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();

    let name = $derived(activity.data.trackerName?.trim() || null);
    let symbol = $derived(activity.data.trackerSymbol?.trim() || null);
    let title = $derived(name && symbol ? `${name} (${symbol})` : name ?? symbol ?? "Tracker");
    let href = $derived(
        activity.data.trackerId && symbol
            ? `/callit/trackers/${encodeURIComponent(activity.data.trackerId)}`
            : null,
    );
</script>

{#if href}
    <a class="font-semibold text-primary-700-300 hover:underline" {href} {title}>
        {#if name}
            <span>{name}</span>{" "}<span class="text-xs text-surface-600-400">({trackerSymbolPreview(symbol!)})</span>
        {:else}
            {trackerSymbolPreview(symbol!)}
        {/if}
    </a>
{:else}
    <span class="font-semibold" {title}>
        {#if name}
            <span>{name}</span>{#if symbol}{" "}<span class="text-xs text-surface-600-400">({trackerSymbolPreview(symbol)})</span>{/if}
        {:else}
            {symbol ?? "einen Tracker"}
        {/if}
    </span>
{/if}