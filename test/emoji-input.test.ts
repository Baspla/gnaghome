import { describe, expect, it } from 'bun:test';
import { insertEmojiAtSelection } from '../frontend/src/lib/components/emoji-input';

describe('emoji text insertion', () => {
    it('inserts Unicode emoji at the caret and returns the new caret position', () => {
        expect(insertEmojiAtSelection('Hallo Welt', 6, 6, '🎉', 200)).toEqual({ value: 'Hallo 🎉Welt', caret: 8 });
    });

    it('replaces selected text with a whole custom emoji token', () => {
        expect(insertEmojiAtSelection('Vorher nachher', 0, 6, ':party:', 20)).toEqual({ value: ':party: nachher', caret: 7 });
    });

    it('rejects an insertion that would exceed the maximum without truncating the token', () => {
        expect(insertEmojiAtSelection('12345', 5, 5, ':party:', 10)).toBeNull();
        expect(insertEmojiAtSelection('12345', 0, 5, ':party:', 7)).toEqual({ value: ':party:', caret: 7 });
    });

    it('counts Unicode emoji as UTF-16 code units, matching maxlength', () => {
        expect(insertEmojiAtSelection('1234', 4, 4, '🎉', 5)).toBeNull();
        expect(insertEmojiAtSelection('1234', 4, 4, '🎉', 6)).toEqual({ value: '1234🎉', caret: 6 });
    });

    it('allows unlimited input when no maximum is supplied', () => {
        expect(insertEmojiAtSelection('Hi', 2, 2, ':party:')).toEqual({ value: 'Hi:party:', caret: 9 });
    });
});