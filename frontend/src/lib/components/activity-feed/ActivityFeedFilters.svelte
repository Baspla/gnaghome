<script lang="ts">
    import { onMount } from 'svelte';
    import Camera from '@lucide/svelte/icons/camera';
    import Ellipsis from '@lucide/svelte/icons/ellipsis';
    import TrendingUp from '@lucide/svelte/icons/trending-up';
    import UserRound from '@lucide/svelte/icons/user-round';
    import Wallet from '@lucide/svelte/icons/wallet';
    import BookOpen from '@lucide/svelte/icons/book-open';
    import Button from '$lib/components/Button.svelte';
    import { ACTIVITY_FEED_FILTERS, type ActivityFeedFilterId } from '$lib/activity-feed/filters';
    import { activityFeedFilters } from '$lib/settings/activity-feed-filters.svelte';

    const filterIcons = {
        crewnow: Camera,
        callit: TrendingUp,
        expenses: Wallet,
        anilist: BookOpen,
        other: Ellipsis,
    } satisfies Record<ActivityFeedFilterId, typeof Camera>;

    onMount(() => activityFeedFilters.load());
</script>

<div class="flex shrink-0 items-center gap-2">
    <Button
        type="button"
        aria-label="Eigene Aktivitäten anzeigen"
        aria-pressed={activityFeedFilters.state.showOwnActivities}
        title="Eigene Aktivitäten anzeigen"
        variant="unstyled"
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-surface-300-700/50 px-3 text-sm {activityFeedFilters.state.showOwnActivities
            ? 'bg-primary-500 text-primary-contrast-500 enabled:hover:bg-primary-600-400'
            : 'bg-surface-100-900 text-surface-700-300 enabled:hover:bg-surface-200-800 enabled:hover:text-surface-950-50'}"
        onclick={() => activityFeedFilters.toggleOwnActivities()}
    >
        <UserRound class="h-4 w-4" aria-hidden="true" />
    </Button>

    <div
        class="inline-flex divide-x divide-surface-300-700/50 rounded-xl border border-surface-300-700/50 [&>*:first-child]:rounded-l-xl [&>*:last-child]:rounded-r-xl"
        role="group"
        aria-label="Aktivitäten nach Bereich filtern"
    >
        {#each ACTIVITY_FEED_FILTERS as filter (filter.id)}
            {const enabled = $derived(activityFeedFilters.state[filter.id])}
            {const Icon = $derived(filterIcons[filter.id])}
            <Button
                type="button"
                aria-label={`${filter.label} filtern`}
                aria-pressed={enabled}
                title={filter.label}
                variant="unstyled"
                class="inline-flex h-10 w-10 items-center justify-center rounded-none {enabled
                    ? 'bg-primary-500 text-primary-contrast-500 enabled:hover:bg-primary-600-400'
                    : 'bg-surface-100-900 text-surface-700-300 enabled:hover:bg-surface-200-800 enabled:hover:text-surface-950-50'}"
                onclick={() => activityFeedFilters.toggle(filter.id)}
            >
                <Icon class="h-5 w-5" aria-hidden="true" />
            </Button>
        {/each}
    </div>
</div>
