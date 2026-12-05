<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';

    type AniListSettings = { connected: boolean; username: string | null; anilistUserId: number | null; siteUrl: string | null };

    const gateway = getGatewayManager();
    let settings = $state<AniListSettings>({ connected: false, username: null, anilistUserId: null, siteUrl: null });
    let username = $state('');
    let loading = $state(true);
    let saving = $state(false);
    let confirmSwitch = $state(false);
    let errorMessage = $state<string | null>(null);
    let successMessage = $state<string | null>(null);

    function getErrorMessage(response: unknown, fallback: string): string {
        const error = typeof response === 'object' && response !== null ? Reflect.get(response, 'error') : null;
        const value = typeof error === 'object' && error !== null ? Reflect.get(error, 'value') : null;
        const body = typeof value === 'object' && value !== null ? Reflect.get(value, 'error') : null;
        const message = typeof body === 'object' && body !== null ? Reflect.get(body, 'message') : null;
        return typeof message === 'string' ? message : fallback;
    }

    async function loadSettings() {
        try {
            const response = await api.anilist.settings.get();
            if (response.error || !response.data) throw new Error('Einstellungen konnten nicht geladen werden.');
            settings = response.data;
            username = response.data.username ?? '';
            errorMessage = null;
        } catch {
            errorMessage = 'Die AniList-Verknüpfung konnte nicht geladen werden.';
        } finally {
            loading = false;
        }
    }

    async function linkAccount(event: SubmitEvent) {
        event.preventDefault();
        if (saving) return;
        saving = true;
        errorMessage = null;
        successMessage = null;
        try {
            const response = await api.anilist.settings.put({ username: username.trim(), confirmSwitch });
            if (response.error || !response.data) {
                const message = getErrorMessage(response, 'Das AniList-Konto konnte nicht verknüpft werden.');
                if (response.error?.status === 409) confirmSwitch = true;
                else throw new Error(message);
                errorMessage = message;
                return;
            }
            settings = response.data;
            username = response.data.username ?? '';
            confirmSwitch = false;
            successMessage = 'Dein AniList-Konto wurde verknüpft.';
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Das AniList-Konto konnte nicht verknüpft werden.';
        } finally {
            saving = false;
        }
    }

    async function unlinkAccount() {
        if (saving) return;
        saving = true;
        errorMessage = null;
        successMessage = null;
        try {
            const response = await api.anilist.settings.delete();
            if (response.error) throw new Error(getErrorMessage(response, 'Die AniList-Verknüpfung konnte nicht aufgehoben werden.'));
            settings = { connected: false, username: null, anilistUserId: null, siteUrl: null };
            username = '';
            confirmSwitch = false;
            successMessage = 'Die AniList-Verknüpfung wurde aufgehoben. Gespeicherte Daten werden nach 90 Tagen automatisch entfernt.';
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Die AniList-Verknüpfung konnte nicht aufgehoben werden.';
        } finally {
            saving = false;
        }
    }

    onMount(() => {
        void loadSettings();
        const unsubscribeSettings = gateway.onEvent('anilist.settings.changed', (event) => {
            if (event.entityId === 'anilist-settings') void loadSettings();
        });
        const unsubscribeConnected = gateway.onConnected(() => void loadSettings());
        return () => {
            unsubscribeSettings();
            unsubscribeConnected();
        };
    });
</script>

<section aria-labelledby="anilist-integration-heading" class="flex flex-col gap-4">
    <div>
        <h2 id="anilist-integration-heading" class="text-lg font-semibold">AniList</h2>
        <p class="mt-1 text-sm text-surface-contrast-400-800">Verknüpfe deinen AniList-Benutzernamen, um deine Listen-Aktivitäten im Feed und deine Statistiken auf deinem Profil zu zeigen.</p>
    </div>

    {#if loading}
        <p class="text-sm text-surface-contrast-400-800" role="status">AniList-Verknüpfung wird geladen …</p>
    {:else}
        {#if settings.connected}
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-300-700/50 p-3">
                <div class="min-w-0">
                    <p class="font-medium">Verknüpft mit {settings.username}</p>
                    <p class="text-xs text-surface-contrast-400-800">AniList-ID: {settings.anilistUserId}</p>
                </div>
                <Button type="button" variant="outlined-error" disabled={saving} onclick={() => void unlinkAccount()}>Verknüpfung aufheben</Button>
            </div>
        {/if}
        <form class="flex flex-col gap-3 rounded-xl border border-surface-300-700/50 p-3" onsubmit={linkAccount}>
            <label for="anilist-username" class="flex flex-col gap-1 text-sm">
                <span class="font-medium">AniList-Benutzername</span>
                <input id="anilist-username" class="input w-full" bind:value={username} maxlength="64" autocomplete="off" required />
            </label>
            {#if confirmSwitch}
                <p class="rounded-lg bg-warning-100-900 p-3 text-sm text-warning-800-200" role="alert">Das ist ein anderes AniList-Konto. Wenn du fortfährst, wird das neue Konto verknüpft. Die bisherigen gespeicherten Daten bleiben bis zum Ablauf der 90-Tage-Aufbewahrung erhalten, werden aber nicht mehr angezeigt.</p>
            {/if}
            <div class="flex justify-end">
                <Button type="submit" disabled={saving || !username.trim()}>{saving ? 'Wird gespeichert …' : confirmSwitch ? 'Konto wechseln' : settings.connected ? 'Benutzernamen aktualisieren' : 'AniList verbinden'}</Button>
            </div>
        </form>
        {#if errorMessage}<p class="text-sm text-error-700-300" role="alert">{errorMessage}</p>{/if}
        {#if successMessage}<p class="text-sm text-success-700-300" role="status">{successMessage}</p>{/if}
        <p class="text-xs text-surface-contrast-400-800">Beim Trennen werden gespeicherte AniList-Aktivitäten und Statistiken nicht sofort gelöscht; sie laufen spätestens nach 90 Tagen aus.</p>
    {/if}
</section>