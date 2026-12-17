<script lang="ts">
    import { onMount } from 'svelte';
    import { Popover } from 'bits-ui';
    import Button from '$lib/components/Button.svelte';
    import { api } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import { setPageTitle } from '$lib/utils';

    type Session = { id: string; userId: string; userName: string; kind: 'game' | 'voice'; title: string; start: string; end: string; users: string[] };
    type Dashboard = { day: string; week: string; maxPastDays: number; sessions: Session[]; current: { observedAt: string | null; chatting: { title: string; users: string[] }[]; playing: { title: string; users: string[] }[] }; weekly: { gameMinutes: number; voiceMinutes: number; topGames: { title: string; minutes: number }[]; topPairs: { users: string[]; minutes: number }[] } };
    const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const shift = (value: string, days: number) => { const date = new Date(`${value}T12:00:00`); date.setDate(date.getDate() + days); return localDate(date); };
    const duration = (minutes: number) => `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
    const time = (value: string) => new Date(value).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const prettyDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    let today = localDate(new Date());
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const gateway = getGatewayManager();
    let day = $state(today);
    let week = $state(today);
    let filter = $state<'all' | 'game' | 'voice'>('all');
    let dashboard = $state<Dashboard | null>(null);
    let error = $state('');
    let loading = $state(false);
    let request = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let users = $derived(dashboard ? [...new Map(dashboard.sessions.filter(s => filter === 'all' || s.kind === filter).map(s => [s.userId, s.userName])).entries()] : []);
    async function load() {
        const current = ++request;
        loading = true; error = '';
        try {
            const result = await api.stats.dashboard.get({ query: { day, week, timezone } });
            if (current !== request) return;
            if (result.error || !result.data) throw new Error();
            dashboard = result.data as Dashboard;
        } catch { if (current === request) error = 'Die Statistiken konnten nicht geladen werden.'; }
        finally { if (current === request) loading = false; }
    }
    function changeDay(delta: number) { day = shift(day, delta); void load(); }
    function changeWeek(delta: number) { week = shift(week, delta * 7); void load(); }
    function position(s: Session) {
        const start = new Date(`${day}T00:00:00`).getTime();
        const end = new Date(`${shift(day, 1)}T00:00:00`).getTime();
        const left = Math.max(0, Math.min(100, (new Date(s.start).getTime() - start) / (end - start) * 100));
        const right = Math.max(0, Math.min(100, (new Date(s.end).getTime() - start) / (end - start) * 100));
        return `left:${left}%;width:${Math.max(0.5, right - left)}%`;
    }
    onMount(() => {
        setPageTitle('Statistiken');
        void load();
        const off = gateway.onEvent('stats.changed', (event) => {
            if (event.entityId !== 'stats') return;
            clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => void load(), 500);
        });
        const settingsOff = gateway.onEvent('stats.settings.changed', (event) => { if (event.entityId === 'stats-settings') void load(); });
        const connected = gateway.onConnected(() => void load());
        return () => { off(); settingsOff(); connected(); clearTimeout(refreshTimer); request++; };
    });
</script>

<svelte:head><title>Statistiken</title></svelte:head>
<div class="mx-auto flex max-w-7xl flex-col gap-5 p-4 md:p-6">
    <h1 class="text-3xl font-bold">Gruppenaktivität</h1>
    {#if error}<p role="alert" class="text-error-600-400">{error}</p>{/if}
    {#if dashboard}
        <section aria-label="Aktuelle Aktivitäten" class="space-y-2">
            <div class="grid gap-4 md:grid-cols-2">
                <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-4"><h2 class="text-xl font-semibold">Gerade im Sprachchat</h2>{#each dashboard.current.chatting as group}<div class="border-b border-surface-200-800 py-3"><p class="font-medium">{group.title}</p><p>{group.users.join(', ')}</p></div>{:else}<p class="py-3">Niemand erfasst.</p>{/each}</div>
                <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-4"><h2 class="text-xl font-semibold">Spielen gerade</h2>{#each dashboard.current.playing as group}<div class="border-b border-surface-200-800 py-3"><p class="font-medium">{group.title}</p><p>{group.users.join(', ')}</p></div>{:else}<p class="py-3">Niemand erfasst.</p>{/each}</div>
            </div>
            {#if dashboard.current.observedAt}<p class="text-xs text-surface-600-400">Letzte Erfassung: {new Date(dashboard.current.observedAt).toLocaleString('de-DE')}. Die Anzeige basiert auf Momentaufnahmen und kann unvollständig sein.</p>{:else}<p class="text-xs text-surface-600-400">Keine aktuelle Erfassung verfügbar. Fehlende Daten bedeuten nicht, dass niemand aktiv ist.</p>{/if}
        </section>
        <section aria-label="Wochenstatistiken" class="space-y-3">
            <div class="flex items-center justify-between gap-2"><h2 class="text-xl font-semibold">Wochenübersicht</h2><div class="flex items-center gap-2"><Button variant="outlined" onclick={() => changeWeek(-1)} aria-label="Vorherige Woche">‹</Button><span>{prettyDate(dashboard.week)}</span><Button variant="outlined" onclick={() => changeWeek(1)} aria-label="Nächste Woche" disabled={shift(week, 7) > today}>›</Button></div></div>
            <div class="grid gap-3 md:grid-cols-3">
                <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-5"><p>Spiel der Woche</p><p class="mt-2 text-2xl font-bold">{dashboard.weekly.topGames[0]?.title ?? 'Noch keine Daten'}</p>{#if dashboard.weekly.topGames[0]}<p>{duration(dashboard.weekly.topGames[0].minutes)}</p>{/if}</div>
                <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-5"><p>Spielzeit</p><p class="mt-2 text-2xl font-bold">{duration(dashboard.weekly.gameMinutes)}</p></div>
                <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-5"><p>Sprachchat</p><p class="mt-2 text-2xl font-bold">{duration(dashboard.weekly.voiceMinutes)}</p></div>
            </div>
        </section>
        <section class="card preset-outlined-surface-200-800 bg-surface-50-950 p-4">
            <div class="flex flex-wrap items-center justify-between gap-3"><h2 class="text-xl font-semibold">Zeitstrahl</h2><div class="flex gap-1" aria-label="Aktivitäten filtern">{#each [['all', 'Alle'], ['game', 'Spiele'], ['voice', 'Sprachchat']] as [value, label]}<Button variant={filter === value ? 'primary' : 'outlined'} onclick={() => filter = value as typeof filter}>{label}</Button>{/each}</div><div class="flex items-center gap-2"><Button variant="outlined" onclick={() => changeDay(-1)} disabled={shift(day, -1) < shift(today, -dashboard.maxPastDays)} aria-label="Vorheriger Tag">‹</Button><span>{prettyDate(day)}</span><Button variant="outlined" onclick={() => changeDay(1)} disabled={day >= today} aria-label="Nächster Tag">›</Button></div></div>
            <div class="mt-5 overflow-x-auto"><div class="min-w-[700px]"><div class="ml-32 flex justify-between text-xs text-surface-600-400">{#each [0, 3, 6, 9, 12, 15, 18, 21, 24] as hour}<span>{String(hour).padStart(2, '0')}:00</span>{/each}</div>
                {#each users as [userId, name]}<div class="flex min-h-20 items-center border-t border-surface-200-800"><div class="w-32 shrink-0 truncate pr-2 font-medium">{name}</div><div class="relative h-16 flex-1 border-x border-surface-200-800">
                    {#each dashboard.sessions.filter(s => s.userId === userId && (filter === 'all' || s.kind === filter)) as session (session.id)}
                        <Popover.Root><Popover.Trigger class="absolute h-7 min-w-2 cursor-pointer overflow-hidden rounded px-1 text-left text-xs focus-visible:ring-2 focus-visible:ring-primary-500 {session.kind === 'game' ? 'top-0 bg-primary-500 text-primary-contrast-500' : 'bottom-0 bg-tertiary-500 text-tertiary-contrast-500'}" style={position(session)} aria-label={`${session.title}, ${time(session.start)} bis ${time(session.end)}`}>{session.title}</Popover.Trigger><Popover.Portal><Popover.Content side="top" sideOffset={6} class="z-50 max-w-xs rounded-lg border border-surface-200-800 bg-surface-50-950 p-4 text-surface-950-50 shadow-xl"><h3 class="font-semibold">{session.title}</h3><p>Beginn: {time(session.start)}</p><p>Ende: {time(session.end)}</p><p>Dauer: {duration((new Date(session.end).getTime() - new Date(session.start).getTime()) / 60000)}</p><p>Gemeinsam: {session.users.length ? session.users.join(', ') : 'Niemand'}</p></Popover.Content></Popover.Portal></Popover.Root>
                    {/each}
                </div></div>{/each}
                {#if users.length === 0}<p class="py-8 text-center text-surface-600-400">Für diesen Tag liegen keine Aktivitäten vor.</p>{/if}
            </div></div><p class="mt-2 text-xs text-surface-600-400">Die Zeiten beruhen auf regelmäßigen Momentaufnahmen und sind Näherungswerte.</p>
        </section>
        <div class="grid gap-4 md:grid-cols-2"><section class="card preset-outlined-surface-200-800 bg-surface-50-950 p-4"><h2 class="text-xl font-semibold">Top-Spiele</h2>{#each dashboard.weekly.topGames as game}<div class="flex justify-between gap-3 border-b border-surface-200-800 py-3"><span>{game.title}</span><span>{duration(game.minutes)}</span></div>{:else}<p class="py-3">Keine Daten vorhanden.</p>{/each}</section><section class="card preset-outlined-surface-200-800 bg-surface-50-950 p-4"><h2 class="text-xl font-semibold">Gemeinsam im Sprachchat</h2>{#each dashboard.weekly.topPairs as pair}<div class="flex justify-between gap-3 border-b border-surface-200-800 py-3"><span>{pair.users.join(' & ')}</span><span>{duration(pair.minutes)}</span></div>{:else}<p class="py-3">Keine Daten vorhanden.</p>{/each}</section></div>
    {:else if loading}<p>Statistiken werden geladen …</p>{/if}
</div>
