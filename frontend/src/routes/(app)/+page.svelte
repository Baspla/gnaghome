<script lang="ts">
    import { page } from "$app/state";
    import { onDestroy, onMount } from "svelte";
    import { api } from "$lib/api";
    import { getGatewayManager } from "$lib/gateway/gateway-context.svelte";
    import ActivityFeedFilters from "$lib/components/activity-feed/ActivityFeedFilters.svelte";
    import Button from "$lib/components/Button.svelte";
    import PageHeading from "$lib/components/PageHeading.svelte";
    import ProfilePicture from "$lib/components/ProfilePicture.svelte";
    import Username from "$lib/components/Username.svelte";
    import InlineText from "$lib/components/InlineText.svelte";
    import { formatEuro } from "$lib/components/expenses/money";
    import {
        directionAdjective,
        trackerSymbolPreview,
    } from "$lib/components/callit/format";
    import { filterActivities } from "$lib/activity-feed/filters";
    import { activityFeedFilters } from "$lib/settings/activity-feed-filters.svelte";
    import { ChevronRight, ExternalLink, Heart, MessageCircle } from "@lucide/svelte";
    import { setPageTitle } from "$lib/utils";

    type Activity = {
        id: string;
        type:
            | "crewnow.image_posted"
            | "profile.updated"
            | "profile.birthday"
            | "callit.prediction.created"
            | "callit.prediction.completed"
            | "expenses.transaction.created"
            | "anilist.list_activity";
        actor: { id: string; name: string; image: string | null } | null;
        subject: { id: string; name: string; image: string | null } | null;
        target: { type: string; id: string } | null;
        discussionId: string | null;
        commentCount: number;
        reactionCount: number;
        targetDeleted?: boolean;
        data: {
            changedFields?: Array<"name" | "image">;
            imageFileId?: string;
            taggedUsers?: Array<{
                id: string;
                name: string;
                image: string | null;
            }>;
            trackerId?: string;
            trackerSymbol?: string;
            trackerName?: string;
            direction?: "UP" | "DOWN";
            successful?: boolean;
            kind?: "EXPENSE" | "INCOME" | "TRANSFER";
            title?: string;
            amountCents?: number;
            payerUserId?: string;
            participantUserIds?: string[];
            actorName?: string;
            people?: Array<{
                id: string;
                name: string;
                image: string | null;
                deleted: boolean;
            }>;
            activityId?: number;
            activityUrl?: string | null;
            mediaUrl?: string | null;
            status?: string | null;
            progress?: string | null;
            mediaId?: number | null;
            mediaType?: "ANIME" | "MANGA" | null;
            titleEnglish?: string | null;
            titleRomaji?: string | null;
        };
        occurredAt: string;
    };

    type Cursor = { occurredAt: string; id: string };

    const PAGE_SIZE = 20;
    const gateway = getGatewayManager();
    let activities = $state<Activity[]>([]);
    let nextCursor = $state<Cursor | null>(null);
    let loading = $state(true);
    let loadingMore = $state(false);
    let errorMessage = $state<string | null>(null);
    let hasLoadedOnce = false;
    let currentUserId = $derived(page.data.user?.id ?? null);
    let visibleActivities = $derived(
        filterActivities(activities, activityFeedFilters.state, currentUserId),
    );

    const dateFormatter = new Intl.DateTimeFormat("de-DE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Europe/Berlin",
    });

    function activityDescription(activity: Activity): string {
        if (activity.type === "profile.birthday")
            return "hat heute Geburtstag.";
        if (activity.type === "crewnow.image_posted")
            return "hat ein CrewNow gepostet.";
        if (activity.actor?.id === activity.subject?.id)
            return "hat das eigene Profil aktualisiert.";
        return "hat das Profil aktualisiert.";
    }

    function activityHref(activity: Activity): string | null {
        if (
            activity.type === "anilist.list_activity" &&
            activity.data.activityUrl?.startsWith("https://anilist.co/")
        ) {
            return activity.data.activityUrl;
        }
        if (
            activity.type === "expenses.transaction.created" &&
            activity.target?.type === "expenses.transaction" &&
            !activity.targetDeleted
        ) {
            return `/expenses/transactions/${encodeURIComponent(activity.target.id)}`;
        }
        if (
            activity.type === "crewnow.image_posted" &&
            activity.target?.type === "crewnow.post"
        ) {
            return `/crewnow/posts/${encodeURIComponent(activity.target.id)}`;
        }
        if (
            (activity.type === "callit.prediction.created" ||
                activity.type === "callit.prediction.completed") &&
            activity.data.trackerId
        ) {
            return `/callit/trackers/${encodeURIComponent(activity.data.trackerId)}`;
        }
        return null;
    }

    function activityLinkLabel(activity: Activity): string {
        if (activity.type === "anilist.list_activity")
            return "AniList-Aktivität öffnen";
        if (activity.discussionId) {
            return `${activity.commentCount} ${activity.commentCount === 1 ? "Kommentar" : "Kommentare"} öffnen`;
        }
        if (activity.target?.type === "callit.prediction")
            return "Tracker öffnen";
        if (activity.target?.type === "expenses.transaction")
            return "Transaktion öffnen";
        return activity.target?.type === "crewnow.post"
            ? "CrewNow öffnen"
            : "Profil öffnen";
    }

    function activityTrackerName(activity: Activity): string | null {
        return activity.data.trackerName?.trim() || null;
    }

    function activityTrackerSymbol(activity: Activity): string | null {
        return activity.data.trackerSymbol?.trim() || null;
    }

    function activityTrackerTitle(activity: Activity): string {
        const name = activityTrackerName(activity);
        const symbol = activityTrackerSymbol(activity);
        if (name && symbol) return `${name} (${symbol})`;
        return name ?? symbol ?? "Tracker";
    }

    function callItPredictionNoun(activity: Activity): string {
        return activity.data.direction
            ? `${directionAdjective(activity.data.direction)} Vorhersage`
            : "Vorhersage";
    }

    function possessiveSuffix(name: string): string {
        return /[sßzx]$/i.test(name.trim()) ? "'" : "s";
    }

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
            if (response.error || !response.data)
                throw new Error("feed request failed");
            const page = response.data as {
                items: Activity[];
                nextCursor: Cursor | null;
            };
            activities = append ? [...activities, ...page.items] : page.items;
            nextCursor = page.nextCursor;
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
        const unsubscribeEvent = gateway.onEvent(
            "activity-feed.changed",
            (event) => {
                if (event.entityId === "activity-feed")
                    void loadActivities(false);
            },
        );
        const unsubscribeReaction = gateway.onEvent(
            "reaction.changed",
            (event) => {
                const separator = event.entityId.indexOf(":");
                if (separator < 0) return;
                const targetType = event.entityId.slice(0, separator);
                if (
                    targetType !== "crewnow.post" &&
                    targetType !== "callit.prediction" &&
                    targetType !== "expenses.transaction"
                )
                    return;
                let targetId: string;
                try {
                    targetId = decodeURIComponent(
                        event.entityId.slice(separator + 1),
                    );
                } catch {
                    return;
                }
                if (
                    visibleActivities.some(
                        (activity) =>
                            activity.target?.type === targetType &&
                            activity.target.id === targetId,
                    )
                ) {
                    void loadActivities(false);
                }
            },
        );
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

