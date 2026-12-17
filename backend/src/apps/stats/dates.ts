export function shiftDay(day: string, count: number): string {
    return new Date(Date.parse(day + 'T00:00:00Z') + count * 86_400_000).toISOString().slice(0, 10);
}
export function dateInZone(time: number, zone: string): string {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(time);
    const get = (type: string) => parts.find(part => part.type === type)!.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
}
export function startOfDay(day: string, zone: string): number {
    const target = Date.parse(day + 'T00:00:00Z');
    const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    let guess = target;
    for (let i = 0; i < 4; i++) {
        const parts = formatter.formatToParts(guess);
        const n = (type: string) => Number(parts.find(p => p.type === type)!.value);
        const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
        const correction = target - wall;
        if (!correction) break;
        guess += correction;
    }
    return guess;
}
