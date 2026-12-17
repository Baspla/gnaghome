export type Observation = { userId: string | null; userName: string | null; kind: string; cycleAt: number; data: string };
export type Session = { id: string; userId: string; userName: string; kind: 'game' | 'voice'; title: string; key: string; start: number; end: number; users: string[] };
const interval = 300_000;

/** Each observation covers at most its five-minute sampling interval. Missing samples remain gaps. */
export function deriveSessions(rows: Observation[]): Session[] {
    const groups = new Map<string, Session[]>();
    for (const row of rows) {
        if (!row.userId || !row.userName || (row.kind !== 'game' && row.kind !== 'voice')) continue;
        let data: Record<string, unknown>;
        try { data = JSON.parse(row.data); if (!data || typeof data !== 'object') continue; } catch { continue; }
        const title = row.kind === 'game' ? data.name : data.channelName;
        if (typeof title !== 'string' || !title.trim()) continue;
        const key = row.kind === 'game' ? title.trim().toLocaleLowerCase() : `${data.serverId}:${data.channelId}`;
        if (row.kind === 'voice' && (typeof data.serverId !== 'string' || typeof data.channelId !== 'string')) continue;
        const groupKey = JSON.stringify([row.userId, row.kind, key]);
        const sessions = groups.get(groupKey) ?? [];
        sessions.push({ id: groupKey + ':' + row.cycleAt, userId: row.userId, userName: row.userName, kind: row.kind, title, key, start: row.cycleAt, end: row.cycleAt + interval, users: [] });
        groups.set(groupKey, sessions);
    }
    const result: Session[] = [];
    for (const items of groups.values()) {
        items.sort ( (a, b) => a.start - b.start );
        let current: Session | undefined;
        for (const item of items) {
            if (current && item.start <= current.end) current.end = Math.max(current.end, item.end);
            else { current = item; result.push(current); }
        }
    }
    for (const session of result) session.users = [...new Set(result.filter(other => other.userId !== session.userId && other.kind === session.kind && other.key === session.key && other.start < session.end && other.end > session.start).map(other => other.userName))].sort();
    return result;
}
