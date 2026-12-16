<script lang="ts">
    import { onMount } from 'svelte';
    import Clock from '@lucide/svelte/icons/clock';
    import RefreshCw from '@lucide/svelte/icons/refresh-cw';
    import Play from '@lucide/svelte/icons/play';
    import { api } from '$lib/api';
    import Button from '$lib/components/Button.svelte';

    type TaskRun = {
        id: string;
        status: 'queued' | 'running' | 'succeeded' | 'failed';
        attempts: number;
        maxAttempts: number;
        runAt: string | Date;
        createdAt: string | Date;
        updatedAt: string | Date;
        startedAt: string | Date | null;
        finishedAt: string | Date | null;
        lastError: string | null;
    };

    type ScheduledTask = {
        scheduleKey: string;
        taskType: string;
        cronExpression: string;
        maxAttempts: number;
        enabled: boolean;
        nextRunAt: string | Date;
        lastRunAt: string | Date | null;
        lastRun: TaskRun | null;
        recentRuns: TaskRun[];
    };

    const taskDescriptions: Record<string, { name: string; description: string }> = {
        'steam.activity-sync': {
            name: 'Steam: Aktivitäten synchronisieren',
            description: 'Aktualisiert Aktivitäten verknüpfter Steam-Konten.',
        },
        'discord.activity-collection': {
            name: 'Discord: Aktivitäten sammeln',
            description: 'Sammelt Aktivitäten verknüpfter Discord-Konten.',
        },
        'callit.price-sync': {
            name: 'Call it: Kursdaten aktualisieren',
            description: 'Aktualisiert Kurse und wertet offene Vorhersagen aus.',
        },
        'anilist.activity-sync': {
            name: 'AniList: Aktivitäten synchronisieren',
            description: 'Holt neue Listen-Aktivitäten verknüpfter AniList-Konten ab.',
        },
        'anilist.cache-retention': {
            name: 'AniList: Abgelaufene Daten bereinigen',
            description: 'Entfernt abgelaufene AniList-Aktivitäten und Statistiken.',
        },
        'notifications.crewnow-reminder-daily-prepare': {
            name: 'CrewNow: Tägliche Erinnerung vorbereiten',
            description: 'Plant die zufällige tägliche Erinnerung für den aktuellen Tag.',
        },
    };

    const dateTime = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    let schedules = $state<ScheduledTask[]>([]);
    let loading = $state(true);
    let busySchedule = $state<string | null>(null);
    let errorMessage = $state<string | null>(null);
    let successMessage = $state<string | null>(null);

    function formatDate(value: string | Date | null): string {
        if (!value) return 'Noch nie';
        const date = value instanceof Date ? value : new Date(value);
        return Number.isNaN(date.getTime()) ? 'Unbekannt' : dateTime.format(date);
    }

    function taskName(schedule: ScheduledTask): string {
        return taskDescriptions[schedule.scheduleKey]?.name ?? schedule.taskType;
    }

    function taskDescription(schedule: ScheduledTask): string {
        return taskDescriptions[schedule.scheduleKey]?.description ?? 'Wiederkehrende Hintergrundaufgabe.';
    }

    function statusLabel(status: TaskRun['status']): string {
        switch (status) {
            case 'queued': return 'Wartet';
            case 'running': return 'Läuft';
            case 'succeeded': return 'Erfolgreich';
            case 'failed': return 'Fehlgeschlagen';
        }
    }

    async function loadTasks(background = false) {
        if (!background) loading = true;
        errorMessage = null;
        try {
            const response = await api.admin.tasks.get();
            if (response.error || !response.data) throw new Error('Aufgaben konnten nicht geladen werden.');
            schedules = response.data.schedules as ScheduledTask[];
        } catch {
            errorMessage = 'Die geplanten Aufgaben konnten nicht geladen werden.';
        } finally {
            loading = false;
        }
    }

    async function runNow(schedule: ScheduledTask) {
        if (busySchedule) return;
        busySchedule = schedule.scheduleKey;
        errorMessage = null;
        successMessage = null;
        try {
            const response = await api.admin.tasks({ scheduleKey: schedule.scheduleKey }).run.post();
            if (response.error) {
                const value = response.error.value;
                const message = typeof value === 'object' && value !== null && 'error' in value
                    && typeof value.error === 'object' && value.error !== null && 'message' in value.error
                    ? value.error.message
                    : null;
                throw new Error(typeof message === 'string' ? message : 'Aufgabe konnte nicht gestartet werden.');
            }
            successMessage = `${taskName(schedule)} wurde zur Ausführung eingereiht.`;
            await loadTasks();
        } catch (error) {
            errorMessage = error instanceof Error ? error.message : 'Aufgabe konnte nicht gestartet werden.';
        } finally {
            busySchedule = null;
        }
    }

    onMount(() => {
        void loadTasks();
        const timer = setInterval(() => void loadTasks(true), 10000);
        return () => clearInterval(timer);
    });
