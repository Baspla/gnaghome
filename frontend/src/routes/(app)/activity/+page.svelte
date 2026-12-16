<script lang="ts">
    import { page } from "$app/state";
    import { onMount } from "svelte";
    import { api } from "$lib/api";
    import { getGatewayManager } from "$lib/gateway/gateway-context.svelte";
    import ActivityFeedFilters from "$lib/components/activity-feed/ActivityFeedFilters.svelte";
    import ActivityItem from "$lib/components/activity-feed/ActivityItem.svelte";
    import type { Activity, ActivityCursor } from "$lib/components/activity-feed/types";
    import Button from "$lib/components/Button.svelte";
    import PageHeading from "$lib/components/PageHeading.svelte";
    import { filterActivities } from "$lib/activity-feed/filters";
    import { activityFeedFilters } from "$lib/settings/activity-feed-filters.svelte";
    import { setPageTitle } from "$lib/utils";

    const PAGE_SIZE = 20;
    const gateway = getGatewayManager();
    let activities = $state<Activity[]>([]);
    let nextCursor = $state<ActivityCursor | null>(null);
    let loading = $state(true);
    let loadingMore = $state(false);
    let errorMessage = $state<string | null>(null);
    let hasLoadedOnce = false;
    let currentUserId = $derived(page.data.user?.id ?? null);
    let visibleActivities = $derived(
        filterActivities(activities, activityFeedFilters.state, currentUserId),
    );

    async function loadActivities(append: boolean) {
        if (append) loadingMore = true;
        else loading = true;
        errorMessage = null;

        try {
            const response = await api["activity-feed"].get({
                query: {
                    limit: PAGE_SIZE,
                    ...(append && nextCursor
                        ? {
                              beforeOccurredAt: nextCursor.occurredAt,
                              beforeId: nextCursor.id,
                          }
                        : {}),
                },
            });
            if (response.error || !response.data) {
                throw new Error("feed request failed");
            }
            const result = response.data as {
                items: Activity[];
                nextCursor: ActivityCursor | null;
            };
            activities = append ? [...activities, ...result.items] : result.items;
            nextCursor = result.nextCursor;
        } catch {
            errorMessage = append
                ? "Ältere Aktivitäten konnten nicht geladen werden. Bitte versuche es erneut."
                : "Der Aktivitätsfeed konnte nicht geladen werden. Bitte versuche es erneut.";
        } finally {
            loading = false;
            loadingMore = false;
        }
    }

    onMount(() => {
        setPageTitle("Aktivitäten");
        const unsubscribeEvent = gateway.onEvent("activity-feed.changed", (event) => {
            if (event.entityId === "activity-feed") void loadActivities(false);
        });
        const unsubscribeReaction = gateway.onEvent("reaction.changed", (event) => {
            const separator = event.entityId.indexOf(":");
            if (separator < 0) return;
            const targetType = event.entityId.slice(0, separator);
            if (
                targetType !== "crewnow.post" &&
                targetType !== "callit.prediction" &&
                targetType !== "expenses.transaction"
            ) return;

            let targetId: string;
            try {
                targetId = decodeURIComponent(event.entityId.slice(separator + 1));
            } catch {
                return;
            }
            if (
                visibleActivities.some(
                    (activity) =>
                        activity.target?.type === targetType &&
                        activity.target.id === targetId,
                )
            ) void loadActivities(false);
        });
        const unsubscribeConnected = gateway.onConnected(() => {
            if (hasLoadedOnce) void loadActivities(false);
        });
        void loadActivities(false).finally(() => (hasLoadedOnce = true));

        return () => {
            unsubscribeEvent();
            unsubscribeReaction();
            unsubscribeConnected();
        };
    });
</script>

<main class="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
    <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <PageHeading title="Aktivitäten" />
        <ActivityFeedFilters />
    </header>

    <section
        class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30"
        aria-label="Aktivitätsliste"
    >
        {#if loading}
            <p class="px-6 py-12 text-center text-surface-600-400" role="status">
                Aktivitäten werden geladen …
            </p>
        {:else if visibleActivities.length === 0 && !errorMessage}
            <p class="px-6 py-12 text-center text-surface-600-400">
                {activities.length === 0
                    ? "Noch keine Aktivitäten vorhanden."
                    : "Für die gewählten Filter gibt es keine Aktivitäten."}
            </p>
        {:else}
            <ol class="divide-y divide-surface-300-700/40">
                {#each visibleActivities as activity (activity.id)}
                    <ActivityItem {activity} />
                {/each}
            </ol>
        {/if}

        {#if errorMessage}
            <div class="px-6 py-4" role="alert">
                <p class="text-sm text-error-600-400">{errorMessage}</p>
                {#if activities.length === 0}
                    <Button type="button" onclick={() => void loadActivities(false)} class="mt-3">
                        Erneut versuchen
                    </Button>
                {/if}
            </div>
        {/if}
    </section>

    {#if nextCursor}
        <div class="flex justify-center">
            <Button
                type="button"
                onclick={() => void loadActivities(true)}
                disabled={loadingMore}
            >
                {loadingMore ? "Wird geladen …" : "Ältere Aktivitäten laden"}
            </Button>
        </div>
    {/if}
</main>