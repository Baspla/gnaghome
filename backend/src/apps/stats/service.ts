import { and, eq, gte, lt, lte, inArray, desc } from 'drizzle-orm';
import type { AppDatabase } from '../../db/connection';
import { externalActivitySnapshot as snapshot, externalActivityCycleStatus as cycle } from '../../platform/external-user-activity/schema';
import { user } from '../../platform/users/schema';
import { deriveSessions, type Session } from './derive';
import { shiftDay, startOfDay } from './dates';
import { currentGroups } from './current';
import { dailyTotals } from './weekly';
import type { StatsUser } from './derive';

export class StatsService {
    private cache = new Map<string, { expires: number; sessions: Session[] }>();
    constructor(private readonly db: AppDatabase) {}
    invalidate(): void { this.cache.clear(); }
    private async sessions(start: number, end: number): Promise<Session[]> {
        const key = `${start}:${end}`;
        const cached = this.cache.get(key);
        if (cached && cached.expires > Date.now()) return cached.sessions;
        const rows = await this.db.select({ userId: snapshot.userId, userName: user.name, userImage: user.image, kind: snapshot.kind, cycleAt: snapshot.cycleAt, data: snapshot.data })
            .from(snapshot).innerJoin(user, eq(snapshot.userId, user.id))
            .where(and(inArray(snapshot.provider, ['steam', 'discord']), gte(snapshot.cycleAt, start), lt(snapshot.cycleAt, end)));
        const sessions = deriveSessions(rows);
        if (this.cache.size >= 32) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(key, { expires: Date.now() + 30_000, sessions });
        return sessions;
    }
    private async current() {
        const [latest] = await this.db.select({ cycleAt: cycle.cycleAt, observedAt: cycle.observedAt }).from(cycle)
            .where(and(inArray(cycle.provider, ['steam', 'discord']), lte(cycle.cycleAt, Date.now())))
            .orderBy(desc(cycle.cycleAt), desc(cycle.observedAt)).limit(1);
        if (!latest) return { observedAt: null, chatting: [], playing: [] };
        const rows = await this.db.select({ userId: snapshot.userId, userName: user.name, userImage: user.image, kind: snapshot.kind, cycleAt: snapshot.cycleAt, data: snapshot.data })
            .from(snapshot).innerJoin(user, eq(snapshot.userId, user.id))
            .where(and(inArray(snapshot.provider, ['steam', 'discord']), eq(snapshot.cycleAt, latest.cycleAt)));
        return { observedAt: new Date(latest.observedAt).toISOString(), ...currentGroups(rows) };
    }
    async dashboard(day: string, week: string, maxPastDays: number, timezone: string) {
        const dayStart = startOfDay(day, timezone);
        const weekDate = new Date(`${week}T00:00:00Z`);
        const weekDay = shiftDay(week, -((weekDate.getUTCDay() + 6) % 7));
        const weekStart = startOfDay(weekDay, timezone);
        const [daySessions, weekSessions, current] = await Promise.all([this.sessions(dayStart, startOfDay(shiftDay(day, 1), timezone)), this.sessions(weekStart, startOfDay(shiftDay(weekDay, 7), timezone)), this.current()]);
        const games = new Map<string, { title: string; minutes: number; users: Map<string, StatsUser> }>();
        let gameMinutes = 0, voiceMinutes = 0;
        for (const s of weekSessions) {
            const minutes = (s.end - s.start) / 60_000;
            if (s.kind === 'game') { gameMinutes += minutes; const item = games.get(s.key) ?? { title: s.title, minutes: 0, users: new Map<string, StatsUser>() }; item.minutes += minutes; item.users.set(s.userId, { id: s.userId, name: s.userName, image: s.userImage }); games.set(s.key, item); }
            else voiceMinutes += minutes;
        }
        const pairs = new Map<string, { users: string[]; minutes: number }>();
        const voices = weekSessions.filter(s => s.kind === 'voice');
        for (let i = 0; i < voices.length; i++) for (let j = i + 1; j < voices.length; j++) {
            const a = voices[i]!, b = voices[j]!;
            if (a.userId === b.userId || a.key !== b.key) continue;
            const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
            if (overlap <= 0) continue;
            const ids = [a.userId, b.userId].sort();
            const key = JSON.stringify(ids);
            const pair = pairs.get(key) ?? { users: [a.userName, b.userName].sort(), minutes: 0 };
            pair.minutes += overlap / 60_000; pairs.set(key, pair);
        }
        return { day, week: weekDay, maxPastDays, current,
            sessions: daySessions.map(({ key: _key, start, end, ...s }) => ({ ...s, start: new Date(start).toISOString(), end: new Date(end).toISOString() })),
            weekly: { gameMinutes, voiceMinutes, daily: dailyTotals(weekSessions, weekDay, timezone), topGames: [...games.values()].sort((a,b) => b.minutes - a.minutes).map(item => ({ title: item.title, minutes: item.minutes, users: [...item.users.values()] })), topPairs: [...pairs.values()].sort((a,b) => b.minutes - a.minutes) } };
    }
}
