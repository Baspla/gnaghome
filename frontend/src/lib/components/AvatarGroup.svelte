<script lang="ts">
    import ProfileAvatar from './ProfileAvatar.svelte';

    type Person = { id: string; name: string; image: string | null };
    type Props = {
        users: readonly Person[];
        size?: string;
        class?: string;
    };

    let { users, size = 'h-8 w-8 text-xs', class: className = '' }: Props = $props();
</script>

{#if users.length}
    <ul class={['flex items-center -space-x-2', className]} aria-label="Personen">
        {#each users as person (person.id)}
            <li class="relative rounded-full ring-2 ring-surface-50-950" title={person.name}>
                <ProfileAvatar name={person.name} image={person.image} {size} />
            </li>
        {/each}
    </ul>
{/if}
