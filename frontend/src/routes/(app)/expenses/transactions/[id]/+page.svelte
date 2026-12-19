<script lang="ts">
    import { ArrowLeftIcon } from '@lucide/svelte';
    import { onMount } from 'svelte';
    import { page } from '$app/state';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import Button from '$lib/components/Button.svelte';
    import InlineText from '$lib/components/InlineText.svelte';
    import PhotoInspector from '$lib/components/PhotoInspector.svelte';
    import ProfilePicture from '$lib/components/ProfilePicture.svelte';
    import Reactions from '$lib/components/Reactions.svelte';
    import { formatEuro } from '$lib/components/expenses/money';
    import { categoryLabel } from '$lib/components/expenses/categories';
    import type { Transaction, Person } from '$lib/components/expenses/types';

    const gateway = getGatewayManager();
    let transaction = $state<Transaction | null>(null);
    let users = $state<Person[]>([]);
    let loading = $state(true);
    let error = $state('');
    let reactionCount = $state(0);
    let reactionEmoji = $state<string | null>(null);
    let reactionRequestId = 0;
    let requestId = 0;
    const personFor = (id: string) => users.find((user) => user.id === id);
    async function refreshReactions() {
        const id = page.params.id;
        if (!id) return;
        const sequence = ++reactionRequestId;
        try {
            const response = await api.reactions.targets({ targetType: 'expenses.transaction' })({ targetId: id }).get();
            if (sequence !== reactionRequestId || response.error || !response.data) return;
            reactionCount = response.data.count;
            reactionEmoji = response.data.items[0]?.emoji ?? null;
        } catch { /* The shared reaction control allows another attempt. */ }
    }
    async function refresh() {
        const sequence = ++requestId;
        try {
            const id = page.params.id;
            if (!id) throw new Error();
            const [detail, overview] = await Promise.all([api.expenses.transactions({ id }).get(), api.expenses.overview.get()]);
            if (sequence !== requestId) return;
            if (detail.error?.status === 404) { transaction = null; error = 'Diese Transaktion wurde gelöscht oder nicht gefunden.'; return; }
            if (detail.error || !detail.data || overview.error || !overview.data) throw new Error();
            transaction = detail.data; users = overview.data.users; error = '';
        } catch { if (sequence === requestId) error = 'Die Transaktion konnte nicht geladen werden.'; }
        finally { if (sequence === requestId) loading = false; }
    }
    onMount(() => {
        void refresh();
        void refreshReactions();
        const off = gateway.onEvent('expenses.changed', (event) => { if (event.entityId === 'expenses') void refresh(); });
        const reactionOff = gateway.onEvent('reaction.changed', (event) => {
            if (event.entityId === `expenses.transaction:${encodeURIComponent(page.params.id ?? '')}`) void refreshReactions();
        });
        const connected = gateway.onConnected(() => { void refresh(); void refreshReactions(); });
        return () => { off(); reactionOff(); connected(); requestId++; reactionRequestId++; };
    });
</script>

<svelte:head><title>Transaktion – Gnaghome</title></svelte:head>
<div class="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:px-6">
    <a href="/expenses" class="text-sm text-primary-700-300 hover:underline"><ArrowLeftIcon class="inline h-4 w-4" aria-hidden="true" /> Zurück zu Ausgaben</a>
    {#if loading}<p role="status">Transaktion wird geladen …</p>
    {:else if transaction}
        {const payer = $derived(personFor(transaction.payerUserId))}
        {const creator = $derived(transaction.createdByUserId ? personFor(transaction.createdByUserId) : undefined)}
        <header class="flex flex-wrap items-start justify-between gap-4"><div><h1 class="text-2xl font-bold"><InlineText text={transaction.title} /></h1><p class="mt-1 text-sm text-surface-600-400">{transaction.kind === 'EXPENSE' ? 'Ausgabe' : transaction.kind === 'INCOME' ? 'Einnahme' : 'Überweisung'} · {new Intl.DateTimeFormat('de-DE', { dateStyle: 'long' }).format(new Date(transaction.occurredAt))}</p></div><Button variant="outlined" href={`/expenses/transactions/${encodeURIComponent(transaction.id)}/edit`}>Bearbeiten</Button></header>
        <section class="space-y-4 rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30 p-5">
            <p class="text-3xl font-bold">{formatEuro(transaction.amountCents)}</p>
            <div class="flex flex-wrap items-center gap-2">
                <span>{transaction.kind === 'INCOME' ? 'Erhalten von' : transaction.kind === 'TRANSFER' ? 'Gesendet von' : 'Bezahlt von'}</span>
                <ProfilePicture userId={payer?.id} image={payer?.image} name={payer?.name ?? 'Unbekannt'} size="h-8 w-8 text-sm" />
                <a href={`/expenses/users/${encodeURIComponent(transaction.payerUserId)}`} class="text-primary-700-300 hover:underline">{payer?.name ?? 'Unbekannt'}</a>
            </div>
            <p class="text-sm text-surface-600-400">Kategorie: {categoryLabel(transaction.category)}</p>
            <h2 class="font-semibold">{transaction.kind === 'TRANSFER' ? 'Empfänger' : 'Beteiligte Personen'}</h2>
            <ul class="divide-y divide-surface-300-700/40">
                {#each transaction.allocations as allocation (allocation.userId)}
                    {const person = $derived(personFor(allocation.userId))}
                    <li class="flex items-center justify-between gap-4 py-2">
                        <div class="flex min-w-0 items-center gap-2">
                            <ProfilePicture userId={person?.id} image={person?.image} name={person?.name ?? 'Unbekannt'} size="h-8 w-8 text-sm" />
                            <a href={`/expenses/users/${encodeURIComponent(allocation.userId)}`} class="min-w-0 truncate text-primary-700-300 hover:underline">{person?.name ?? 'Unbekannt'}</a>
                        </div>
                        <span class="shrink-0">{formatEuro(allocation.amountCents)}</span>
                    </li>
                {/each}
            </ul>
            {#if transaction.note}<div><h2 class="font-semibold">Notiz</h2><p class="mt-1 whitespace-pre-wrap"><InlineText text={transaction.note} /></p></div>{/if}
            {#if transaction.attachments.length}<div><h2 class="font-semibold">Fotos</h2><div class="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">{#each transaction.attachments as photo, index (photo.id)}<PhotoInspector src={photo.url} alt="Transaktionsfoto" images={transaction.attachments.map((attachment) => ({ src: attachment.url, alt: 'Transaktionsfoto' }))} {index} />{/each}</div></div>{/if}
            {#if transaction.createdByUserId}
                <div class="flex flex-wrap items-center gap-2 text-sm text-surface-600-400">
                    <span>Erstellt von</span>
                    <ProfilePicture userId={creator?.id} image={creator?.image} name={creator?.name ?? 'Unbekannt'} size="h-8 w-8 text-sm" />
                    <a href={`/expenses/users/${encodeURIComponent(transaction.createdByUserId)}`} class="text-primary-700-300 hover:underline">{creator?.name ?? 'Unbekannt'}</a>
                </div>
            {/if}
            <Reactions targetType="expenses.transaction" targetId={transaction.id} count={reactionCount} {reactionEmoji} onReactionsChange={(count, emoji) => { reactionCount = count; reactionEmoji = emoji; }} />
        </section>
    {/if}
    {#if error}<p role="alert" class="text-error-700-300">{error}</p>{/if}
</div>