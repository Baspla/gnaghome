<script lang="ts">
    import Username from "$lib/components/Username.svelte";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();
    let isBirthday = $derived(activity.type === "profile.birthday");
    let isOtherProfile = $derived(
        activity.subject && activity.actor?.id !== activity.subject.id,
    );
</script>

{#if isBirthday}
    <span>hat heute Geburtstag.</span>
{:else if isOtherProfile && activity.subject}
    <span>hat das Profil von </span>
    <Username
        userId={activity.subject.id}
        name={activity.subject.name}
        image={activity.subject.image}
        class="font-semibold text-surface-950-50"
    />
    <span> aktualisiert.</span>
{:else if activity.actor?.id === activity.subject?.id}
    <span>hat das eigene Profil aktualisiert.</span>
{:else}
    <span>hat das Profil aktualisiert.</span>
{/if}