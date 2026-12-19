<script lang="ts">
    import { onMount } from 'svelte';
    import { Popover } from 'bits-ui';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';

    type Statistic = {
        mediaType: 'ANIME' | 'MANGA';
        status: string;
        count: number;
        meanScore: number | null;
        minutesWatched: number | null;
        chaptersRead: number | null;
    };
    type ProfileStatistics = { connected: boolean; username: string | null; siteUrl: string | null; statistics: Statistic[] };
    type AniListStatus = 'CURRENT' | 'PLANNING' | 'COMPLETED' | 'DROPPED' | 'PAUSED';
    type StatusBlock = { status: AniListStatus; label: string; count: number; details: Statistic[] };

    type Props = { userId: string };
    const mediaSections = [
        { mediaType: 'ANIME', label: 'Anime' },
        { mediaType: 'MANGA', label: 'Manga' },
    ] as const;
    let { userId }: Props = $props();
    let profile = $state<ProfileStatistics | null>(null);
    let loading = $state(true);
    let errorMessage = $state<string | null>(null);
    const gateway = getGatewayManager();
    const numberFormatter = new Intl.NumberFormat('de-DE');
    const statusDefinitions: Array<{ status: AniListStatus; label: string }> = [
        { status: 'CURRENT', label: 'Aktuell' },
        { status: 'PLANNING', label: 'Geplant' },
        { status: 'COMPLETED', label: 'Abgeschlossen' },
        { status: 'DROPPED', label: 'Abgebrochen' },
        { status: 'PAUSED', label: 'Pausiert' },
    ];

    function isMediaType(statistic: Statistic, mediaType: Statistic['mediaType']): boolean {
        return statistic.mediaType.toUpperCase() === mediaType;
    }

    const visibleMediaSections = $derived(mediaSections.filter((section) =>
        profile?.statistics.some((item) => isMediaType(item, section.mediaType) && item.count > 0) ?? false
    ));

    function getBlock(mediaType: Statistic['mediaType'], status: AniListStatus): StatusBlock {
        const details = profile?.statistics.filter((item) => isMediaType(item, mediaType)
            && (item.status === status || (status === 'COMPLETED' && item.status === 'REPEATING'))) ?? [];
        return {
            status,
            label: statusDefinitions.find((item) => item.status === status)?.label ?? status,
            count: details.reduce((total, item) => total + item.count, 0),
            details,
        };
    }

    async function loadStatistics() {
        try {
            const response = await api.anilist.users({ id: userId }).statistics.get();
            if (response.error || !response.data) throw new Error('load failed');
            profile = response.data;
            errorMessage = null;
        } catch {
            errorMessage = 'AniList-Statistik konnte nicht geladen werden.';
        } finally {
            loading = false;
        }
    }

    onMount(() => {
        const unsubscribeStats = gateway.onEvent('anilist.user-stats.changed', (event) => {
            if (event.entityId === userId) void loadStatistics();
        });
        const unsubscribeConnected = gateway.onConnected(() => void loadStatistics());
        void loadStatistics();
        return () => {
            unsubscribeStats();
            unsubscribeConnected();
        };
    });
</script>

<section class="w-full rounded-2xl border border-surface-300-700/60 bg-surface-100-900/30 p-4 text-left" aria-labelledby="anilist-profile-stats-heading">
    <div class="flex items-center justify-between gap-3">
        <h2 id="anilist-profile-stats-heading" class="text-sm font-semibold uppercase tracking-wide text-surface-600-400">AniList</h2>
        {#if profile?.connected && profile.siteUrl}
            <a href={profile.siteUrl} target="_blank" rel="noreferrer" class="text-sm font-semibold text-primary-700-300 underline-offset-2 hover:underline">Profil auf AniList</a>
        {/if}
    </div>

    {#if loading}
        <p class="mt-3 text-sm text-surface-600-400" role="status">Statistiken werden geladen …</p>
    {:else if errorMessage}
        <p class="mt-3 text-sm text-error-700-300" role="alert">{errorMessage}</p>
    {:else if !profile?.connected}
        <p class="mt-3 text-sm text-surface-600-400">Kein AniList-Konto verknüpft.</p>
    {:else}
        {#each visibleMediaSections as section (section.mediaType)}
            {const mediaType = $derived(section.mediaType as Statistic['mediaType'])}
            <div class="mt-4">
                <h3 class="font-semibold">{section.label}</h3>
                <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label={`${section.label}-Status` }>
                    {#each statusDefinitions as definition (definition.status)}
                        {const block = $derived(getBlock(mediaType, definition.status))}
                        <Popover.Root>
                            <Popover.Trigger
                                type="button"
                                aria-label={`${numberFormatter.format(block.count)} ${block.label} ${section.label}-Einträge; Details anzeigen`}
                                class="flex min-h-20 flex-col items-center justify-center rounded-xl border border-surface-300-700/50 bg-surface-50-950 p-3 text-center enabled:cursor-pointer enabled:hover:bg-surface-200-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                            >
                                <span class="text-xs text-surface-600-400">{block.label}</span>
                                <span class="mt-1 text-xl font-bold text-surface-950-50">{numberFormatter.format(block.count)}</span>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    side="top"
                                    align="center"
                                    sideOffset={8}
                                    aria-label={`${section.label}: ${block.label}`}
                                    class="z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-surface-300-700 bg-surface-50-950 p-4 text-surface-950-50 shadow-xl outline-none"
                                >
                                    <h4 class="font-semibold">{section.label} · {block.label}</h4>
                                    {#if block.details.length === 0}
                                        <p class="mt-2 text-sm text-surface-600-400">Keine Einträge in diesem Status.</p>
                                    {:else}
                                        <dl class="mt-3 grid grid-cols-2 gap-3 text-sm">
                                            {#each block.details as statistic (`${statistic.mediaType}:${statistic.status}`)}
                                                <div>
                                                    <dt class="text-xs text-surface-600-400">{statistic.status === 'REPEATING' ? 'Wiederholt' : block.label}</dt>
                                                    <dd class="font-semibold">{numberFormatter.format(statistic.count)} Einträge</dd>
                                                    {#if statistic.meanScore !== null}<dd class="text-xs text-surface-600-400">Ø Wertung: {numberFormatter.format(statistic.meanScore)}/100</dd>{/if}
                                                    {#if statistic.minutesWatched !== null && statistic.minutesWatched > 0}<dd class="text-xs text-surface-600-400">{numberFormatter.format(statistic.minutesWatched)} Minuten</dd>{/if}
                                                    {#if statistic.chaptersRead !== null && statistic.chaptersRead > 0}<dd class="text-xs text-surface-600-400">{numberFormatter.format(statistic.chaptersRead)} Kapitel</dd>{/if}
                                                </div>
                                            {/each}
                                        </dl>
                                    {/if}
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>
                    {/each}
                </div>
            </div>
        {/each}
    {/if}
</section>