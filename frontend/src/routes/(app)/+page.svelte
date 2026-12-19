<script lang="ts">
    import { onMount } from 'svelte';
    import { flip } from 'svelte/animate';
    import { prefersReducedMotion } from 'svelte/motion';
    import { page } from '$app/state';
    import { ArrowDown, ArrowUp, Eye, EyeOff, Settings2 } from '@lucide/svelte';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';
    import InlineText from '$lib/components/InlineText.svelte';
    import CustomDialog from '$lib/components/customdialog/CustomDialog.svelte';
    import { dashboardSections } from '$lib/dashboard/sections';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import { setPageTitle } from '$lib/utils';

    type Preference = { id: string; visible: boolean };
    const gateway = getGatewayManager();
    const userId = $derived(page.data.user?.id ?? '');
    const greeting = $derived.by(() => {
        const hour = new Date().getHours();
        return hour < 5 ? 'Guten Abend' : hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
    });
    let preferences = $state<Preference[]>([]);
    let draft = $state<Preference[]>([]);
    let dialogOpen = $state(false);
    let loading = $state(true);
    let saving = $state(false);
    let error = $state('');
    let saveError = $state('');
    let loaded = $state(false);
    let request = 0;
    const knownIds = new Set<string>(dashboardSections.map((section) => section.id));
    function merge(saved: Preference[]): Preference[] {
        return [...saved, ...dashboardSections.filter((section) => !saved.some((item) => item.id === section.id)).map((section) => ({ id: section.id, visible: true }))];
    }
    const visible = $derived(preferences.filter((item) => item.visible).map((item) => dashboardSections.find((section) => section.id === item.id)).filter((section) => section !== undefined));
    const editable = $derived(draft.filter((item) => knownIds.has(item.id)));
    async function refresh() {
        const current = ++request;
        try {
            const response = await api.dashboard.preferences.get();
            if (response.error || !response.data) throw new Error();
            if (request === current) { preferences = merge(response.data.sections); error = ''; loaded = true; }
        } catch { if (request === current) error = 'Dashboard-Einstellungen konnten nicht geladen werden.'; }
        finally { if (request === current) loading = false; }
    }
    function openSettings() { draft = preferences.map((item) => ({ ...item })); saveError = ''; dialogOpen = true; }
    function move(id: string, direction: -1 | 1) {
        const known = draft.filter((item) => knownIds.has(item.id));
        const index = known.findIndex((item) => item.id === id);
        const target = index + direction;
        if (target < 0 || target >= known.length) return;
        [known[index], known[target]] = [known[target], known[index]];
        let next = 0;
        draft = draft.map((item) => knownIds.has(item.id) ? known[next++] : item);
    }
    async function save() {
        saving = true;
        saveError = '';
        request++;
        try {
            const response = await api.dashboard.preferences.put({ sections: draft });
            if (response.error || !response.data) throw new Error();
            preferences = merge(response.data.sections);
            dialogOpen = false;
            error = '';
        } catch { saveError = 'Dashboard-Einstellungen konnten nicht gespeichert werden.'; }
        finally { saving = false; }
    }
    onMount(() => {
        setPageTitle();
        void refresh();
        const changed = gateway.onEvent('dashboard.preferences.changed', (event) => { if (event.entityId === 'dashboard-preferences') void refresh(); });
        const connected = gateway.onConnected(() => void refresh());
        return () => { request++; changed(); connected(); };
    });
</script>

<svelte:head><title>Startseite – Gnaghome</title></svelte:head>
<main class="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
    <header class="flex flex-wrap items-center justify-between gap-4">
        <div><p class="text-sm font-medium text-surface-600-400">Dein Überblick</p><h1 class="text-3xl font-bold text-surface-950-50">{greeting}, <InlineText text={page.data.user?.name ?? ''} /></h1></div>
        <Button variant="outlined" onclick={openSettings} disabled={!loaded}><Settings2 class="h-4 w-4" aria-hidden="true" /> Dashboard anpassen</Button>
    </header>
    {#if error}<p role="alert" class="rounded-xl bg-error-100-900 p-3 text-error-800-200">{error} <button type="button" class="cursor-pointer underline" onclick={() => void refresh()}>Erneut versuchen</button></p>{/if}
    {#if loading}<p role="status" class="text-surface-600-400">Dashboard wird geladen …</p>
    {:else if loaded && visible.length === 0}<p class="rounded-2xl border border-surface-300-700/60 p-5 text-surface-600-400">Alle Bereiche sind ausgeblendet. Über „Dashboard anpassen“ kannst du sie wieder einblenden.</p>
    {:else if loaded}
        <div class="columns-1 gap-5 lg:columns-2">
            {#each visible as section (section.id)}
                <div class="mb-5 break-inside-avoid">
                    <section.component {userId} />
                </div>
            {/each}
        </div>
    {/if}
</main>
<CustomDialog bind:open={dialogOpen}>
    {#snippet title()}Dashboard anpassen{/snippet}
    {#snippet description()}Blende Bereiche ein oder aus und ändere ihre Reihenfolge.{/snippet}
    <ul class="divide-y divide-surface-300-700/40">
        {#each editable as item, index (item.id)}
            {const section = $derived(dashboardSections.find((candidate) => candidate.id === item.id))}
            <li animate:flip={{ duration: prefersReducedMotion.current ? 0 : 220 }} class="flex flex-wrap items-center gap-2 py-3">
                <span class="min-w-32 flex-1 font-medium">{section?.label}</span>
                <Button variant="outlined" aria-pressed={item.visible} aria-label={`${section?.label} anzeigen`} title={item.visible ? 'Ausblenden' : 'Einblenden'} onclick={() => { item.visible = !item.visible; }}>
                    {#if item.visible}<Eye class="h-4 w-4" aria-hidden="true" />{:else}<EyeOff class="h-4 w-4" aria-hidden="true" />{/if}
                </Button>
                <Button variant="outlined" aria-label={`${section?.label} nach oben`} disabled={index === 0} onclick={() => move(item.id, -1)}><ArrowUp class="h-4 w-4" aria-hidden="true" /></Button>
                <Button variant="outlined" aria-label={`${section?.label} nach unten`} disabled={index === editable.length - 1} onclick={() => move(item.id, 1)}><ArrowDown class="h-4 w-4" aria-hidden="true" /></Button>
            </li>
        {/each}
    </ul>
    {#if saveError}<p role="alert" class="my-2 text-error-700-300">{saveError}</p>{/if}
    <div class="mt-4 flex flex-wrap justify-between gap-2">
        <Button variant="outlined" onclick={() => { draft = [...dashboardSections.map((section) => ({ id: section.id, visible: true })), ...draft.filter((item) => !knownIds.has(item.id))]; }}>Standard wiederherstellen</Button>
        <Button onclick={() => void save()} disabled={saving}>{saving ? 'Speichern …' : 'Speichern'}</Button>
    </div>
</CustomDialog>
