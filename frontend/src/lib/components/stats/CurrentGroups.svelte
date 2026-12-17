<script lang="ts">
    import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
    import Mic from '@lucide/svelte/icons/mic';
    import InlineText from '$lib/components/InlineText.svelte';
    import ProfilePicture from '$lib/components/ProfilePicture.svelte';
    import Username from '$lib/components/Username.svelte';

    type Props = {
        kind: 'game' | 'voice';
        groups: { title: string; users: { id: string; name: string; image: string | null }[] }[];
    };

    let { kind, groups }: Props = $props();

    const isVoice = $derived(kind === 'voice');
    const heading = $derived(isVoice ? 'Jetzt am Reden' : 'Jetzt am Spielen');
    const ActivityIcon = $derived(isVoice ? Mic : Gamepad2);
    const activeCount = $derived(new Set(groups.flatMap(group => group.users.map(person => person.id))).size);
</script>

<section class="min-w-0 overflow-hidden rounded-xl border border-surface-200-800 bg-surface-50-950 text-surface-950-50" aria-label={heading}>
    <header class="flex items-center gap-3 bg-surface-100-900 px-4 py-3">
        <span class={[
            'grid size-9 shrink-0 place-items-center rounded-lg',
            isVoice ? 'bg-tertiary-500 text-tertiary-contrast-500' : 'bg-primary-500 text-primary-contrast-500',
        ]}>
            <ActivityIcon aria-hidden="true" class="size-4" />
        </span>
        <h2 class="min-w-0 flex-1 font-semibold">{heading}</h2>
        <span class="shrink-0 rounded-full bg-surface-200-800 px-2.5 py-1 text-xs font-medium text-surface-900-100">
            {activeCount} aktiv
        </span>
    </header>

    {#if groups.length > 0}
        <ul class="divide-y divide-surface-200-800 px-4">
            {#each groups as group}
                <li class="space-y-2 py-3">
                    <h3 class="wrap-anywhere text-sm font-semibold"><InlineText text={group.title} /></h3>
                    <ul class="flex flex-wrap gap-2">
                        {#each group.users as person (person.id)}
                            <li class="inline-flex max-w-full items-center gap-2 rounded-full bg-surface-100-900 py-1 pr-3 pl-1">
                                <ProfilePicture userId={person.id} image={person.image} name={person.name} size="size-7 text-xs" />
                                <Username userId={person.id} image={person.image} name={person.name} class="min-w-0 truncate text-left text-sm font-medium" />
                            </li>
                        {/each}
                    </ul>
                </li>
            {/each}
        </ul>
    {:else}
        <p class="px-4 py-5 text-sm text-surface-700-300">
            {isVoice ? 'Gerade ist niemand in einem Sprachkanal.' : 'Gerade spielt niemand.'}
        </p>
    {/if}
</section>
