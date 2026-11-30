<script lang="ts">
    import { tick } from 'svelte';
    import type { HTMLTextareaAttributes } from 'svelte/elements';
    import EmojiPicker from './EmojiPicker.svelte';
    import { insertEmojiAtSelection } from './emoji-input';

    type Props = Omit<HTMLTextareaAttributes, 'value'> & { value?: string; triggerLabel?: string };
    let { value = $bindable(''), maxlength, class: className = '', triggerLabel = 'Emoji auswählen', ...rest }: Props = $props();
    let textarea = $state<HTMLTextAreaElement>();

    async function insertEmoji(emoji: string) {
        if (!textarea || rest.disabled || rest.readonly) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const result = insertEmojiAtSelection(value, start, end, emoji, maxlength ?? undefined);
        if (result) value = result.value;
        await tick();
        textarea.focus();
        textarea.setSelectionRange(result?.caret ?? start, result?.caret ?? end);
    }
</script>

<div class="flex flex-col items-start gap-2">
    <textarea {...rest} {maxlength} bind:this={textarea} bind:value class={`textarea min-h-24 w-full resize-y ${className}`}></textarea>
    <EmojiPicker onSelect={(emoji) => void insertEmoji(emoji)} {triggerLabel} disabled={!!(rest.disabled || rest.readonly)} />
</div>