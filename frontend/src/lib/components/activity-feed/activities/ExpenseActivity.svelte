<script lang="ts">
    import InlineText from "$lib/components/InlineText.svelte";
    import Username from "$lib/components/Username.svelte";
    import { formatEuro } from "$lib/components/expenses/money";
    import type { Activity } from "$lib/components/activity-feed/types";

    let { activity }: { activity: Activity } = $props();
    let transactionHref = $derived(
        activity.target?.type === "expenses.transaction" && !activity.targetDeleted
            ? `/expenses/transactions/${encodeURIComponent(activity.target.id)}`
            : null,
    );
    let kind = $derived(
        activity.data.kind === "EXPENSE"
            ? "eine Ausgabe"
            : activity.data.kind === "INCOME"
              ? "eine Einnahme"
              : "eine Überweisung",
    );
</script>

<span>hat {kind} </span>
{#if transactionHref}
    <a href={transactionHref} class="font-semibold text-primary-700-300 hover:underline">
        <InlineText text={activity.data.title ?? "Transaktion"} />
    </a>
{:else}
    <span class="font-semibold"><InlineText text={activity.data.title ?? "Transaktion"} /></span>
{/if}
<span> über {formatEuro(activity.data.amountCents ?? 0)} erstellt</span>
{#if activity.data.people?.length}
    <span> – beteiligt: </span>
    {#each activity.data.people as person, index (person.id)}
        {#if person.deleted}
            <span class="font-semibold text-surface-950-50">{person.name}</span>{index < activity.data.people.length - 1 ? ", " : "."}
        {:else}
            <Username
                userId={person.id}
                name={person.name}
                image={person.image}
                class="font-semibold text-surface-950-50"
            />{index < activity.data.people.length - 1 ? ", " : "."}
        {/if}
    {/each}
{:else}
    {"."}
{/if}
{#if activity.targetDeleted}<span class="text-surface-600-400"> (Transaktion gelöscht)</span>{/if}