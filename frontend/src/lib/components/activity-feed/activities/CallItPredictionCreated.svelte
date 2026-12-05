<script lang="ts">
    import { directionAdjective } from "$lib/components/callit/format";
    import TrackerLabel from "$lib/components/activity-feed/activities/TrackerLabel.svelte";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();
    let noun = $derived(
        activity.data.direction
            ? `${directionAdjective(activity.data.direction)} Vorhersage`
            : "Vorhersage",
    );
</script>

<span>hat eine </span>
<span>{noun} auf </span>
<TrackerLabel {activity} />
<span> platziert.</span>