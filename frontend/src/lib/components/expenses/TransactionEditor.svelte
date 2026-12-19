<script lang="ts">
    import { onMount, tick } from 'svelte';
    import { goto } from '$app/navigation';
    import { page } from '$app/state';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';
    import EmojiInput from '$lib/components/EmojiInput.svelte';
    import EmojiTextarea from '$lib/components/EmojiTextarea.svelte';
    import InlineText from '$lib/components/InlineText.svelte';
    import ProfileAvatar from '$lib/components/ProfileAvatar.svelte';
    import SingleChoice from '$lib/components/SingleChoice.svelte';
    import SingleChoiceItem from '$lib/components/SingleChoiceItem.svelte';
    import { BedDouble, Car, Ellipsis, Euro, Gift, ShoppingBag, Utensils } from '@lucide/svelte';
    import { Checkbox } from 'bits-ui';
    import { allocateWeightedShares } from '$shared/expenses/split';
    import { formatEuro, parseEuroCents } from './money';
    import { X, ImagePlus } from '@lucide/svelte';
    import { dateInputToISOString, toLocalDateInput } from './date';
    import { EXPENSE_CATEGORIES, categoryForKindChange, categoryLabel } from './categories';
    import { participantSelection } from './participant-selection';
    import { customSplitDifference, weightedSplitPreview } from './split-feedback';
    import type { Overview, Transaction, TransactionInput } from './types';

    let { transactionId = null }: { transactionId?: string | null } = $props();
    let overview = $state<Overview | null>(null);
    let existing = $state<Transaction | null>(null);
    let loading = $state(true);
    let busy = $state(false);
    let error = $state('');
    let title = $state('');
    let note = $state('');
    let category = $state('other');
    let occurredAt = $state('');
    let initialTimestamp: string | null = null;
    let kind = $state<string>('EXPENSE');
    let payerUserId = $state('');
    let amount = $state('');
    let splitMode = $state<string>('weights');
    let selected = $state<Record<string, boolean>>({});
    let weights = $state<Record<string, number>>({});
    let customAmounts = $state<Record<string, string>>({});
    let preview = $state<TransactionInput | null>(null);
    let confirmDelete = $state(false);
    let attachments = $state<Array<{ id: string; url: string }>>([]);
    let uploading = $state(false);
    let uploadInput = $state<HTMLInputElement>();
    let errorElement = $state<HTMLParagraphElement>();
    const amountCents = $derived(parseEuroCents(amount));
    const selectedIds = $derived((overview?.users ?? []).filter((person) => selected[person.id]).map((person) => person.id));
    const weightedAmounts = $derived(weightedSplitPreview(amountCents, selectedIds.map((userId) => ({ userId, weight: Number(weights[userId]) }))));
    const difference = $derived(customSplitDifference(amountCents, selectedIds, customAmounts));

    async function showError(message: string) {
        error = message;
        await tick();
        errorElement?.focus();
    }

    onMount(() => {
        const now = new Date();
        initialTimestamp = now.toISOString();
        occurredAt = toLocalDateInput(now);
        void load();
    });

    async function load() {
        try {
            const result = await api.expenses.overview.get();
            if (result.error || !result.data) throw new Error('Die Daten konnten nicht geladen werden.');
            overview = result.data;
            payerUserId = page.data.user?.id ?? '';
            selected = participantSelection(overview.users);
            for (const person of overview.users) weights[person.id] = 1;
            if (transactionId) {
                existing = overview.transactions.find((item) => item.id === transactionId) ?? null;
                if (!existing) throw new Error('Transaktion nicht gefunden.');
                title = existing.title; note = existing.note ?? ''; category = existing.category;
                kind = existing.kind; payerUserId = existing.payerUserId;
                amount = (existing.amountCents / 100).toFixed(2).replace('.', ',');
                occurredAt = toLocalDateInput(new Date(existing.occurredAt));
                splitMode = 'amounts';
                attachments = [...(existing.attachments ?? [])];
                selected = participantSelection(overview.users, existing.allocations);
                for (const person of overview.users) {
                    const allocation = existing.allocations.find((item) => item.userId === person.id);
                    customAmounts[person.id] = allocation ? (allocation.amountCents / 100).toFixed(2).replace('.', ',') : '';
                }
            }
        } catch (reason) { error = reason instanceof Error ? reason.message : 'Die Daten konnten nicht geladen werden.'; }
        finally { loading = false; }
    }

    function preparePreview() {
        error = '';
        if (!overview || !amountCents || !title.trim() || !payerUserId || !occurredAt) { void showError('Bitte Betrag, Titel, Datum und Person ausfüllen.'); return; }
        const people = overview.users.filter((person) => selected[person.id]);
        if (!people.length) { void showError('Bitte mindestens eine beteiligte Person auswählen.'); return; }
        let allocations: TransactionInput['allocations'];
        if (splitMode === 'weights') {
            const result = allocateWeightedShares(amountCents, people.map((person) => ({ userId: person.id, weight: Number(weights[person.id]) })));
            if (!result.ok) { void showError('Bitte gültige positive ganzzahlige Anteile eingeben.'); return; }
            allocations = result.value;
        } else {
            allocations = people.map((person) => ({ userId: person.id, amountCents: parseEuroCents(customAmounts[person.id] ?? '') ?? -1 }));
            if (allocations.some((item) => item.amountCents < 0) || difference !== 0) { void showError('Die individuellen Beträge müssen zusammen genau dem Gesamtbetrag entsprechen.'); return; }
        }
        const date = dateInputToISOString(occurredAt, existing?.occurredAt ?? initialTimestamp);
        if (!date) { void showError('Bitte ein gültiges Datum eingeben.'); return; }
        if (kind !== 'EXPENSE' && kind !== 'INCOME' && kind !== 'TRANSFER') { void showError('Bitte eine Transaktionsart auswählen.'); return; }
        preview = { title: title.trim(), note: note.trim() || null, category, occurredAt: date, kind, payerUserId, amountCents, allocations };
    }

    async function save() {
        if (!preview || busy) return;
        busy = true; error = '';
        try {
            const result = transactionId && existing
                ? await api.expenses.transactions({ id: transactionId }).put({ ...preview, attachmentIds: attachments.map((photo) => photo.id), version: existing.version })
                : await api.expenses.transactions.post({ ...preview, attachmentIds: attachments.map((photo) => photo.id) });
            if (result.error) { await showError(result.error.status === 409 ? 'Die Transaktion wurde inzwischen geändert. Bitte lade die Seite neu.' : 'Die Transaktion konnte nicht gespeichert werden.'); return; }
            await goto('/expenses');
        } catch { await showError('Die Transaktion konnte nicht gespeichert werden.'); }
        finally { busy = false; }
    }

    async function discardUpload(fileId: string) {
        try { await api.expenses.uploads({ id: fileId }).delete(); } catch { /* Ablaufbereinigung entfernt liegengebliebene Uploads später. */ }
    }

    async function uploadPhotos(event: Event) {
        const inputElement = event.currentTarget as HTMLInputElement;
        const files = Array.from(inputElement.files ?? []);
        inputElement.value = '';
        if (!files.length || uploading) return;
        uploading = true;
        error = '';
        const pending: string[] = [];
        try {
            for (const file of files.slice(0, 3 - attachments.length)) {
                const response = await api.files.post({ file });
                if (response.error || !response.data) throw new Error('Ein Foto konnte nicht hochgeladen werden.');
                pending.push(response.data.id);
                attachments = [...attachments, { id: response.data.id, url: response.data.url }];
            }
        } catch (reason) {
            for (const id of pending) {
                attachments = attachments.filter((photo) => photo.id !== id);
                await discardUpload(id);
            }
            await showError(reason instanceof Error ? reason.message : 'Die Fotos konnten nicht hochgeladen werden.');
        } finally { uploading = false; }
    }

    async function removePhoto(photo: { id: string; url: string }) {
        attachments = attachments.filter((item) => item.id !== photo.id);
        if (!existing?.attachments.some((item) => item.id === photo.id)) await discardUpload(photo.id);
    }

    async function remove() {
        if (!existing || !transactionId || busy) return;
        busy = true; error = '';
        try {
            const result = await api.expenses.transactions({ id: transactionId }).delete({ version: existing.version });
            if (result.error) { await showError(result.error.status === 409 ? 'Die Transaktion wurde inzwischen geändert. Bitte lade die Seite neu.' : 'Die Transaktion konnte nicht gelöscht werden.'); return; }
            await goto('/expenses');
        } catch { await showError('Die Transaktion konnte nicht gelöscht werden.'); }
        finally { busy = false; }
    }
