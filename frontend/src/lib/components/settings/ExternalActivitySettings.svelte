<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';

    const gateway = getGatewayManager();
    let steam = $state<{ connected: boolean; steamId: string | null; displayName: string | null } | null>(null);
    let discord = $state<{ connected: boolean; discordId: string | null } | null>(null);
    let steamId = $state('');
    let discordId = $state('');
    let busy = $state<'steam' | 'discord' | null>(null);
    let error = $state<string | null>(null);
    let confirmSteam = $state(false);
    let confirmDiscord = $state(false);

    async function loadSteam() {
        const result = await api.steam.settings.get();
        if (result.data) { steam = result.data; steamId = result.data.steamId ?? ''; }
        else error = 'Die Steam-Verknüpfung konnte nicht geladen werden.';
    }
    async function loadDiscord() {
        const result = await api.discord.settings.get();
        if (result.data) { discord = result.data; discordId = result.data.discordId ?? ''; }
        else error = 'Die Discord-Verknüpfung konnte nicht geladen werden.';
    }
    async function saveSteam(event: SubmitEvent) {
        event.preventDefault(); busy = 'steam'; error = null;
        try {
            const result = await api.steam.settings.put({ identifier: steamId.trim(), confirmSwitch: confirmSteam });
            if (result.error) { if (result.error.status === 409 && steam?.connected && !confirmSteam) { confirmSteam = true; error = 'Das Konto konnte nicht verknüpft werden. Wenn du das Konto wechseln möchtest, bestätige den Wechsel.'; return; } throw new Error(); }
            confirmSteam = false; await loadSteam();
        } catch { error = 'Das Steam-Konto konnte nicht verknüpft werden.'; }
        finally { busy = null; }
    }
    async function saveDiscord(event: SubmitEvent) {
        event.preventDefault(); busy = 'discord'; error = null;
        try {
            const result = await api.discord.settings.put({ identifier: discordId.trim(), confirmSwitch: confirmDiscord });
            if (result.error) { if (result.error.status === 409 && discord?.connected && !confirmDiscord) { confirmDiscord = true; error = 'Das Konto konnte nicht verknüpft werden. Wenn du das Konto wechseln möchtest, bestätige den Wechsel.'; return; } throw new Error(); }
            confirmDiscord = false; await loadDiscord();
        } catch { error = 'Das Discord-Konto konnte nicht verknüpft werden.'; }
        finally { busy = null; }
    }
    async function unlink(provider: 'steam' | 'discord') {
        busy = provider; error = null;
        try {
            const result = provider === 'steam' ? await api.steam.settings.delete() : await api.discord.settings.delete();
            if (result.error) throw new Error();
            if (provider === 'steam') await loadSteam(); else await loadDiscord();
        } catch { error = 'Die Verknüpfung konnte nicht aufgehoben werden.'; }
        finally { busy = null; }
    }
    onMount(() => {
        void loadSteam(); void loadDiscord();
        const steamEvent = gateway.onEvent('steam.settings.changed', event => { if (event.entityId === 'steam-settings') void loadSteam(); });
        const discordEvent = gateway.onEvent('discord.settings.changed', event => { if (event.entityId === 'discord-settings') void loadDiscord(); });
        const reconnect = gateway.onConnected(() => { void loadSteam(); void loadDiscord(); });
        return () => { steamEvent(); discordEvent(); reconnect(); };
    });
</script>

<section class="flex flex-col gap-4" aria-labelledby="external-activity-heading">
    <div><h2 id="external-activity-heading" class="text-lg font-semibold">Steam und Discord</h2><p class="mt-1 text-sm text-surface-contrast-400-800">Verknüpfte Konten werden für die Erfassung deiner Spiel- und Sprachaktivität verwendet. Gespeicherte Daten bleiben nach dem Trennen erhalten.</p></div>
    <form class="flex flex-col gap-3 rounded-xl border border-surface-300-700/50 p-3" onsubmit={saveSteam}>
        <label for="steam-identifier" class="flex flex-col gap-1 text-sm"><span class="font-medium">Steam-ID oder benutzerdefinierter Profilname</span><input id="steam-identifier" class="input w-full" bind:value={steamId} oninput={() => { confirmSteam = false; }} autocomplete="off" required /></label>
        <div class="flex flex-wrap justify-end gap-2">{#if steam?.connected}<Button type="button" variant="outlined-error" disabled={busy !== null} onclick={() => void unlink('steam')}>Steam trennen</Button>{/if}<Button type="submit" disabled={busy !== null || !steamId.trim()}>{confirmSteam ? 'Steam-Konto wechseln' : 'Steam verbinden'}</Button></div>
    </form>
    <form class="flex flex-col gap-3 rounded-xl border border-surface-300-700/50 p-3" onsubmit={saveDiscord}>
        <label for="discord-id" class="flex flex-col gap-1 text-sm"><span class="font-medium">Discord-Benutzer-ID</span><input id="discord-id" class="input w-full" bind:value={discordId} oninput={() => { confirmDiscord = false; }} autocomplete="off" required /></label>
        <div class="flex flex-wrap justify-end gap-2">{#if discord?.connected}<Button type="button" variant="outlined-error" disabled={busy !== null} onclick={() => void unlink('discord')}>Discord trennen</Button>{/if}<Button type="submit" disabled={busy !== null || !discordId.trim()}>{confirmDiscord ? 'Discord-Konto wechseln' : 'Discord verbinden'}</Button></div>
    </form>
    {#if error}<p class="text-sm text-error-700-300" role="alert">{error}</p>{/if}
</section>
