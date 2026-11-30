<script lang="ts">
    import { onMount } from "svelte";
    import { ArrowRight, History, Plus, Scale, Sparkles } from "@lucide/svelte";
    import { api } from "$lib/api";
    import { getGatewayManager } from "$lib/gateway/gateway-context.svelte";
    import Button from "$lib/components/Button.svelte";
    import InlineText from "$lib/components/InlineText.svelte";
    import PageHeading from "$lib/components/PageHeading.svelte";
    import PhotoInspector from "$lib/components/PhotoInspector.svelte";
    import ProfilePicture from "$lib/components/ProfilePicture.svelte";
    import { formatEuro } from "$lib/components/expenses/money";
    import { participantSummary } from "$lib/components/expenses/participant-summary";
    import type { Overview } from "$lib/components/expenses/types";
    import { setPageTitle } from "$lib/utils";

    setPageTitle("Ausgaben");
    const gateway = getGatewayManager();
    let overview = $state<Overview | null>(null);
    let loading = $state(true);
    let error = $state("");
    let requestId = 0;
    const nameFor = (id: string) =>
        overview?.users.find((user) => user.id === id)?.name ?? "Unbekannt";
    async function refresh() {
        const id = ++requestId;
        try {
            const response = await api.expenses.overview.get();
            if (id !== requestId) return;
            if (response.error || !response.data) throw new Error();
            overview = response.data;
            error = "";
        } catch {
            if (id === requestId)
                error = "Die Ausgaben konnten nicht geladen werden.";
        } finally {
            if (id === requestId) loading = false;
        }
    }
    onMount(() => {
        void refresh();
        const off = gateway.onEvent("expenses.changed", (event) => {
            if (event.entityId === "expenses") void refresh();
        });
        const connected = gateway.onConnected(() => void refresh());
        return () => {
            off();
            connected();
            requestId++;
        };
    });
</script>

<svelte:head
    ><title>Ausgaben – Gnaghome</title><meta
        name="description"
        content="Gemeinsame Ausgaben und Ausgleiche."
    /></svelte:head
>
<div
    class="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6"
