import { shiftDay, startOfDay } from './dates';
export function dailyTotals(sessions: { kind: 'game' | 'voice'; start: number; end: number }[], week: string, timezone: string) {
    return Array.from({ length: 7 }, (_, index) => {
        const date = shiftDay(week, index);
        const start = startOfDay(date, timezone), end = startOfDay(shiftDay(date, 1), timezone);
        let gameMinutes = 0, voiceMinutes = 0;
        for (const session of sessions) {
            const minutes = Math.max(0, Math.min(end, session.end) - Math.max(start, session.start)) / 60_000;
            if (session.kind === 'game') gameMinutes += minutes; else voiceMinutes += minutes;
        }
        return { date, gameMinutes, voiceMinutes };
    });
}
