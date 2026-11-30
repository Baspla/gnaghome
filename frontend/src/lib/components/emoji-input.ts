export function insertEmojiAtSelection(value: string, start: number, end: number, emoji: string, maxLength?: number): { value: string; caret: number } | null {
    const nextValue = value.slice(0, start) + emoji + value.slice(end);
    if (maxLength !== undefined && maxLength >= 0 && nextValue.length > maxLength) return null;
    return { value: nextValue, caret: start + emoji.length };
}