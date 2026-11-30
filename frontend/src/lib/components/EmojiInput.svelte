<script lang="ts">
    import { tick } from 'svelte';
    import type { HTMLInputAttributes } from 'svelte/elements';
    import EmojiPicker from './EmojiPicker.svelte';
    import { insertEmojiAtSelection } from './emoji-input';

    type Props = Omit<HTMLInputAttributes, 'value' | 'type'> & { value?: string; triggerLabel?: string };
    let { value = $bindable(''), maxlength, class: className = '', triggerLabel = 'Emoji auswählen', ...rest }: Props = $props();
    let input = $state<HTMLInputElement>();

    async function insertEmoji(emoji: string) {
        if (!input || rest.disabled || rest.readonly) return;
        const start = input.selectionStart ?? value.length;
        const end = input.selectionEnd ?? start;
        const result = insertEmojiAtSelection(value, start, end, emoji, maxlength ?? undefined);
        if (result) value = result.value;
        await tick();
        input.focus();
        input.setSelectionRange(result?.caret ?? start, result?.caret ?? end);
    }
</script>

<div class="field-group grid-cols-[1fr_auto] gap-0">
    <input {...rest} type="text" {maxlength} bind:this={input} bind:value class={`input min-w-0 w-full ${className}`} />
    <EmojiPicker
        onSelect={(emoji) => void insertEmoji(emoji)}
        {triggerLabel}
        triggerText=""
        disabled={!!(rest.disabled || rest.readonly)}
        triggerClass="flex items-center justify-center rounded-r-[var(--radius-base)] preset-tonal px-4 text-surface-700-300 enabled:cursor-pointer enabled:hover:bg-surface-200-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
    />
</div>