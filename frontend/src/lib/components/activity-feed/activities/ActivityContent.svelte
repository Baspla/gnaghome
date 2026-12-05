<script lang="ts">
    import AniListActivity from "$lib/components/activity-feed/activities/AniListActivity.svelte";
    import CallItPredictionCompleted from "$lib/components/activity-feed/activities/CallItPredictionCompleted.svelte";
    import CallItPredictionCreated from "$lib/components/activity-feed/activities/CallItPredictionCreated.svelte";
    import CrewNowActivity from "$lib/components/activity-feed/activities/CrewNowActivity.svelte";
    import ExpenseActivity from "$lib/components/activity-feed/activities/ExpenseActivity.svelte";
    import ProfileActivity from "$lib/components/activity-feed/activities/ProfileActivity.svelte";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();

    const renderers = {
        "anilist.list_activity": AniListActivity,
        "callit.prediction.completed": CallItPredictionCompleted,
        "callit.prediction.created": CallItPredictionCreated,
        "crewnow.image_posted": CrewNowActivity,
        "expenses.transaction.created": ExpenseActivity,
        "profile.birthday": ProfileActivity,
        "profile.updated": ProfileActivity,
    };
</script>

{#if activity.type === "anilist.list_activity"}
    <AniListActivity {activity} />
{:else if activity.type === "callit.prediction.completed"}
    <CallItPredictionCompleted {activity} />
{:else if activity.type === "callit.prediction.created"}
    <CallItPredictionCreated {activity} />
{:else if activity.type === "crewnow.image_posted"}
    <CrewNowActivity {activity} />
{:else if activity.type === "expenses.transaction.created"}
    <ExpenseActivity {activity} />
{:else}
    <ProfileActivity {activity} />
{/if}