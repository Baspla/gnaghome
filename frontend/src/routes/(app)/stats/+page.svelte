<script lang="ts">
    import { onMount } from 'svelte';
    import { Popover } from 'bits-ui';
    import Button from '$lib/components/Button.svelte';
    import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
    import Mic from '@lucide/svelte/icons/mic';
    import InlineText from '$lib/components/InlineText.svelte';
    import PeriodNavigation from '$lib/components/PeriodNavigation.svelte';
    import ProfilePicture from '$lib/components/ProfilePicture.svelte';
    import Username from '$lib/components/Username.svelte';
    import AvatarGroup from '$lib/components/AvatarGroup.svelte';
    import CurrentGroups from '$lib/components/stats/CurrentGroups.svelte';
    import { statsApi } from '$lib/api';
    import { getGatewayManager } from '$lib/gateway/gateway-context.svelte';
    import { setPageTitle } from '$lib/utils';

    type Dashboard = NonNullable<Awaited<ReturnType<typeof statsApi.dashboard.get>>['data']>;
    type Session = Dashboard['sessions'][number];
    type Filter = 'all' | Session['kind'];

    const filters = [
        { value: 'all', label: 'Alle', icon: undefined, color: undefined },
        { value: 'game', label: 'Spiele', icon: Gamepad2, color: 'text-primary-700-300' },
        { value: 'voice', label: 'Sprachchat', icon: Mic, color: 'text-tertiary-700-300' },
    ] as const;
    const tracks = ['game', 'voice'] as const;
    const hours = ['00', '03', '06', '09', '12', '15', '18', '21', '24'];
    const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const shift = (value: string, days: number) => { const date = new Date(`${value}T12:00:00`); date.setDate(date.getDate() + days); return localDate(date); };
    const duration = (minutes: number) => `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
    const time = (value: string) => new Date(value).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const prettyDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const weekLabel = (value: string) => `${new Date(`${value}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} – ${new Date(`${shift(value, 6)}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    const colors = [
        'bg-primary-300 text-primary-contrast-300',
        'bg-secondary-300 text-secondary-contrast-300',
        'bg-tertiary-300 text-tertiary-contrast-300',
        'bg-success-300 text-success-contrast-300',
        'bg-warning-300 text-warning-contrast-300',
        'bg-error-300 text-error-contrast-300',
        'bg-primary-200 text-primary-contrast-200',
        'bg-secondary-200 text-secondary-contrast-200',
        'bg-tertiary-200 text-tertiary-contrast-200',
        'bg-success-200 text-success-contrast-200',
        'bg-warning-200 text-warning-contrast-200',
        'bg-error-200 text-error-contrast-200',
        'bg-primary-400 text-primary-contrast-400',
        'bg-secondary-400 text-secondary-contrast-400',
        'bg-tertiary-400 text-tertiary-contrast-400',
        'bg-success-400 text-success-contrast-400',
        'bg-warning-400 text-warning-contrast-400',
        'bg-error-400 text-error-contrast-400',
        'bg-primary-100 text-primary-contrast-100',
        'bg-secondary-100 text-secondary-contrast-100',
    ];
    function gameColor(title: string) {
        return colors[Math.max(0, gameTitles.indexOf(title.trim().toLocaleLowerCase())) % colors.length];
    }
    const voiceColors = [
        'bg-indigo-300 text-indigo-950',
        'bg-[color-mix(in_oklab,var(--color-indigo-300)_50%,var(--color-indigo-400))] text-indigo-950',
        'bg-indigo-400 text-indigo-950',
    ];

    function voiceColor(title: string) {
        const name = title.trim().toLocaleLowerCase();
        let hash = 0;
        for (const character of name) {
            hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
        }
        return voiceColors[hash % voiceColors.length];
    }
    const initialDate = localDate(new Date());
    let now = $state(Date.now());
    const today = $derived(localDate(new Date(now)));
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const gateway = getGatewayManager();
    let day = $state(initialDate);
    let week = $state(shift(initialDate, -((new Date(initialDate + 'T12:00:00').getDay() + 6) % 7)));
    let filter = $state<Filter>('all');
    let dashboard = $state<Dashboard | null>(null);
    let gameTitles = $derived(dashboard ? [...new Set(dashboard.sessions.filter(s => s.kind === 'game').map(s => s.title.trim().toLocaleLowerCase()))].sort() : []);
    let error = $state('');
    let loading = $state(false);
    let request = 0;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const rows = $derived.by(() => {
        const people = new Map<string, {
            id: string;
            name: string;
            image: string | null;
            game: Session[];
            voice: Session[];
        }>();

        for (const session of dashboard?.sessions ?? []) {
            if (filter !== 'all' && session.kind !== filter) continue;

            const person = people.get(session.userId) ?? {
                id: session.userId,
                name: session.userName,
                image: session.userImage,
                game: [],
                voice: [],
            };
            person[session.kind].push(session);
            people.set(person.id, person);
        }

        return [...people.values()];
    });
    const date = $derived(dashboard?.day ?? day);
    const dayStart = $derived(new Date(date + 'T00:00:00').getTime());
    const dayLength = $derived(new Date(shift(date, 1) + 'T00:00:00').getTime() - dayStart);
    const ticks = $derived(hours.map(hour => {
        const label = hour + ':00';
        return { label, offset: percentage(new Date(date + 'T' + label + ':00').getTime()) };
    }));
    async function load() {
        const current = ++request;
        loading = true; error = '';
        try {
            const result = await statsApi.dashboard.get({ query: { day, week, timezone } });
            if (current !== request) return;
            if (result.error || !result.data) throw new Error();
            dashboard = result.data;
        } catch { if (current === request) error = 'Die Statistiken konnten nicht geladen werden.'; }
        finally { if (current === request) loading = false; }
    }
    function changeDay(delta: number) { day = shift(day, delta); void load(); }
    function changeWeek(delta: number) { week = shift(week, delta * 7); void load(); }
    function percentage(timestamp: number) {
        return Math.max(0, Math.min(100, (timestamp - dayStart) / dayLength * 100));
    }

    function position(session: Session) {
        const left = percentage(Date.parse(session.start));
        const right = percentage(Date.parse(session.end));
        return 'left:min(' + left + '%, calc(100% - 6px));width:max(6px, ' + (right - left) + '%)';
    }

    function bucketHeight(value: number, values: number[]) { return value ? Math.max(8, value / Math.max(...values, 1) * 100) : 0; }
    onMount(() => {
        setPageTitle('Statistiken'); void load();
        const clock = setInterval(() => { now = Date.now(); }, 30_000);
        const off = gateway.onEvent('stats.changed', (event) => { if (event.entityId !== 'stats') return; clearTimeout(refreshTimer); refreshTimer = setTimeout(() => void load(), 500); });
        const settingsOff = gateway.onEvent('stats.settings.changed', (event) => { if (event.entityId === 'stats-settings') void load(); });
        const connected = gateway.onConnected(() => void load());
        return () => { off(); settingsOff(); connected(); clearTimeout(refreshTimer); clearInterval(clock); request++; };
    });
</script>

<svelte:head><title>Statistiken</title></svelte:head>
<div class="mx-auto flex max-w-7xl flex-col gap-5 p-4 md:p-6">
    <h1 class="text-2xl font-bold sm:text-3xl">Gruppenaktivität</h1>
    {#if error}<p role="alert" class="text-error-600-400">{error}</p>{/if}
    {#if dashboard}
        <section aria-label="Aktuelle Aktivitäten" class="grid gap-4 md:grid-cols-2">
            <CurrentGroups kind="voice" groups={dashboard.current.chatting} />
            <CurrentGroups kind="game" groups={dashboard.current.playing} />
        </section>
        <section aria-label="Wochenstatistiken" class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <h2 class="text-xl font-semibold">Wochenübersicht</h2>
                <PeriodNavigation
                    label="Woche auswählen"
                    period={weekLabel(dashboard.week)}
                    previousLabel="Vorherige Woche"
                    nextLabel="Nächste Woche"
                    onPrevious={() => changeWeek(-1)}
                    onNext={() => changeWeek(1)}
                    nextDisabled={shift(week, 7) > today}
                />
            </div>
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
        <section aria-labelledby="stats-timeline-heading" class="min-w-0 rounded-xl border border-surface-200-800 bg-surface-50-950">
            <header class="flex flex-wrap items-center justify-between gap-3 px-4 py-4 lg:grid lg:grid-cols-[1fr_auto_1fr]">
                <h2 id="stats-timeline-heading" class="text-xl font-semibold">Zeitstrahl</h2>
                <div role="group" aria-label="Aktivitäten filtern" class="inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-surface-100-900 p-1">
                    {#each filters as { value, label, icon: Icon, color } (value)}
                        <Button
                            type="button"
                            variant="unstyled"
                            class={[
                                'inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium',
                                filter === value
                                    ? 'bg-surface-50-950 text-surface-950-50 shadow-sm'
                                    : 'text-surface-700-300 enabled:hover:bg-surface-200-800',
                            ].join(' ')}
                            aria-pressed={filter === value}
                            onclick={() => filter = value}
                        >
                            {#if Icon}<Icon class={['size-3.5', color]} aria-hidden="true" />{/if}
                            {label}
                        </Button>
                    {/each}
                </div>
                <div class="ml-auto lg:ml-0 lg:justify-self-end">
                    <PeriodNavigation
                        label="Tag auswählen"
                        period={prettyDate(dashboard.day)}
                        previousLabel="Vorheriger Tag"
                        nextLabel="Nächster Tag"
                        onPrevious={() => changeDay(-1)}
                        onNext={() => changeDay(1)}
                        previousDisabled={shift(day, -1) < shift(today, -dashboard.maxPastDays)}
                        nextDisabled={day >= today}
                    />
                </div>
            </header>

            {#if rows.length}
                <!-- svelte-ignore a11y_no_noninteractive_tabindex (Allows keyboard users to scroll the timeline itself.) -->
                <div
                    role="region"
                    aria-label="Aktivitäten im Tagesverlauf"
                    tabindex="0"
                    class="overflow-x-auto rounded-b-xl px-4 pb-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500"
                >
                    <div class="relative min-w-[42rem] [--people-width:7rem] sm:[--people-width:10rem]">
                        {#if date === today}
                            <div aria-hidden="true" class="pointer-events-none absolute inset-y-0 right-1.5 left-(--people-width) z-20">
                                <div class="absolute top-6 bottom-0 w-px bg-primary-500/60" style:left={percentage(now) + '%'}></div>
                            </div>
                        {/if}
                        <div class="relative mr-1.5 ml-(--people-width) h-8 text-xs tabular-nums text-surface-700-300" aria-hidden="true">
                            {#each ticks as tick, index (tick.label)}
                                <span class={[
                                    'absolute bottom-2',
                                    index === 0 ? '' : index === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2',
                                ]} style:left={tick.offset + '%'}>{tick.label}</span>
                            {/each}
                        </div>

                        <ul class="space-y-1.5">
                            {#each rows as person (person.id)}
                                <li class="flex min-h-14 items-stretch rounded-lg bg-surface-100-900 pr-1.5">
                                    <div class="sticky left-0 z-10 flex w-(--people-width) shrink-0 items-center gap-2 rounded-l-lg bg-surface-100-900 px-2">
                                        <ProfilePicture userId={person.id} image={person.image} name={person.name} size="size-8 text-xs" />
                                        <Username userId={person.id} image={person.image} name={person.name} class="min-w-0 truncate text-left text-sm font-medium" />
                                    </div>

                                    <div class="relative my-1.5 flex flex-1 flex-col justify-center gap-1 rounded-md bg-surface-50-950">
                                        <div aria-hidden="true" class="pointer-events-none absolute inset-0 overflow-hidden rounded-md">
                                            {#each ticks.slice(0, -1) as tick, index (tick.label)}
                                                {#if index % 2 === 1}
                                                    <div class="absolute inset-y-0 bg-surface-200-800/15" style:left={tick.offset + '%'} style:right={100 - ticks[index + 1].offset + '%'}></div>
                                                {/if}
                                            {/each}
                                        </div>

                                        {#each tracks as kind (kind)}
                                            {#if filter === 'all' || filter === kind}
                                                <div class={['relative', kind === 'game' || filter === 'voice' ? 'h-9' : 'h-3']}>
                                                    {#each person[kind] as session (session.id)}
                                                        <Popover.Root>
                                                            <Popover.Trigger
                                                                class={['@container absolute inset-y-0 cursor-pointer overflow-hidden rounded-sm text-left text-xs font-medium focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-surface-950-50 data-[state=open]:z-10',
                                                                    kind === 'game' ? gameColor(session.title) : voiceColor(session.title)]}
                                                                style={position(session)}
                                                                aria-label={(kind === 'game' ? 'Spiel: ' : 'Sprachchat: ') + session.title + ', ' + time(session.start) + ' bis ' + time(session.end)}
                                                            >
                                                                {#if kind === 'game'}
                                                                    <span class="hidden truncate px-1.5 @[3rem]:block"><InlineText text={session.title} /></span>
                                                                {/if}
                                                            </Popover.Trigger>
                                                            <Popover.Portal>
                                                                <Popover.Content side="top" sideOffset={8} class="z-50 w-max max-w-64 rounded-xl border border-surface-200-800 bg-surface-50-950 p-4 text-surface-950-50 shadow-xl">
                                                                    <h3 class="wrap-anywhere font-semibold"><InlineText text={session.title} /></h3>
                                                                    <p class="mt-1 text-sm tabular-nums text-surface-700-300">
                                                                        {time(session.start)}–{time(session.end)} · {duration((Date.parse(session.end) - Date.parse(session.start)) / 60000)}
                                                                    </p>
                                                                    {#if session.users.length}
                                                                        <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-surface-200-800 pt-3 text-sm">
                                                                            <span>Gemeinsam mit</span>
                                                                            <AvatarGroup users={session.users} class="flex-wrap gap-y-1" />
                                                                        </div>
                                                                    {/if}
                                                                </Popover.Content>
                                                            </Popover.Portal>
                                                        </Popover.Root>
                                                    {/each}
                                                </div>
                                            {/if}
                                        {/each}
                                    </div>
                                </li>
                            {/each}
                        </ul>
                    </div>
                </div>
            {:else}
                <p class="px-4 py-8 text-center text-sm text-surface-700-300">
                    Für diesen Tag liegen keine {filter === 'game' ? 'Spiele' : filter === 'voice' ? 'Sprachchat-Aktivitäten' : 'Aktivitäten'} vor.
                </p>
            {/if}
        </section>
    {:else if loading}
        <p>Statistiken werden geladen …</p>
    {/if}
</div>
