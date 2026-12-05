<script lang="ts">
    import Username from "$lib/components/Username.svelte";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();
    let taggedUsers = $derived(activity.data.taggedUsers ?? []);
</script>

<span>hat ein </span>
{#if activity.target?.type === "crewnow.post"}
    <a
        class="font-semibold text-primary-700-300 hover:underline"
        href={`/crewnow/posts/${encodeURIComponent(activity.target.id)}`}
    >CrewNow</a>
{:else}
    <span class="font-semibold">CrewNow</span>
{/if}
{#if taggedUsers.length}
    <span> mit </span>
    {#if taggedUsers.length <= 3}
        {#each taggedUsers as person, index (person.id)}
            <Username
                userId={person.id}
                name={person.name}
                image={person.image}
                class="font-semibold text-surface-950-50"
            />{index < taggedUsers.length - 1
                ? index === taggedUsers.length - 2
                    ? " und "
                    : ", "
                : ""}
        {/each}
    {:else}
        <span>{taggedUsers.length} Freunden</span>
    {/if}
{/if}
<span> gepostet.</span>