{#snippet trackerLabel(activity: Activity)}
    {@const name = activityTrackerName(activity)}
    {@const symbol = activityTrackerSymbol(activity)}
    {@const title = activityTrackerTitle(activity)}
    {#if activity.data.trackerId && symbol}
        <a
            class="font-semibold text-primary-700-300 hover:underline"
            href={`/callit/trackers/${encodeURIComponent(activity.data.trackerId)}`}
            {title}
        >
            {#if name}
                <span>{name}</span>{" "}
                <span class="text-xs text-surface-600-400">
                    ({trackerSymbolPreview(symbol)})
                </span>
            {:else}
                {trackerSymbolPreview(symbol)}
            {/if}
        </a>
    {:else}
        <span class="font-semibold" {title}>
            {#if name}
                <span>{name}</span>{" "}
                {#if symbol}<span class="text-xs text-surface-600-400">
                        ({trackerSymbolPreview(symbol)})
                    </span>{/if}
            {:else}
                {symbol ?? "einen Tracker"}
            {/if}
        </span>
    {/if}
{/snippet}

<main
    class="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6"
>
    <header
        class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"
    >
        <PageHeading title="Aktivitäten" />
        <ActivityFeedFilters />
    </header>

    <section
        class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30"
        aria-label="Aktivitätsliste"
    >
        {#if loading}
            <p
                class="px-6 py-12 text-center text-surface-600-400"
                role="status"
            >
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
                    {@const href = activityHref(activity)}
                    {@const isExternalLink = activity.type === "anilist.list_activity"}
                    <li
                        class="flex items-stretch gap-3 px-4 py-5 sm:gap-4 sm:px-6"
                    >
                        <div class="flex shrink-0 -space-x-2">
                            {#if activity.actor}
                                <ProfilePicture
                                    userId={activity.actor.id}
                                    image={activity.actor.image}
                                    name={activity.actor.name}
                                    size="h-10 w-10"
                                    class="border-2 border-surface-100-900"
                                />
                            {:else if activity.subject}
                                <ProfilePicture
                                    userId={activity.subject.id}
                                    image={activity.subject.image}
                                    name={activity.subject.name}
                                    size="h-10 w-10"
                                    class="border-2 border-surface-100-900"
                                />
                            {/if}
                        </div>
                        <div class="min-w-0 flex-1">
                            <p class="text-sm leading-6 text-surface-700-300">
                                {#if activity.type !== "callit.prediction.completed"}
                                    {#if activity.actor}
                                        <Username
                                            userId={activity.actor.id}
                                            name={activity.actor.name}
                                            image={activity.actor.image}
                                            class="font-semibold text-surface-950-50"
                                        />
                                    {:else if activity.subject}
                                        <Username
                                            userId={activity.subject.id}
                                            name={activity.subject.name}
                                            image={activity.subject.image}
                                            class="font-semibold text-surface-950-50"
                                        />
                                    {:else if activity.type === "expenses.transaction.created"}
                                        <span
                                            class="font-semibold text-surface-950-50"
                                        >
                                            {activity.data.actorName ??
                                                "Unbekannt"}
                                        </span>
                                    {/if}
                                {/if}
                                {#if activity.type === "anilist.list_activity"}
                                    {#if activity.data.status}<span>
                                            {activity.data.status}
                                        </span>
                                    {/if}
                                    {#if activity.data.progress}<span>
                                            {activity.data.progress} of</span>
                                    {/if}
                                    {@const mediaTitle =
                                        activity.data.titleEnglish ||
                                        activity.data.titleRomaji ||
                                        (activity.data.mediaType === "MANGA"
                                            ? "Manga"
                                            : "Anime")}
                                    {#if activity.data.mediaUrl?.startsWith("https://anilist.co/") || activity.data.mediaUrl?.startsWith("https://www.anilist.co/")}
                                        <a
                                            class="font-semibold text-primary-700-300 hover:underline"
                                            href={activity.data.mediaUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            {mediaTitle}
                                        </a>
                                    {:else}
                                        <span class="font-semibold text-surface-950-50">
                                            {mediaTitle}
                                        </span>
                                    {/if}<span>.</span>
                                {:else if activity.type === "profile.updated" && activity.subject && activity.actor?.id !== activity.subject.id}
                                    <span>hat das Profil von </span>
                                    <Username
                                        userId={activity.subject.id}
                                        name={activity.subject.name}
                                        image={activity.subject.image}
                                        class="font-semibold text-surface-950-50"
                                    />
                                    <span> aktualisiert.</span>
                                {:else if activity.type === "crewnow.image_posted"}
                                    <span> hat ein </span>
                                    {#if activity.target?.type === "crewnow.post"}
                                        <a
                                            class="font-semibold text-primary-700-300 hover:underline"
                                            href={`/crewnow/posts/${encodeURIComponent(activity.target.id)}`}
                                        >
                                            CrewNow
                                        </a>
                                    {:else}
                                        <span class="font-semibold">
                                            CrewNow
                                        </span>
                                    {/if}
                                    {#if activity.data.taggedUsers?.length}
                                        <span> mit </span>
                                        {#if activity.data.taggedUsers.length <= 3}
                                            {#each activity.data.taggedUsers as person, index (person.id)}
                                                {#if index > 0}
                                                    {#if index === activity.data.taggedUsers.length - 1}
                                                        {" "}<span>
                                                            und
                                                        </span>{" "}
                                                    {:else}
                                                        <span>,</span>{" "}
                                                    {/if}
                                                {/if}
                                                <Username
                                                    userId={person.id}
                                                    name={person.name}
                                                    image={person.image}
                                                    class="font-semibold text-surface-950-50"
                                                />
                                            {/each}
                                        {:else}
                                            <span>
                                                {activity.data.taggedUsers
                                                    .length} Freunden
                                            </span>
                                        {/if}
                                    {/if}
                                    <span> gepostet.</span>
                                {:else if activity.type === "callit.prediction.created"}
                                    <span> hat eine </span>
                                    <span>
                                        {callItPredictionNoun(activity)} auf
                                    </span>
                                    {@render trackerLabel(activity)}
                                    <span> platziert.</span>
                                {:else if activity.type === "expenses.transaction.created"}
                                    <span>
                                        hat {activity.data.kind === "EXPENSE"
                                            ? "eine Ausgabe"
                                            : activity.data.kind === "INCOME"
                                              ? "eine Einnahme"
                                              : "eine Überweisung"}
                                    </span>
                                    {#if href}<a
                                            {href}
                                            class="font-semibold text-primary-700-300 hover:underline"
                                        >
                                            <InlineText
                                                text={activity.data.title ??
                                                    "Transaktion"}
                                            />
                                        </a>{:else}<span class="font-semibold">
                                            <InlineText
                                                text={activity.data.title ??
                                                    "Transaktion"}
                                            />
                                        </span>{/if}
                                    <span>
                                        über {formatEuro(
                                            activity.data.amountCents ?? 0,
                                        )} erstellt
                                    </span>
                                    {#if activity.data.people?.length}
                                        <span> – beteiligt: </span>
                                        {#each activity.data.people as person, index (person.id)}{#if index > 0}<span>
                                                    ,
                                                </span>{/if}{#if person.deleted}<span
                                                    class="font-semibold text-surface-950-50"
                                                >
                                                    {person.name}
                                                </span>{:else}<Username
                                                    userId={person.id}
                                                    name={person.name}
                                                    image={person.image}
                                                    class="font-semibold text-surface-950-50"
                                                />{/if}{/each}
                                    {/if}<span>.</span>
                                    {#if activity.targetDeleted}<span
                                            class="text-surface-600-400"
                                        >
                                            (Transaktion gelöscht)
                                        </span>{/if}
                                {:else if activity.type === "callit.prediction.completed"}
                                    {@const predictionOwner =
                                        activity.subject ?? activity.actor}
                                    {#if predictionOwner}
                                        <Username
                                            userId={predictionOwner.id}
                                            name={predictionOwner.name}
                                            image={predictionOwner.image}
                                            class="font-semibold text-surface-950-50"
                                            suffix={possessiveSuffix(
                                                predictionOwner.name,
                                            )}
                                        /><span>
                                            {callItPredictionNoun(activity)} auf
                                        </span>
                                    {:else}
                                        <span>
                                            Die {callItPredictionNoun(activity)}
                                            auf
                                        </span>
                                    {/if}
                                    {@render trackerLabel(activity)}
                                    <span> war </span>
                                    <span
                                        class={activity.data.successful
                                            ? "font-semibold text-success-600-400"
                                            : "font-semibold text-error-600-400"}
                                    >
                                        {activity.data.successful
                                            ? "korrekt"
                                            : "falsch"}.
                                    </span>
                                {:else}
                                    <span>{activityDescription(activity)}</span>
                                {/if}
                            </p>
                            <div class="flex items-center gap-2">
                                <time
                                class="mt-1 block text-xs text-surface-600-400"
                                datetime={activity.occurredAt}
                                >
                                    {dateFormatter.format(
                                        new Date(activity.occurredAt),
                                    )}
                                </time>
                                {#if activity.type === "anilist.list_activity"}
                                    <span class="text-md font-bold text-surface-600-400">
                                        &middot;
                                    </span>
                                    <p class="mt-1 text-xs text-surface-600-400">
                                        <span>AniList</span>
                                    </p>
                                {/if}
                            </div>
                        </div>
                        {#if href}
                            <div
                                class="ml-auto flex shrink-0 items-center self-stretch"
                            >
                                <a
                                    {href}
                                    class="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-surface-600-400 transition-colors hover:bg-surface-200-800 hover:text-primary-700-300 sm:px-3"
                                    aria-label={activityLinkLabel(activity)}
                                    target={isExternalLink ? "_blank" : undefined}
                                    rel={isExternalLink ? "noopener noreferrer" : undefined}
                                >
                                    {#if activity.target?.type === "crewnow.post" || activity.target?.type === "callit.prediction" || activity.target?.type === "expenses.transaction"}
                                        <Heart
                                            class="h-4 w-4"
                                            aria-hidden="true"
                                        />
                                        <span>{activity.reactionCount}</span>
                                    {/if}
                                    {#if activity.discussionId}
                                        <MessageCircle
                                            class="h-4 w-4"
                                            aria-hidden="true"
                                        />
                                        <span>{activity.commentCount}</span>
                                    {/if}
                                    {#if isExternalLink}
                                        <ExternalLink
                                            class="h-4 w-4"
                                            aria-hidden="true"
                                        />
                                    {:else}
                                        <ChevronRight
                                            class="h-4 w-4"
                                            aria-hidden="true"
                                        />
                                    {/if}
                                </a>
                            </div>
                        {/if}
                    </li>
                {/each}
            </ol>
        {/if}

        {#if errorMessage}
            <div class="px-6 py-4" role="alert">
                <p class="text-sm text-error-600-400">{errorMessage}</p>
                {#if activities.length === 0}
                    <Button
                        type="button"
                        onclick={() => void loadActivities(false)}
                        class="mt-3"
                    >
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
