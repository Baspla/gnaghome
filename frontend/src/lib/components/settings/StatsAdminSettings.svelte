<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import Button from '$lib/components/Button.svelte';

    const gateway = getGatewayManager();
    let dirty = $state(false);
    let days = $state(30);
    let loading = $state(true);
    let saving = $state(false);
    let message = $state('');
    let error = $state('');

    async function load() {
        if (dirty || saving) return;
        try {
            const response = await api.stats.settings.get();
            if (response.error || !response.data) throw new Error();
            if (!dirty && !saving) days = response.data.timelineDays;
            error = ''; 
        } catch { error = 'Die Einstellungen konnten nicht geladen werden.'; }
        finally { loading = false; }
    }

    onMount(() => {
        void load();
        const unsubscribe = gateway.onEvent('stats.settings.changed', event => { if (event.entityId === 'stats-settings') void load(); });
        const reconnect = gateway.onConnected(() => void load());
        return () => { unsubscribe(); reconnect(); };
    });

    async function save(event: SubmitEvent) {
        event.preventDefault();
        if (!Number.isInteger(days) || days < 0 || days > 3650) {
            error = 'Bitte eine ganze Zahl zwischen 0 und 3650 eingeben.';
            return;
        }
        saving = true;
        error = '';
        message = '';
        try {
            const response = await api.stats.admin.settings.put({ timelineDays: days });
            if (response.error) throw new Error();
            dirty = false;
            message = 'Einstellungen gespeichert.';
        } catch { error = 'Die Einstellungen konnten nicht gespeichert werden.'; }
        finally { saving = false; }
    }
</script>

<section class="flex flex-col gap-4" aria-labelledby="stats-admin-heading">
    <div>
        <h2 id="stats-admin-heading" class="text-lg font-semibold">Statistiken</h2>
        <p class="text-sm text-surface-contrast-400-800">Zeitraum für den Zeitstrahl festlegen.</p>
    </div>
    <form class="flex flex-col items-start gap-3" onsubmit={save}>
        <label class="flex flex-col gap-1 text-sm">
            <span class="font-medium">Vergangene Tage im Zeitstrahl</span>
            <input class="input w-32" type="number" min="0" max="3650" step="1" bind:value={days} oninput={() => dirty = true} disabled={loading || saving} required />
            <span class="text-surface-contrast-400-800">0 zeigt nur den heutigen Tag. Wochenstatistiken sind nicht begrenzt.</span>
        </label>
        {#if error}<p class="text-sm text-error-700-300" role="alert">{error}</p>{/if}
        {#if message}<p class="text-sm text-success-700-300" role="status">{message}</p>{/if}
        <Button type="submit" class="preset-filled-primary-500" disabled={loading || saving}>{saving ? 'Wird gespeichert …' : 'Speichern'}</Button>
    </form>
</section>
