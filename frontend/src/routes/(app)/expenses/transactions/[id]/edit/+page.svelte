<script lang="ts">
    import { ArrowLeftIcon } from '@lucide/svelte';
    import { page } from '$app/state';
    import TransactionEditor from '$lib/components/expenses/TransactionEditor.svelte';
</script>
<svelte:head><title>Transaktion bearbeiten – Gnaghome</title></svelte:head>
<div class="mx-auto flex min-h-full w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:px-6"><header><a href="/expenses" class="text-sm text-primary-700-300 hover:underline"><ArrowLeftIcon class="inline h-4 w-4" aria-hidden="true" /> Zurück zu Ausgaben</a><h1 class="mt-3 text-2xl font-bold">Transaktion bearbeiten</h1></header><TransactionEditor transactionId={page.params.id} /></div>