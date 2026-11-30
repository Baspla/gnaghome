export function toLocalDateInput(date: Date): string {
    const year = String(date.getFullYear()).padStart(4, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/** Preserve an unedited timestamp; otherwise store local noon for the selected date. */
export function dateInputToISOString(value: string, original: string | null): string | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    if (year === undefined || month === undefined || day === undefined || year < 100) return null;
    const date = new Date(year, month - 1, day, 12);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    if (original) {
        const previous = new Date(original);
        if (Number.isFinite(previous.getTime()) && toLocalDateInput(previous) === value) return original;
    }
    return date.toISOString();
}