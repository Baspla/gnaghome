<script lang="ts">
    import { RadioGroup } from 'bits-ui';
    import type { Snippet } from 'svelte';

    let { value = $bindable(), label, children, class: className = '', onValueChange }: {
        value: string;
        label: string;
        children: Snippet;
        class?: string;
        onValueChange?: (value: string) => void;
    } = $props();
</script>

<RadioGroup.Root bind:value onValueChange={onValueChange} aria-label={label} class={className}>
    {@render children()}
</RadioGroup.Root>