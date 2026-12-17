<script lang="ts">
    import { onMount } from 'svelte';
    import { Popover } from 'bits-ui';
    import Button from '$lib/components/Button.svelte';
    import ProfileAvatar from '$lib/components/ProfileAvatar.svelte';
    import AvatarGroup from '$lib/components/AvatarGroup.svelte';
    import CurrentGroups from '$lib/components/stats/CurrentGroups.svelte';
    import { statsApi } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import { setPageTitle } from '$lib/utils';

    type Person = { id: string; name: string; image: string | null };
    type Session = { id: string; userId: string; userName: string; userImage: string | null; kind: 'game' | 'voice'; title: string; start: string; end: string; users: Person[] };
    type Dashboard = { day: string; week: string; maxPastDays: number; sessions: Session[]; current: { observedAt: string | null; chatting: { title: string; users: Person[] }[]; playing: { title: string; users: Person[] }[] }; weekly: { gameMinutes: number; voiceMinutes: number; topGames: { title: string; minutes: number; users: Person[] }[]; daily: { date: string; gameMinutes: number; voiceMinutes: number }[] } };
    const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const shift = (value: string, days: number) => { const date = new Date(`${value}T12:00:00`); date.setDate(date.getDate() + days); return localDate(date); };
    const duration = (minutes: number) => `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
    const time = (value: string) => new Date(value).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const prettyDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const weekLabel = (value: string) => `${new Date(`${value}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} – ${new Date(`${shift(value, 6)}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const colors = ['bg-primary-200 text-primary-contrast-200', 'bg-secondary-200 text-secondary-contrast-200', 'bg-tertiary-200 text-tertiary-contrast-200', 'bg-success-200 text-success-contrast-200', 'bg-warning-200 text-warning-contrast-200', 'bg-error-200 text-error-contrast-200'];
    function gameColor(title: string) {
        return colors[Math.max(0, gameTitles.indexOf(title.trim().toLocaleLowerCase())) % colors.length];
    }
    let today = localDate(new Date());
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const gateway = getGatewayManager();
    let day = $state(today);
    let week = $state(today);
    let filter = $state<'all' | 'game' | 'voice'>('all');
    let dashboard = $state<Dashboard | null>(null);
    let gameTitles = $derived(dashboard ? [...new Set(dashboard.sessions.filter(s => s.kind === 'game').map(s => s.title.trim().toLocaleLowerCase()))].sort() : []);
    let error = $state('');
    let loading = $state(false);
    let request = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    let users = $derived(dashboard ? [...new Map(dashboard.sessions.filter(s => filter === 'all' || s.kind === filter).map(s => [s.userId, { id: s.userId, name: s.userName, image: s.userImage }])).values()] : []);
    async function load() {
        const current = ++request;
        loading = true; error = '';
        try {
            const result = await statsApi.dashboard.get({ query: { day, week, timezone } });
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
    function bucketHeight(value: number, values: number[]) { return value ? Math.max(8, value / Math.max(...values, 1) * 100) : 0; }
    onMount(() => {
        setPageTitle('Statistiken'); void load();
        const off = gateway.onEvent('stats.changed', (event) => { if (event.entityId !== 'stats') return; clearTimeout(refreshTimer); refreshTimer = setTimeout(() => void load(), 500); });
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
        <section aria-label="Aktuelle Aktivitäten" class="grid gap-4 md:grid-cols-2">
            <CurrentGroups kind="voice" groups={dashboard.current.chatting} />
            <CurrentGroups kind="game" groups={dashboard.current.playing} />
        </section>
        <section aria-label="Wochenstatistiken" class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="text-xl font-semibold">Wochenübersicht</h2><div class="flex items-center gap-2"><Button variant="outlined" onclick={() => changeWeek(-1)} aria-label="Vorherige Woche">‹</Button><span>{weekLabel(dashboard.week)}</span><Button variant="outlined" onclick={() => changeWeek(1)} aria-label="Nächste Woche" disabled={shift(dashboard.week, 7) > today}>›</Button></div></div>
            <div class="grid gap-3 md:grid-cols-3">
                <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-5"><p>Spiel der Woche</p><p class="mt-2 text-2xl font-bold">{dashboard.weekly.topGames[0]?.title ?? 'Noch keine Daten'}</p>{#if dashboard.weekly.topGames[0]}<p class="mb-3">{duration(dashboard.weekly.topGames[0].minutes)}</p><AvatarGroup users={dashboard.weekly.topGames[0].users} />{/if}</div>
                {#each [{ label: 'Spielzeit', key: 'gameMinutes' }, { label: 'Sprachchat', key: 'voiceMinutes' }] as metric}
                    <div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-5"><p>{metric.label}</p><p class="mt-2 text-2xl font-bold">{duration(metric.key === 'gameMinutes' ? dashboard.weekly.gameMinutes : dashboard.weekly.voiceMinutes)}</p>
                        <div class="mt-4 flex h-12 items-end gap-1" role="img" aria-label={`${metric.label} pro Wochentag: ${dashboard.weekly.daily.map(d => `${prettyDate(d.date)} ${duration(metric.key === 'gameMinutes' ? d.gameMinutes : d.voiceMinutes)}`).join(', ')}`}>
                            {#each dashboard.weekly.daily as bucket}<div class="flex h-full flex-1 items-end" title={`${prettyDate(bucket.date)}: ${duration(metric.key === 'gameMinutes' ? bucket.gameMinutes : bucket.voiceMinutes)}`}><div class="w-full rounded-t {metric.key === 'gameMinutes' ? 'bg-primary-400' : 'bg-tertiary-400'}" style:height={`${bucketHeight(metric.key === 'gameMinutes' ? bucket.gameMinutes : bucket.voiceMinutes, dashboard.weekly.daily.map(d => metric.key === 'gameMinutes' ? d.gameMinutes : d.voiceMinutes))}%`}></div></div>{/each}
                        </div><div class="mt-1 flex justify-between text-xs text-surface-600-400"><span>Mo</span><span>Di</span><span>Mi</span><span>Do</span><span>Fr</span><span>Sa</span><span>So</span></div>
                    </div>
                {/each}
            </div>
        </section>
        <section class="card preset-outlined-surface-200-800 bg-surface-50-950 p-4">
            <div class="flex flex-wrap items-center justify-between gap-3"><h2 class="text-xl font-semibold">Zeitstrahl</h2><div class="flex gap-1" aria-label="Aktivitäten filtern">{#each [['all', 'Alle'], ['game', 'Spiele'], ['voice', 'Sprachchat']] as [value, label]}<Button variant={filter === value ? 'primary' : 'outlined'} onclick={() => filter = value as typeof filter}>{label}</Button>{/each}</div><div class="flex items-center gap-2"><Button variant="outlined" onclick={() => changeDay(-1)} disabled={shift(day, -1) < shift(today, -dashboard.maxPastDays)} aria-label="Vorheriger Tag">‹</Button><span>{prettyDate(day)}</span><Button variant="outlined" onclick={() => changeDay(1)} disabled={day >= today} aria-label="Nächster Tag">›</Button></div></div>
            <div class="mt-5 overflow-x-auto"><div class="min-w-[700px]"><div class="ml-40 flex justify-between text-xs text-surface-600-400">{#each [0, 3, 6, 9, 12, 15, 18, 21, 24] as hour}<span>{String(hour).padStart(2, '0')}:00</span>{/each}</div>
                {#each users as person (person.id)}<div class="flex min-h-20 items-center border-t border-surface-200-800"><div class="flex w-40 shrink-0 items-center gap-2 pr-2 font-medium"><ProfileAvatar image={person.image} name={person.name} size="h-8 w-8 text-xs" /><span class="truncate">{person.name}</span></div><div class="relative h-16 flex-1 border-x border-surface-200-800">
                    {#each dashboard.sessions.filter(s => s.userId === person.id && (filter === 'all' || s.kind === filter)) as session (session.id)}
                        <Popover.Root><Popover.Trigger class="absolute min-w-2 cursor-pointer overflow-hidden whitespace-nowrap rounded px-1 text-left text-xs focus-visible:ring-2 focus-visible:ring-primary-500 {session.kind === 'game' ? `top-0 h-7 ${gameColor(session.title)}` : 'bottom-2 h-2 bg-tertiary-300'}" style={position(session)} aria-label={`${session.title}, ${time(session.start)} bis ${time(session.end)}`}>{#if session.kind === 'game'}<span class="block truncate">{session.title}</span>{/if}</Popover.Trigger><Popover.Portal><Popover.Content side="top" sideOffset={6} class="z-50 max-w-xs rounded-lg border border-surface-200-800 bg-surface-50-950 p-4 text-surface-950-50 shadow-xl"><h3 class="mb-2 text-lg font-bold">{session.title}</h3><div class="space-y-1 text-sm"><p>Beginn: {time(session.start)}</p><p>Ende: {time(session.end)}</p><p>Dauer: {duration((new Date(session.end).getTime() - new Date(session.start).getTime()) / 60000)}</p><div class="flex flex-wrap items-center gap-2"><span>Gemeinsam mit:</span>{#if session.users.length}<AvatarGroup users={session.users} />{:else}<span>Niemandem</span>{/if}</div></div></Popover.Content></Popover.Portal></Popover.Root>
                    {/each}
                </div></div>{/each}
                {#if users.length === 0}<p class="py-8 text-center text-surface-600-400">Für diesen Tag liegen keine Aktivitäten vor.</p>{/if}
            </div></div>
        </section>
    {:else if loading}<p>Statistiken werden geladen …</p>{/if}
</div>
