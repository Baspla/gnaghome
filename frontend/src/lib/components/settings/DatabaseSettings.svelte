<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';

    let tables = $state<{ name: string; count: number }[]>([]);
    let loading = $state(true);
    let error = $state(false);
    async function refresh() {
        loading = true;
        error = false;
        try {
            const response = await api.admin.database.get();
            if (response.error || !response.data) throw new Error();
            tables = response.data.tables;
        } catch { error = true; }
        finally { loading = false; }
    }
    onMount(() => { void refresh(); });
</script>
<section aria-labelledby="database-heading" class="flex flex-col gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
        <div><h2 id="database-heading" class="text-lg font-semibold">Datenbank</h2><p class="text-sm text-surface-contrast-400-800">Anzahl der Einträge in jeder Tabelle.</p></div>
        <Button type="button" disabled={loading} onclick={() => void refresh()}>Aktualisieren</Button>
    </div>
    {#if loading}<p role="status">Datenbankübersicht wird geladen …</p>
    {:else if error}<p role="alert" class="text-error-700-300">Die Datenbankübersicht konnte nicht geladen werden.</p>
    {:else}
        <div class="overflow-x-auto"><table class="w-full text-left text-sm"><thead><tr><th scope="col" class="py-2">Tabelle</th><th scope="col" class="py-2 text-right">Einträge</th></tr></thead><tbody>
            {#each tables as table (table.name)}<tr class="border-t border-surface-300-700"><td class="py-2"><code>{table.name}</code></td><td class="py-2 text-right tabular-nums">{table.count.toLocaleString('de-DE')}</td></tr>{/each}
        </tbody></table></div>
    {/if}
</section>