>
    <header class="flex flex-wrap items-start justify-between gap-4">
        <PageHeading
            title="Ausgaben"
            subtitle="Gemeinsame Ausgaben, Einnahmen und Ausgleiche im Blick."
        />
        <div class="flex flex-wrap gap-2">
            <Button href="/expenses/history" variant="outlined"
                ><History class="h-4 w-4" aria-hidden="true" /> Verlauf</Button
            ><Button href="/expenses/create"
                ><Plus class="h-4 w-4" aria-hidden="true" /> Neue Transaktion</Button
            >
        </div>
    </header>
    {#if error}<p
            role="alert"
            class="rounded-xl bg-error-100-900 p-3 text-error-800-200"
        >
            {error}
        </p>{/if}
    {#if loading}<p role="status">Ausgaben werden geladen …</p>
    {:else if overview}
        <div class="grid items-start gap-5 lg:grid-cols-2">
            <section
                class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30"
                aria-labelledby="settlements-heading"
            >
                <div class="border-b border-surface-300-700/40 px-5 py-4">
                    <div class="flex items-center gap-2">
                        <Scale
                            class="h-5 w-5 text-primary-700-300"
                            aria-hidden="true"
                        />
                        <h2 id="settlements-heading" class="font-semibold">
                            Vorgeschlagener Ausgleich
                        </h2>
                    </div>
                    <p class="mt-1 text-sm text-surface-600-400">
                        Wenige Zahlungen, auf ganze Euro gerundet.
                    </p>
                </div>
                {#if overview.settlementError}<p
                        class="p-5 text-sm text-error-700-300"
                    >
                        {overview.settlementError}
                    </p>{:else if !overview.settlement?.transfers.length}<p
                        class="p-5 text-sm text-surface-600-400"
                    >
                        Keine Zahlungen vorgeschlagen.
                    </p>{:else}<ul class="divide-y divide-surface-300-700/40">
                        {#each overview.settlement.transfers as suggestion (`${suggestion.fromUserId}-${suggestion.toUserId}`)}<li
                                class="flex items-center justify-between gap-3 px-5 py-4"
                            >
                                <div class="flex items-center gap-2 text-sm">
                                    <a
                                        class="text-primary-700-300 hover:underline"
                                        href={`/expenses/users/${encodeURIComponent(suggestion.fromUserId)}`}
                                        >{nameFor(suggestion.fromUserId)}</a
                                    ><ArrowRight
                                        class="h-4 w-4"
                                        aria-label="zahlt an"
                                    /><a
                                        class="text-primary-700-300 hover:underline"
                                        href={`/expenses/users/${encodeURIComponent(suggestion.toUserId)}`}
                                        >{nameFor(suggestion.toUserId)}</a
                                    >
                                </div>
                                <span class="font-bold text-primary-700-300"
                                    >{formatEuro(suggestion.amountCents, true)}</span
                                >
                            </li>{/each}
                    </ul>{/if}
            </section>
            <section
                class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30"
                aria-labelledby="balances-heading"
            >
                <div class="border-b border-surface-300-700/40 px-5 py-4">
                    <h2 id="balances-heading" class="font-semibold">Übersicht</h2>
                </div>
                {#if overview.balances.length === 0}<p
                        class="p-5 text-sm text-surface-600-400"
                    >
                        Noch keine Salden.
                    </p>{:else}<ul class="divide-y divide-surface-300-700/40">
                        {#each overview.balances as balance (balance.userId)}{@const person = overview.users.find((user) => user.id === balance.userId)}<li
                                class="flex items-center justify-between gap-4 px-5 py-3.5"
                            >
                                <div class="flex min-w-0 items-center gap-3">
                                    <ProfilePicture
                                        userId={person?.id}
                                        image={person?.image}
                                        name={person?.name ?? "Unbekannt"}
                                        size="h-9 w-9"
                                    />
                                    <a
                                        class="font-medium text-primary-700-300 hover:underline"
                                        href={`/expenses/users/${encodeURIComponent(balance.userId)}`}
                                        >{person?.name ?? "Unbekannt"}</a
                                    >
                                </div><span
                                    class="text-sm font-semibold {balance.balanceCents >
                                    0
                                        ? 'text-success-700-300'
                                        : balance.balanceCents < 0
                                          ? 'text-error-700-300'
                                          : 'text-surface-600-400'}"
                                    >{balance.balanceCents > 0
                                        ? "Erhält"
                                        : balance.balanceCents < 0
                                          ? "Schuldet"
                                          : "Ausgeglichen"}
                                    {balance.balanceCents !== 0
                                        ? formatEuro(
                                              Math.abs(balance.balanceCents),
                                          )
                                        : ""}</span
                                >
                            </li>{/each}
                    </ul>{/if}
            </section>
        </div>
        <section
            class="overflow-hidden rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30"
            aria-labelledby="transactions-heading"
        >
            <div class="border-b border-surface-300-700/40 px-5 py-4">
                <h2 id="transactions-heading" class="font-semibold">
                    Transaktionen
                </h2>
            </div>
            {#if !overview.transactions.length}<p
                    class="p-5 text-sm text-surface-600-400"
                >
                    Noch keine Transaktionen.
                </p>{:else}<ul class="divide-y divide-surface-300-700/40">
                    {#each overview.transactions as transaction (transaction.id)}{@const summary =
                            participantSummary(
                                transaction.kind,
                                transaction.allocations,
                            )}
                        <li class="px-5 py-4">
                            <div class="flex flex-wrap justify-between gap-3">
                                <div>
                                    <a
                                        class="font-semibold text-primary-700-300 hover:underline"
                                        href={`/expenses/transactions/${encodeURIComponent(transaction.id)}`}
                                        ><InlineText text={transaction.title} /></a
                                    >
                                    <p
                                        class="mt-1 text-sm text-surface-600-400"
                                    >
                                        {transaction.kind === "EXPENSE"
                                            ? "Bezahlt von"
                                            : transaction.kind === "INCOME"
                                              ? "Erhalten von"
                                              : "Gesendet von"}
                                        <a
                                            class="text-primary-700-300 hover:underline"
                                            href={`/expenses/users/${encodeURIComponent(transaction.payerUserId)}`}
                                            >{nameFor(
                                                transaction.payerUserId,
                                            )}</a
                                        >
                                        {summary.preposition}
                                        {#if transaction.allocations.length === 1}<a
                                                class="text-primary-700-300 hover:underline"
                                                href={`/expenses/users/${encodeURIComponent(transaction.allocations[0]!.userId)}`}
                                                >{nameFor(
                                                    transaction.allocations[0]!
                                                        .userId,
                                                )}</a
                                            >{:else}{summary.recipient}{/if} · {new Intl.DateTimeFormat(
                                            "de-DE",
                                            { dateStyle: "medium" },
                                        ).format(
                                            new Date(transaction.occurredAt),
                                        )}
                                    </p>
                                    <!--{#if transaction.note}<p
                                            class="mt-2 whitespace-pre-wrap text-sm"
                                        >
                                            {transaction.note}
                                        </p>{/if}-->
                                </div>
                                <div class="flex shrink-0 items-center gap-3">
                                    {#if transaction.attachments.length}
                                        <PhotoInspector
                                            src={transaction.attachments[0]!.url}
                                            alt="Transaktionsfoto"
                                            images={transaction.attachments.map((photo) => ({ src: photo.url, alt: "Transaktionsfoto" }))}
                                            thumbnailClass="hidden h-12 w-12 md:block"
                                        />
                                    {/if}
                                    <a
                                        class="font-bold text-surface-950-50 hover:underline"
                                        href={`/expenses/transactions/${encodeURIComponent(transaction.id)}`}
                                        aria-label={`Details zu ${transaction.title}`}
                                        >{formatEuro(transaction.amountCents)}</a
                                    >
                                </div>
                            </div>
                        </li>{/each}
                </ul>{/if}
        </section>
    {/if}
</div>
<Button
    href="/expenses/create"
    aria-label="Neue Transaktion erstellen"
    title="Neue Transaktion erstellen"
    class="fixed bottom-20 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full border-0 p-0 shadow-lg md:bottom-6 md:right-6"
    ><Plus class="h-6 w-6" aria-hidden="true" /></Button
>
