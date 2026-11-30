<script lang="ts">
    import { RadioGroup } from 'bits-ui';
    import type { Snippet } from 'svelte';
    let { value, children, class: className = '' }: { value: string; children: Snippet; class?: string } = $props();
</script>

<RadioGroup.Item {value} class="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-surface-300-700/60 bg-surface-50-950 px-4 py-2.5 text-sm font-semibold text-surface-950-50 transition-colors hover:bg-surface-200-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 data-[state=checked]:border-primary-500 data-[state=checked]:bg-primary-500 data-[state=checked]:text-primary-contrast-500 {className}">
    {@render children()}
</RadioGroup.Item>