<script lang="ts">
    import { ArrowLeftIcon, ReceiptText, Scale } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { page } from '$app/state';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import Username from '$lib/components/Username.svelte';
    import InlineText from '$lib/components/InlineText.svelte';
    import ProfilePicture from '$lib/components/ProfilePicture.svelte';
    import { formatEuro } from '$lib/components/expenses/money';
    import type { ExpenseService } from '../../../../../../../backend/src/apps/expenses/service';
    type UserPage = Extract<Awaited<ReturnType<ExpenseService['getUserPage']>>, { ok: true }>['value'];
    const gateway = getGatewayManager();
    let data = $state<UserPage | null>(null);
    let loading = $state(true);
    let error = $state('');
    let requestId = 0;
    async function refresh() {
        const request = ++requestId;
        try { const id = page.params.id; if (!id) throw new Error(); const result = await api.expenses.users({ id }).get(); if (request !== requestId) return; if (result.error || !result.data) throw new Error(); data = result.data; error = ''; }
        catch { if (request === requestId) error = 'Die Person konnte nicht geladen werden.'; }
        finally { if (request === requestId) loading = false; }
    }
    onMount(() => { void refresh(); const off = gateway.onEvent('expenses.changed', (event) => { if (event.entityId === 'expenses') void refresh(); }); const connected = gateway.onConnected(() => void refresh()); return () => { off(); connected(); requestId++; }; });
</script>
<svelte:head><title>Ausgaben pro Person – Gnaghome</title></svelte:head>
<div class="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
    <a href="/expenses" class="text-sm text-primary-700-300 hover:underline"><ArrowLeftIcon class="inline h-4 w-4" aria-hidden="true" /> Zurück zu Ausgaben</a>
    {#if loading}
        <p role="status">Daten werden geladen …</p>
    {:else if data}
        <header class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30 shadow-sm">
            <div class="flex items-center gap-4 p-5 sm:p-6">
                <ProfilePicture userId={data.user.id} name={data.user.name} image={data.user.image} size="h-16 w-16 text-xl" />
                <div class="min-w-0">
                    <p class="text-sm text-surface-600-400">Ausgaben pro Person</p>
                    <h1 class="mt-1 break-words text-2xl font-bold text-surface-950-50">
                        <Username userId={data.user.id} name={data.user.name} image={data.user.image} class="text-surface-950-50" />
                    </h1>
                </div>
            </div>
            <div class="flex items-center gap-4 border-t border-surface-300-700/40 px-5 py-4 sm:px-6">
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-100-900 text-primary-900-100">
                    <Scale class="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                    <p class="text-sm text-surface-600-400">Aktueller Saldo</p>
                    <p class="mt-0.5 text-xl font-bold {data.balanceCents > 0 ? 'text-success-700-300' : data.balanceCents < 0 ? 'text-error-700-300' : 'text-surface-950-50'}">
                        {data.balanceCents > 0 ? 'Erhält' : data.balanceCents < 0 ? 'Schuldet' : 'Ausgeglichen'} · {formatEuro(Math.abs(data.balanceCents))}
                    </p>
                </div>
            </div>
        </header>

        <section class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30" aria-labelledby="transactions-heading">
            <div class="flex items-center gap-2 border-b border-surface-300-700/40 px-5 py-4">
                <ReceiptText class="h-5 w-5 text-primary-700-300" aria-hidden="true" />
                <h2 id="transactions-heading" class="font-semibold">Beteiligte Transaktionen</h2>
            </div>
            {#if !data.transactions.length}
                <p class="px-5 py-6 text-sm text-surface-600-400">Noch keine Transaktionen.</p>
            {:else}
                <ul class="divide-y divide-surface-300-700/40">
                    {#each data.transactions as transaction (transaction.id)}
                        <li class="flex items-center justify-between gap-3 px-5 py-4">
                            <div class="min-w-0">
                                <a class="break-words font-semibold text-primary-700-300 hover:underline" href={`/expenses/transactions/${encodeURIComponent(transaction.id)}`}><InlineText text={transaction.title} /></a>
                                <p class="mt-1 text-sm text-surface-600-400">{transaction.kind === 'EXPENSE' ? 'Ausgabe' : transaction.kind === 'INCOME' ? 'Einnahme' : 'Überweisung'}</p>
                            </div>
                            <span class="shrink-0 font-semibold text-surface-950-50">{formatEuro(transaction.amountCents)}</span>
                        </li>
                    {/each}
                </ul>
            {/if}
        </section>
    {/if}
    {#if error}<p role="alert" class="text-error-700-300">{error}</p>{/if}
</div>