<script lang="ts">
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();
    let mediaTitle = $derived(
        activity.data.titleEnglish ||
            activity.data.titleRomaji ||
            (activity.data.mediaType === "MANGA" ? "Manga" : "Anime"),
    );
    let mediaUrl = $derived(
        activity.data.mediaUrl?.startsWith("https://anilist.co/") ||
            activity.data.mediaUrl?.startsWith("https://www.anilist.co/")
            ? activity.data.mediaUrl
            : null,
    );
</script>

{#if activity.data.status}<span>{activity.data.status} </span>{/if}
{#if activity.data.progress}<span>{activity.data.progress} of </span>{/if}
{#if mediaUrl}
    <a class="font-semibold text-primary-700-300 hover:underline" href={mediaUrl} target="_blank" rel="noopener noreferrer">{mediaTitle}</a>
{:else}
    <span class="font-semibold text-surface-950-50">{mediaTitle}</span>
{/if}.