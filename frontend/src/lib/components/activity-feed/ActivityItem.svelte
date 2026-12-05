<script lang="ts">
    import { ChevronRight, ExternalLink, Heart, MessageCircle } from "@lucide/svelte";
    import ProfilePicture from "$lib/components/ProfilePicture.svelte";
    import Username from "$lib/components/Username.svelte";
    import ActivityContent from "$lib/components/activity-feed/activities/ActivityContent.svelte";
    import type { Activity, ActivityPerson } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();

    const dateFormatter = new Intl.DateTimeFormat("de-DE", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Europe/Berlin",
    });

    let href = $derived(activityHref(activity));
    let identity = $derived(getIdentity(activity));
    let isExternalLink = $derived(activity.type === "anilist.list_activity");

    function getIdentity(item: Activity): ActivityPerson | null {
        if (item.type === "callit.prediction.completed") return null;
        return item.actor ?? item.subject;
    }

    function activityHref(item: Activity): string | null {
        if (
            item.type === "anilist.list_activity" &&
            item.data.activityUrl?.startsWith("https://anilist.co/")
        ) return item.data.activityUrl;
        if (
            item.type === "expenses.transaction.created" &&
            item.target?.type === "expenses.transaction" &&
            !item.targetDeleted
        ) return `/expenses/transactions/${encodeURIComponent(item.target.id)}`;
        if (item.type === "crewnow.image_posted" && item.target?.type === "crewnow.post") {
            return `/crewnow/posts/${encodeURIComponent(item.target.id)}`;
        }
        if (
            (item.type === "callit.prediction.created" ||
                item.type === "callit.prediction.completed") &&
            item.data.trackerId
        ) return `/callit/trackers/${encodeURIComponent(item.data.trackerId)}`;
        return null;
    }

    function activityLinkLabel(item: Activity): string {
        if (item.type === "anilist.list_activity") return "AniList-Aktivität öffnen";
        if (item.discussionId) {
            return `${item.commentCount} ${item.commentCount === 1 ? "Kommentar" : "Kommentare"} öffnen`;
        }
        if (item.target?.type === "callit.prediction") return "Tracker öffnen";
        if (item.target?.type === "expenses.transaction") return "Transaktion öffnen";
        return item.target?.type === "crewnow.post" ? "CrewNow öffnen" : "Profil öffnen";
    }
</script>

<li class="flex items-stretch gap-3 px-4 py-5 sm:gap-4 sm:px-6">
    <div class="flex shrink-0 -space-x-2">
        {#if identity}
            <ProfilePicture
                userId={identity.id}
                image={identity.image}
                name={identity.name}
                size="h-10 w-10"
                class="border-2 border-surface-100-900"
            />
        {/if}
    </div>
    <div class="min-w-0 flex-1">
        <p class="text-sm leading-6 text-surface-700-300">
            {#if identity}
                <Username
                    userId={identity.id}
                    name={identity.name}
                    image={identity.image}
                    class="font-semibold text-surface-950-50"
                />
            {:else if activity.type === "expenses.transaction.created"}
                <span class="font-semibold text-surface-950-50">{activity.data.actorName ?? "Unbekannt"}</span>
            {/if}
            {#if identity || activity.type === "expenses.transaction.created"}
                <span> </span>
            {/if}
            <ActivityContent {activity} />
        </p>
        <div class="flex items-center gap-2">
            <time class="mt-1 block text-xs text-surface-600-400" datetime={activity.occurredAt}>
                {dateFormatter.format(new Date(activity.occurredAt))}
            </time>
            {#if activity.type === "anilist.list_activity"}
                <span class="text-md font-bold text-surface-600-400" aria-hidden="true">&middot;</span>
                <span class="mt-1 text-xs text-surface-600-400">AniList</span>
            {/if}
        </div>
    </div>
    {#if href}
        <div class="ml-auto flex shrink-0 items-center self-stretch">
            <a
                {href}
                class="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-surface-600-400 transition-colors hover:bg-surface-200-800 hover:text-primary-700-300 sm:px-3"
                aria-label={activityLinkLabel(activity)}
                target={isExternalLink ? "_blank" : undefined}
                rel={isExternalLink ? "noopener noreferrer" : undefined}
            >
                {#if activity.target?.type === "crewnow.post" || activity.target?.type === "callit.prediction" || activity.target?.type === "expenses.transaction"}
                    <Heart class="h-4 w-4" aria-hidden="true" />
                    <span>{activity.reactionCount}</span>
                {/if}
                {#if activity.discussionId}
                    <MessageCircle class="h-4 w-4" aria-hidden="true" />
                    <span>{activity.commentCount}</span>
                {/if}
                {#if isExternalLink}
                    <ExternalLink class="h-4 w-4" aria-hidden="true" />
                {:else}
                    <ChevronRight class="h-4 w-4" aria-hidden="true" />
                {/if}
            </a>
        </div>
    {/if}
</li>