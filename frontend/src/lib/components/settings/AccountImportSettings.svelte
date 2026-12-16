<script lang="ts">
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';
    let input = $state('');
    let busy = $state(false);
    let error = $state('');
    let results = $state<Array<{ id: string; steam?: { success: boolean; message?: string }; discord?: { success: boolean; message?: string }; birthday?: { success: boolean; message?: string } }>>([]);

    // Accept trailing commas while leaving quoted text untouched.
    function removeTrailingCommas(text: string): string {
        let output = '';
        let quoted = false;
        let escaped = false;
        for (let i = 0; i < text.length; i++) {
            const char = text[i];
            if (quoted) {
                output += char;
                if (escaped) escaped = false;
                else if (char === '\\') escaped = true;
                else if (char === '"') quoted = false;
            } else if (char === '"') { quoted = true; output += char; }
            else if (char === ',' && /^[\s]*[}\]]/.test(text.slice(i + 1))) continue;
            else output += char;
        }
        return output;
    }

    async function submit(event: SubmitEvent) {
        event.preventDefault();
        error = ''; results = [];
        let value: { people: Array<{ id: string; steamId?: string; discordId?: string; birthday?: string }> };
        try { value = JSON.parse(removeTrailingCommas(input)); }
        catch { error = 'Bitte gültiges JSON eingeben.'; return; }
        busy = true;
        try {
            const response = await api.admin['account-import'].post(value);
            if (response.error || !response.data) { error = 'Der Import konnte nicht verarbeitet werden. Prüfe das Format und die Administratorrechte.'; return; }
            results = response.data.results;
        } catch { error = 'Der Import konnte nicht verarbeitet werden.'; }
        finally { busy = false; }
    }
</script>
<section class="flex flex-col gap-4" aria-labelledby="account-import-heading">
    <div><h2 id="account-import-heading" class="text-lg font-semibold">Konten und Geburtstage importieren</h2><p class="text-sm text-surface-contrast-400-800">Das Feld id enthält die OAuth-Konto-ID von Gnagplus. Bestehende Angaben werden ersetzt. Fehlende Felder bleiben unverändert. Geburtstage im Format TT-MM-JJJJ angeben.</p></div>
    <form class="flex flex-col gap-3" onsubmit={submit}>
        <label for="account-import-json" class="font-medium">JSON</label>
        <textarea id="account-import-json" class="input w-full font-mono" rows="12" bind:value={input} placeholder={'{"people": [{"id": "...", "steamId": "...", "discordId": "...", "birthday": "05-10-1999"}]}'} required></textarea>
        <Button type="submit" disabled={busy || !input.trim()}>{busy ? 'Import läuft …' : 'Importieren'}</Button>
    </form>
    {#if error}<p role="alert" class="text-error-700-300">{error}</p>{/if}
    {#if results.length}<div role="status" class="flex flex-col gap-2"><h3 class="font-semibold">Ergebnis</h3>{#each results as result}<div class="rounded border border-surface-300-700 p-2 text-sm"><code>{result.id}</code>{#each [['Steam', result.steam], ['Discord', result.discord], ['Geburtstag', result.birthday]] as [label, outcome]}{#if outcome && typeof outcome !== 'string'}<p>{label}: {outcome.success ? 'Gespeichert' : outcome.message}</p>{/if}{/each}</div>{/each}</div>{/if}
</section>
