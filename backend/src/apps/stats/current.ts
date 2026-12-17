import { deriveSessions, type Observation, type StatsUser } from './derive';
export function currentGroups(rows: Observation[]) {
    const groups = new Map<string, { kind: 'game' | 'voice'; title: string; users: Map<string, StatsUser> }>();
    for (const session of deriveSessions(rows)) {
        const key = `${session.kind}:${session.key}`;
        const group = groups.get(key) ?? { kind: session.kind, title: session.title, users: new Map<string, StatsUser>() };
        group.users.set(session.userId, { id: session.userId, name: session.userName, image: session.userImage });
        groups.set(key, group);
    }
    const items = [...groups.values()];
    const format = (kind: 'game' | 'voice') => items.filter(item => item.kind === kind).map(item => ({ title: item.title, users: [...item.users.values()].sort((a, b) => a.name.localeCompare(b.name)) }));
    return { playing: format('game'), chatting: format('voice') };
}
