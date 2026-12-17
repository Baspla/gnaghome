<script lang="ts">
    import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
    import Mic from '@lucide/svelte/icons/mic';
    import InlineText from '$lib/components/InlineText.svelte';
    import AvatarGroup from '$lib/components/AvatarGroup.svelte';

    type Props = {
        kind: 'game' | 'voice';
        groups: { title: string; users: { id: string; name: string; image: string | null }[] }[];
    };

    let { kind, groups }: Props = $props();

    const isVoice = $derived(kind === 'voice');
    const heading = $derived(isVoice ? 'Jetzt am Reden' : 'Jetzt am Spielen');
    const ActivityIcon = $derived(isVoice ? Mic : Gamepad2);
</script>

<section class="min-w-0 space-y-3 rounded-2xl border border-surface-200-800 bg-surface-50-950 p-4 text-surface-950-50" aria-label={heading}>
    <h2 class="flex items-center gap-2 font-semibold">
        <ActivityIcon aria-hidden="true" class="size-4" />
        {heading}
    </h2>

    {#if groups.length > 0}
        <ul class="flex flex-wrap items-start gap-3">
            {#each groups as group}
                <li class="flex min-w-0 max-w-full flex-col items-center rounded-2xl border border-surface-200-800 bg-surface-100-900 px-2.5 pb-2.5 pt-2">
                    <div class={[
                        'relative z-10 max-w-full rounded-full px-3 py-1 text-center text-sm font-medium wrap-anywhere',
                        isVoice
                            ? 'bg-secondary-500 text-secondary-contrast-500'
                            : 'bg-tertiary-500 text-tertiary-contrast-500',
                    ]}>
                        <InlineText text={group.title} />
                    </div>
                    <AvatarGroup
                        users={group.users}
                        size="size-9 text-xs"
                        class="mt-1 flex-wrap justify-center gap-y-1 px-1 [&>li:nth-child(odd)]:translate-y-0.5"
                    />
                </li>
            {/each}
        </ul>
    {:else}
        <p class="text-sm text-surface-700-300">
            {isVoice ? 'Gerade ist niemand in einem Sprachkanal.' : 'Gerade spielt niemand.'}
        </p>
    {/if}
</section>