</script>

<section aria-labelledby="scheduled-tasks-heading" class="flex flex-col gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
            <h2 id="scheduled-tasks-heading" class="text-lg font-semibold">Geplante Aufgaben</h2>
            <p class="mt-1 text-sm text-surface-contrast-400-800">Zeitpläne und letzte Ausführungen der Hintergrundaufgaben. Ein manueller Start reiht eine zusätzliche Ausführung ein.</p>
        </div>
        <Button type="button" variant="outlined" disabled={loading} onclick={() => void loadTasks()}>
            <RefreshCw class="h-4 w-4" />
            Aktualisieren
        </Button>
    </div>

    {#if loading}
        <p class="text-sm text-surface-contrast-400-800" role="status">Aufgaben werden geladen …</p>
    {:else if schedules.length === 0}
        <p class="text-sm text-surface-contrast-400-800">Es sind keine geplanten Aufgaben registriert.</p>
    {:else}
        <ul class="flex flex-col gap-3" aria-label="Geplante Aufgaben">
            {#each schedules as schedule (schedule.scheduleKey)}
                <li class="flex flex-col gap-3 rounded-xl border border-surface-300-700/50 p-3">
                    <div class="flex flex-wrap items-start justify-between gap-3">
                        <div class="min-w-0 flex-1">
                            <h3 class="font-semibold">{taskName(schedule)}</h3>
                            <p class="mt-1 text-sm text-surface-contrast-400-800">{taskDescription(schedule)}</p>
                            <p class="mt-1 text-xs text-surface-contrast-400-800">
                                <code>{schedule.taskType}</code> · Zeitplan <code>{schedule.cronExpression}</code> (UTC)
                            </p>
                        </div>
                        <Button type="button" disabled={busySchedule !== null} onclick={() => void runNow(schedule)}>
                            <Play class="h-4 w-4" />
                            {busySchedule === schedule.scheduleKey ? 'Wird eingereiht …' : 'Jetzt ausführen'}
                        </Button>
                    </div>
                    <div class="grid gap-2 text-sm sm:grid-cols-2">
                        <p class="flex items-center gap-2 text-surface-contrast-400-800">
                            <Clock class="h-4 w-4 shrink-0" />
                            <span>Nächster Lauf: {schedule.enabled ? formatDate(schedule.nextRunAt) : 'Deaktiviert'}</span>
                        </p>
                        <p class="text-surface-contrast-400-800">
                            Zuletzt ausgeführt: {formatDate(schedule.lastRun?.startedAt ?? (schedule.lastRun && schedule.lastRun.attempts > 0 ? schedule.lastRun.updatedAt : null))}
                            {#if schedule.lastRun}<span> · {statusLabel(schedule.lastRun.status)}</span>{/if}
                        </p>
                    </div>
                    {#if schedule.recentRuns.length > 0}
                        <div class="text-sm">
                            <h4 class="font-semibold">Letzte Ausführungen</h4>
                            <ul class="mt-1 flex flex-col gap-2">
                                {#each schedule.recentRuns as run (run.id)}
                                    <li>
                                        <p>{formatDate(run.startedAt ?? run.createdAt)} · {run.status === 'queued' && run.lastError ? 'Wiederholung geplant' : statusLabel(run.status)} · Versuch {run.attempts} / {run.maxAttempts}</p>
                                        {#if run.status === 'queued' && run.lastError}<p>Nächster Versuch: {formatDate(run.runAt)}</p>{/if}
                                        {#if run.lastError}<p class="text-error-700-300">Letzter Fehler: {run.lastError}</p>{/if}
                                    </li>
                                {/each}
                            </ul>
                        </div>
                    {/if}
                </li>
            {/each}
        </ul>
    {/if}

    {#if errorMessage}<p class="text-sm text-error-700-300" role="alert">{errorMessage}</p>{/if}
    {#if successMessage}<p class="text-sm text-success-700-300" role="status">{successMessage}</p>{/if}
</section>