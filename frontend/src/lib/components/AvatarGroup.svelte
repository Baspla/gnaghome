<script lang="ts">
    import ProfilePicture from './ProfilePicture.svelte';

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
            <li class="relative flex rounded-full ring-2 ring-surface-50-950 hover:z-10 focus-within:z-10" title={person.name}>
                <ProfilePicture userId={person.id} name={person.name} image={person.image} {size} />
            </li>
        {/each}
    </ul>
{/if}
