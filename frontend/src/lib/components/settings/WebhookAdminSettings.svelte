<script lang="ts">
    import { onMount } from 'svelte';
    import RefreshCw from '@lucide/svelte/icons/refresh-cw';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';

    type Webhook = {
        id: string;
        appId: string;
        label: string;
        description: string;
        configured: boolean;
        lastTriggeredAt: string | null;
    };

    const gateway = getGatewayManager();
    const appLabels: Record<string, string> = { crewnow: 'CrewNow', anilist: 'AniList' };
    const dateTime = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    let webhooks = $state<Webhook[]>([]);
    let drafts = $state<Record<string, string>>({});
    let loading = $state(true);
    let busyId = $state<string | null>(null);
    let errorMessage = $state<string | null>(null);
    let successMessage = $state<string | null>(null);

    function apiErrorMessage(response: unknown, fallback: string): string | null {
        const requestError: unknown = typeof response === 'object' && response !== null
            ? Reflect.get(response, 'error')
            : undefined;
        if (requestError === undefined || requestError === null) return null;
        const errorValue: unknown = typeof requestError === 'object' && requestError !== null
            ? Reflect.get(requestError, 'value')
            : undefined;
        const errorBody: unknown = typeof errorValue === 'object' && errorValue !== null
            ? Reflect.get(errorValue, 'error')
            : undefined;
        const message: unknown = typeof errorBody === 'object' && errorBody !== null
            ? Reflect.get(errorBody, 'message')
            : undefined;
        return typeof message === 'string' ? message : fallback;
    }

    async function load() {
        loading = true;
        errorMessage = null;
        try {
            const response = await api.admin.webhooks.get();
            const message = apiErrorMessage(response, 'Webhook-Einstellungen konnten nicht geladen werden.');
            if (message) throw new Error(message);
            webhooks = response.data?.items as Webhook[] ?? [];
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Webhook-Einstellungen konnten nicht geladen werden.';
        } finally {
            loading = false;
        }
    }

    async function save(webhook: Webhook) {
        const url = drafts[webhook.id]?.trim() ?? '';
        if (!url || busyId) return;
        busyId = webhook.id;
        errorMessage = null;
        successMessage = null;
        try {
            const response = await api.admin.webhooks({ webhookId: webhook.id }).put({ url });
            const message = apiErrorMessage(response, 'Webhook konnte nicht gespeichert werden.');
            if (message) throw new Error(message);
            drafts[webhook.id] = '';
            successMessage = `${webhook.label} wurde gespeichert.`;
            await load();
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Webhook konnte nicht gespeichert werden.';
        } finally {
            busyId = null;
        }
    }

    async function clear(webhook: Webhook) {
        if (busyId) return;
        busyId = webhook.id;
        errorMessage = null;
        successMessage = null;
        try {
            const response = await api.admin.webhooks({ webhookId: webhook.id }).put({ url: null });
            const message = apiErrorMessage(response, 'Webhook konnte nicht entfernt werden.');
            if (message) throw new Error(message);
            drafts[webhook.id] = '';
            successMessage = `${webhook.label} wurde entfernt.`;
            await load();
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Webhook konnte nicht entfernt werden.';
        } finally {
            busyId = null;
        }
    }

    function formatDate(value: string | null): string {
        if (!value) return 'Noch nie';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? 'Unbekannt' : dateTime.format(date);
    }

    onMount(() => {
        const unsubscribeEvent = gateway.onEvent('webhooks.changed', (event) => {
            if (event.entityId === 'webhooks') void load();
        });
        const unsubscribeConnected = gateway.onConnected(() => void load());
        void load();
        return () => {
            unsubscribeEvent();
            unsubscribeConnected();
        };
    });
</script>

<section aria-labelledby="webhook-admin-heading" class="flex flex-col gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
            <h2 id="webhook-admin-heading" class="text-lg font-semibold">Discord-Webhooks</h2>
            <p class="mt-1 text-sm text-surface-contrast-400-800">Hinterlege optionale Discord-Webhook-URLs für die einzelnen Apps. Gespeicherte URLs werden aus Sicherheitsgründen nicht erneut angezeigt.</p>
        </div>
        <Button type="button" variant="outlined" disabled={loading} onclick={() => void load()}>
            <RefreshCw class="h-4 w-4" />
            Aktualisieren
        </Button>
    </div>

    {#if loading}
        <p class="text-sm text-surface-contrast-400-800" role="status">Webhooks werden geladen …</p>
    {:else}
        {#each webhooks as webhook (webhook.id)}
            <form class="flex flex-col gap-3 rounded-xl border border-surface-300-700/50 p-4" onsubmit={(event) => { event.preventDefault(); void save(webhook); }}>
                <div>
                    <p class="text-xs font-semibold uppercase tracking-wide text-surface-contrast-400-800">{appLabels[webhook.appId] ?? webhook.appId}</p>
                    <h3 class="mt-1 font-semibold">{webhook.label}</h3>
                    <p class="mt-1 text-sm text-surface-contrast-400-800">{webhook.description}</p>
                </div>
                <label class="flex flex-col gap-1 text-sm">
                    <span class="font-medium">Discord-Webhook-URL</span>
                    <input
                        class="input w-full"
                        type="url"
                        autocomplete="off"
                        maxlength="2048"
                        placeholder={webhook.configured ? 'URL gespeichert – neue URL eingeben zum Ersetzen' : 'https://discord.com/api/webhooks/…'}
                        bind:value={drafts[webhook.id]}
                        disabled={busyId !== null}
                    />
                    <span class="text-xs text-surface-contrast-400-800">Status: {webhook.configured ? 'Konfiguriert' : 'Nicht konfiguriert'} · Zuletzt ausgelöst: {formatDate(webhook.lastTriggeredAt)}</span>
                </label>
                <div class="flex flex-wrap justify-end gap-2">
                    {#if webhook.configured}
                        <Button type="button" variant="outlined-error" disabled={busyId !== null} onclick={() => void clear(webhook)}>
                            {busyId === webhook.id ? 'Wird gespeichert …' : 'Webhook entfernen'}
                        </Button>
                    {/if}
                    <Button type="submit" disabled={busyId !== null || !(drafts[webhook.id]?.trim())}>
                        {busyId === webhook.id ? 'Wird gespeichert …' : 'Webhook speichern'}
                    </Button>
                </div>
            </form>
        {/each}
    {/if}

    {#if errorMessage}<p class="text-sm text-error-700-300" role="alert">{errorMessage}</p>{/if}
    {#if successMessage}<p class="text-sm text-success-700-300" role="status">{successMessage}</p>{/if}
</section>