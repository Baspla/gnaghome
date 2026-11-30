<script lang="ts">
    import { ArrowLeftIcon } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { page } from '$app/state';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import Button from '$lib/components/Button.svelte';
    import InlineText from '$lib/components/InlineText.svelte';
    import { formatEuro } from '$lib/components/expenses/money';
    import type { ExpenseService } from '../../../../../../backend/src/apps/expenses/service';
    type Entry = Extract<Awaited<ReturnType<ExpenseService['getHistory']>>, { ok: true }>['value'][number];
    const gateway = getGatewayManager();
    let entries = $state<Entry[]>([]);
    let names = $state<Record<string, string>>({});
    let error = $state('');
    let loading = $state(true);
    let pending = $state<string | null>(null);
    let busy = $state(false);
    let requestId = 0;
    function formatAllocationDiff(cents: number) { return cents > 0 ? `+${formatEuro(cents)}` : `−${formatEuro(Math.abs(cents))}`; }
    async function refresh() {
        const id = ++requestId;
        try {
            const [history, overview] = await Promise.all([api.expenses.history.get(), api.expenses.overview.get()]);
            if (id !== requestId) return;
            if (history.error || overview.error || !history.data || !overview.data) throw new Error();
            entries = history.data; names = Object.fromEntries(overview.data.users.map((user) => [user.id, user.name])); error = '';
        } catch { if (id === requestId) error = 'Der Verlauf konnte nicht geladen werden.'; }
        finally { if (id === requestId) loading = false; }
    }
    async function remove(id: string) {
        busy = true;
        try { const result = await api.expenses.history({ id }).delete(); if (result.error) throw new Error(); pending = null; await refresh(); }
        catch { error = 'Der Verlaufseintrag konnte nicht gelöscht werden.'; }
        finally { busy = false; }
    }
    onMount(() => { void refresh(); const off = gateway.onEvent('expenses.changed', (event) => { if (event.entityId === 'expenses') void refresh(); }); const connected = gateway.onConnected(() => void refresh()); return () => { off(); connected(); requestId++; }; });
</script>
<svelte:head><title>Änderungsverlauf – Gnaghome</title></svelte:head>
<div class="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-5 px-4 py-8 sm:px-6"><header><a href="/expenses" class="text-sm text-primary-700-300 hover:underline"><ArrowLeftIcon class="inline h-4 w-4" aria-hidden="true" /> Zurück zu Ausgaben</a><h1 class="mt-3 text-2xl font-bold">Änderungsverlauf</h1><p class="text-sm text-surface-600-400">Alle Änderungen an Transaktionen.</p></header>
{#if error}<p role="alert" class="text-error-700-300">{error}</p>{/if}
{#if loading}
    <p role="status">Verlauf wird geladen …</p>
{:else if !entries.length}
    <p class="text-surface-600-400">Noch keine Änderungen.</p>
{:else}
    <ul class="divide-y divide-surface-300-700/40 overflow-hidden rounded-2xl border border-surface-300-700/40">
        {#each entries as entry (entry.id)}
            <li class="space-y-2 p-4">
                <p class="font-semibold"><InlineText text={entry.after?.title ?? entry.before?.title ?? 'Transaktion'} /> · {entry.action === 'CREATED' ? 'erstellt' : entry.action === 'UPDATED' ? 'bearbeitet' : 'gelöscht'}</p>
                <p class="text-sm text-surface-600-400">{entry.actorUserId ? names[entry.actorUserId] ?? 'Unbekannt' : 'Unbekannt'} · {new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.occurredAt))}</p>
                {#if entry.before}<p class="text-sm">Vorher: <InlineText text={entry.before.title} /> · {formatEuro(entry.before.amountCents)}</p>{/if}
                {#if entry.after}
                    <p class="text-sm">Nachher: <InlineText text={entry.after.title} /> · {formatEuro(entry.after.amountCents)}</p>
                    {#if entry.after.allocationDiffs?.length}
                        <div class="text-sm">
                            <p class="font-medium">Aufteilung geändert:</p>
                            <ul class="ml-4 list-disc">
                                {#each entry.after.allocationDiffs as diff (diff.userId)}
                                    <li>{names[diff.userId] ?? 'Unbekannt'}: {formatAllocationDiff(diff.amountCents)}</li>
                                {/each}
                            </ul>
                        </div>
                    {/if}
                {/if}
                {#if page.data.user?.isAdmin}
                    {#if pending === entry.id}
                        <div class="flex flex-wrap gap-2"><span>Verlaufseintrag endgültig löschen?</span><Button variant="outlined" disabled={busy} onclick={() => pending = null}>Abbrechen</Button><Button variant="error" disabled={busy} onclick={() => remove(entry.id)}>Löschen</Button></div>
                    {:else}
                        <Button variant="outlined-error" onclick={() => pending = entry.id}>Verlaufseintrag löschen</Button>
                    {/if}
                {/if}
            </li>
        {/each}
    </ul>
{/if}</div>