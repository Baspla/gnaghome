<script lang="ts">
    import { onMount } from 'svelte';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import { profileBalance } from './profile-balance';

    type Props = { userId: string };

    let { userId }: Props = $props();
    let balanceCents = $state<number | null>(null);
    let loading = $state(true);
    let errorMessage = $state<string | null>(null);
    let requestId = 0;
    const gateway = getGatewayManager();
    const balance = $derived(balanceCents === null ? null : profileBalance(balanceCents));

    async function loadStats() {
        const request = ++requestId;
        try {
            const response = await api.expenses.users({ id: userId }).get();
            if (request !== requestId) return;
            if (response.error || !response.data) throw new Error('load failed');
            balanceCents = response.data.balanceCents;
            errorMessage = null;
        } catch {
            if (request === requestId) errorMessage = 'Ausgaben-Statistik konnte nicht geladen werden.';
        } finally {
            if (request === requestId) loading = false;
        }
    }

    onMount(() => {
        const unsubscribeExpenses = gateway.onEvent('expenses.changed', (event) => {
            if (event.entityId === 'expenses') void loadStats();
        });
        const unsubscribeConnected = gateway.onConnected(() => void loadStats());
        void loadStats();
        return () => {
            unsubscribeExpenses();
            unsubscribeConnected();
            requestId++;
        };
    });
</script>

<section class="w-full rounded-2xl border border-surface-300-700/60 bg-surface-100-900/30 p-4 text-left" aria-labelledby="expenses-profile-stats-heading">
    <div class="flex items-center justify-between gap-3">
        <h2 id="expenses-profile-stats-heading" class="text-sm font-semibold uppercase tracking-wide text-surface-600-400">Ausgaben</h2>
        <a href={`/expenses/users/${encodeURIComponent(userId)}`} class="text-sm font-semibold text-primary-700-300 underline-offset-2 hover:underline">
            Transaktionen ansehen
        </a>
    </div>

    {#if loading}
        <p class="mt-3 text-sm text-surface-600-400" role="status">Statistik wird geladen …</p>
    {:else if errorMessage}
        <p class="mt-3 text-sm text-error-700-300" role="alert">{errorMessage}</p>
    {:else if balance}
        <dl class="mt-3">
            <dt class="text-xs text-surface-600-400">Aktueller Saldo · {balance.label}</dt>
            <dd class="text-lg font-bold {balance.colorClass}">{balance.amount}</dd>
        </dl>
    {/if}
</section>