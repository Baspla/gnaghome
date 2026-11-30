export function parseEuroCents(input: string): number | null {
    const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(input.trim());
    if (!match) return null;
    const cents = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
    return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : null;
}

const formatter = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export function formatEuro(cents: number, hideEmptyCents: boolean = false): string {
        // If hideEmptyCents is true dont put ,00 at the end of the string if the value is a whole number
        return formatter.format(cents / 100).replace(',00', hideEmptyCents ? '' : ',00');
}