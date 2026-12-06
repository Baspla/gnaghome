<script lang="ts">
    import Username from "$lib/components/Username.svelte";
    import { directionAdjective } from "$lib/components/callit/format";
    import TrackerLabel from "$lib/components/activity-feed/activities/TrackerLabel.svelte";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();
    let predictionOwner = $derived(activity.subject ?? activity.actor);
    let noun = $derived(
        activity.data.direction
            ? `${directionAdjective(activity.data.direction)} Vorhersage`
            : "Vorhersage",
    );
    let possessive = $derived(
        predictionOwner && /[sßzx]$/i.test(predictionOwner.name.trim()) ? "' " : "s ",
    );
</script>

{#if predictionOwner}
    <Username
        userId={predictionOwner.id}
        name={predictionOwner.name}
        image={predictionOwner.image}
        class="font-semibold text-surface-950-50"
    />{possessive}<span>{noun} auf </span>
{:else}
    <span>Die {noun} auf</span>
{/if}
<TrackerLabel {activity} />
<span> war </span>
<span class={activity.data.successful ? "font-semibold text-success-600-400" : "font-semibold text-error-600-400"}>
    {activity.data.successful ? "korrekt" : "falsch"}.
</span>