</script>

{#if loading}<p role="status" class="text-surface-600-400">Daten werden geladen …</p>
{:else if !overview || (transactionId && !existing)}<p role="alert" class="text-error-700-300">{error}</p>
{:else}
    {#if error}<p bind:this={errorElement} tabindex="-1" role="alert" class="rounded-xl bg-error-100-900 p-3 text-error-800-200 focus:outline-none focus:ring-2 focus:ring-error-500">{error}</p>{/if}
    {#if preview}
        {const payer = $derived(overview.users.find((person) => person.id === preview?.payerUserId))}
        <section class="space-y-4 rounded-2xl border border-surface-300-700/40 bg-surface-100-900/30 p-5">
            <h2 class="text-2xl font-semibold"><InlineText text={preview.title} /></h2>
            <p class="text-3xl font-bold">{formatEuro(preview.amountCents)}</p>
            <p>{preview.kind === 'EXPENSE' ? 'Ausgabe' : preview.kind === 'INCOME' ? 'Einnahme' : 'Überweisung'}</p>
            {#if preview.note}<p class="whitespace-pre-wrap"><InlineText text={preview.note} /></p>{/if}
            {#if attachments.length}<div><h3 class="font-semibold">Fotos</h3><div class="mt-2 flex flex-wrap gap-3">{#each attachments as photo (photo.id)}<img src={photo.url} alt="Transaktionsfoto" class="h-20 w-20 rounded-xl object-cover" />{/each}</div></div>{/if}
            <p class="text-sm text-surface-600-400">{new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(new Date(preview.occurredAt))} · Kategorie: {categoryLabel(preview.category)}</p>
            <div class="flex flex-wrap items-center gap-2">
                <span>{preview.kind === 'INCOME' ? 'Erhalten von' : preview.kind === 'TRANSFER' ? 'Gesendet von' : 'Bezahlt von'}</span>
                <span aria-hidden="true"><ProfileAvatar image={payer?.image} name={payer?.name ?? 'Unbekannt'} size="h-8 w-8 text-sm" /></span>
                <span>{payer?.name ?? 'Unbekannt'}</span>
            </div>
            <h3 class="font-semibold">{preview.kind === 'TRANSFER' ? 'Empfänger' : 'Beteiligte Personen'}</h3>
            <ul class="divide-y divide-surface-300-700/40">
                {#each preview.allocations as allocation (allocation.userId)}
                    {const person = $derived(overview.users.find((user) => user.id === allocation.userId))}
                    <li class="flex items-center justify-between gap-4 py-2">
                        <span class="flex min-w-0 items-center gap-2"><span aria-hidden="true" class="shrink-0"><ProfileAvatar image={person?.image} name={person?.name ?? 'Unbekannt'} size="h-8 w-8 text-sm" /></span><span class="truncate">{person?.name ?? 'Unbekannt'}</span></span>
                        <span class="shrink-0">{formatEuro(allocation.amountCents)}</span>
                    </li>
                {/each}
            </ul>
            <div class="flex flex-wrap gap-2"><Button variant="outlined" onclick={() => preview = null} disabled={busy}>Zurück</Button><Button onclick={save} disabled={busy}>{busy ? 'Speichern …' : transactionId ? 'Änderung speichern' : 'Transaktion erstellen'}</Button></div>
        </section>
    {:else}
        {const payer = $derived(overview.users.find((person) => person.id === payerUserId))}
        <form class="space-y-5" onsubmit={(event) => { event.preventDefault(); preparePreview(); }}>
            <div><label for="expense-amount" class="text-sm font-semibold">Betrag in Euro</label><div class="field-group mt-2 grid-cols-[1fr_auto] gap-0"><input id="expense-amount" class="input min-w-0 text-3xl font-bold" inputmode="decimal" placeholder="0,00" bind:value={amount} required /><span class="label label-text preset-tonal px-4 text-2xl" aria-hidden="true">€</span></div></div>
            <div><p class="mb-2 text-sm font-semibold">Art</p><SingleChoice label="Transaktionsart" bind:value={kind} onValueChange={(nextKind) => category = categoryForKindChange(nextKind, category)} class="grid grid-cols-3 gap-2"><SingleChoiceItem value="EXPENSE">Ausgabe</SingleChoiceItem><SingleChoiceItem value="INCOME">Einnahme</SingleChoiceItem><SingleChoiceItem value="TRANSFER">Überweisung</SingleChoiceItem></SingleChoice></div>
            <div><label for="expense-title" class="text-sm font-semibold">Titel</label><div class="mt-2"><EmojiInput id="expense-title" class="text-lg" bind:value={title} maxlength={200} required triggerLabel="Emoji für Titel auswählen" /></div></div>
            <div>
                <label for="expense-payer" class="text-sm font-semibold">{kind === 'INCOME' ? 'Erhalten von' : kind === 'TRANSFER' ? 'Gesendet von' : 'Bezahlt von'}</label>
                <div class="mt-2 flex items-center gap-3">
                    {#if payer}<span aria-hidden="true"><ProfileAvatar image={payer.image} name={payer.name} size="h-10 w-10" /></span>{/if}
                    <select id="expense-payer" class="select min-w-0 w-full" bind:value={payerUserId} required>{#each overview.users as person (person.id)}<option value={person.id}>{person.name}</option>{/each}</select>
                </div>
            </div>
            <fieldset class="space-y-3 rounded-2xl border border-surface-300-700/40 px-4 pb-4 pt-1"><legend class="px-1 font-semibold">{kind === 'TRANSFER' ? 'Empfänger' : 'Beteiligte Personen'}</legend>
                <div><SingleChoice label="Aufteilung" bind:value={splitMode} class="grid grid-cols-2 gap-2"><SingleChoiceItem value="weights">Gleich / nach Anteilen</SingleChoiceItem><SingleChoiceItem value="amounts">Individuelle Beträge</SingleChoiceItem></SingleChoice></div>
                {#if splitMode === 'amounts'}<p class="text-sm {difference === 0 ? 'text-success-700-300' : 'text-surface-600-400'}">{amountCents === null || amountCents <= 0 ? 'Bitte zuerst einen gültigen Gesamtbetrag eingeben.' : difference === null ? 'Bitte gültige Beträge eingeben.' : difference > 0 ? `Noch zu verteilen: ${formatEuro(difference)}` : difference < 0 ? `Zu viel verteilt: ${formatEuro(-difference)}` : 'Der Gesamtbetrag ist vollständig verteilt.'}</p>{/if}
                <div class="flex flex-wrap gap-3">
                    {#each overview.users as person (person.id)}
                        <div class="relative w-40 max-w-full rounded-xl border p-3 transition-colors {selected[person.id] ? 'border-primary-500 bg-primary-500/10' : 'border-surface-300-700/50 bg-surface-50-950'}">
                            <Checkbox.Root bind:checked={selected[person.id]} aria-label={`${person.name} ${selected[person.id] ? 'ausschließen' : 'einbeziehen'}`} class="absolute inset-0 h-full w-full cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500" />
                            <div class="pointer-events-none relative mb-3 flex min-w-0 items-center gap-2 font-semibold {selected[person.id] ? 'text-primary-700-300' : 'text-surface-600-400'}">
                                <span aria-hidden="true" class="shrink-0"><ProfileAvatar image={person.image} name={person.name} size="h-8 w-8 text-sm" /></span>
                                <span class="min-w-0 truncate">{person.name}</span>
                            </div>
                            <div class={selected[person.id] ? 'relative' : 'pointer-events-none opacity-50'}>
                                {#if splitMode === 'weights'}
                                    <label class="block text-xs text-surface-600-400">Anteile <input aria-label={`Anteile für ${person.name}`} class="input mt-1 w-full" type="number" min="1" step="1" bind:value={weights[person.id]} disabled={!selected[person.id]} /></label>
                                    {#if selected[person.id]}<p class="pointer-events-none mt-2 text-sm font-semibold text-surface-950-50">Anteil: {weightedAmounts?.[person.id] !== undefined ? formatEuro(weightedAmounts[person.id]) : '–'}</p>{/if}
                                {:else}
                                    <label class="block text-xs text-surface-600-400" for={`expense-share-${person.id}`}>Betrag</label><div class="field-group mt-1 grid-cols-[1fr_auto] gap-0"><input id={`expense-share-${person.id}`} aria-label={`Betrag für ${person.name} in Euro`} class="input min-w-0 w-full" inputmode="decimal" bind:value={customAmounts[person.id]} disabled={!selected[person.id]} /><span class="label label-text preset-tonal px-3" aria-hidden="true">€</span></div>
                                {/if}
                            </div>
                        </div>
                    {/each}
                </div>
            </fieldset>
            <div><p class="mb-2 text-sm font-semibold">Kategorie</p><SingleChoice label="Kategorie" bind:value={category} class="flex flex-wrap gap-2">{#each EXPENSE_CATEGORIES as option (option.id)}<SingleChoiceItem value={option.id}><span class="rounded-lg bg-surface-50-950 p-1.5 {option.color}">{#if option.icon === 'car'}<Car class="h-4 w-4" aria-hidden="true" />{:else if option.icon === 'utensils'}<Utensils class="h-4 w-4" aria-hidden="true" />{:else if option.icon === 'bed'}<BedDouble class="h-4 w-4" aria-hidden="true" />{:else if option.icon === 'shopping'}<ShoppingBag class="h-4 w-4" aria-hidden="true" />{:else if option.icon === 'gift'}<Gift class="h-4 w-4" aria-hidden="true" />{:else if option.icon === 'euro'}<Euro class="h-4 w-4" aria-hidden="true" />{:else}<Ellipsis class="h-4 w-4" aria-hidden="true" />{/if}</span>{option.label}</SingleChoiceItem>{/each}{#if !EXPENSE_CATEGORIES.some((option) => option.id === category)}<SingleChoiceItem value={category}><Ellipsis class="h-4 w-4" aria-hidden="true" /> {category}</SingleChoiceItem>{/if}</SingleChoice></div>
            <label class="block"><span class="text-sm font-semibold">Datum</span><input class="input mt-2 w-full" type="date" bind:value={occurredAt} required /></label>
            <div><label for="expense-note" class="text-sm font-semibold">Notiz (optional)</label><div class="mt-2"><EmojiTextarea id="expense-note" bind:value={note} maxlength={4000} triggerLabel="Emoji für Notiz auswählen" /></div></div>
            {#if attachments.length}
                <div class="flex flex-wrap gap-3" aria-label="Angehängte Fotos">
                    {#each attachments as photo (photo.id)}
                        <div class="relative h-24 w-24 overflow-hidden rounded-xl border border-surface-300-700/50">
                            <img src={photo.url} alt="Transaktionsfoto" class="h-full w-full object-cover" />
                            <button type="button" aria-label="Foto entfernen" class="absolute right-1 top-1 cursor-pointer rounded-full bg-surface-950-50 p-1 text-surface-50-950" onclick={() => void removePhoto(photo)}><X class="h-4 w-4" /></button>
                        </div>
                    {/each}
                </div>
            {/if}
            {#if attachments.length < 3}
                <div>
                    <input bind:this={uploadInput} class="sr-only" type="file" accept="image/*" multiple onchange={uploadPhotos} />
                    <Button type="button" variant="outlined" disabled={uploading} onclick={() => uploadInput?.click()}><ImagePlus class="mr-2 h-4 w-4" />{uploading ? 'Fotos werden hochgeladen …' : 'Fotos hinzufügen'}</Button>
                </div>
            {/if}
            <div class="flex flex-wrap items-center justify-end gap-2">
                {#if existing}
                    {#if confirmDelete}
                        <span class="mr-auto text-sm text-error-700-300">„<InlineText text={existing.title} />“ wirklich löschen?</span>
                        <Button type="button" variant="outlined" disabled={busy} onclick={() => confirmDelete = false}>Abbrechen</Button>
                        <Button type="button" variant="error" disabled={busy} onclick={remove}>Endgültig löschen</Button>
                    {:else}
                        <Button type="button" variant="outlined-error" disabled={busy} onclick={() => confirmDelete = true}>Transaktion löschen</Button>
                    {/if}
                {/if}
                <Button type="submit" disabled={busy || uploading}>Vorschau anzeigen</Button>
            </div>
        </form>
    {/if}
{/if}