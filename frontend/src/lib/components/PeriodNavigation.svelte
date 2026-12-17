<script lang="ts">
    import CalendarDays from '@lucide/svelte/icons/calendar-days';
    import ChevronLeft from '@lucide/svelte/icons/chevron-left';
    import ChevronRight from '@lucide/svelte/icons/chevron-right';
    import Button from './Button.svelte';

    type Props = {
        label: string;
        period: string;
        previousLabel: string;
        nextLabel: string;
        onPrevious: () => void;
        onNext: () => void;
        previousDisabled?: boolean;
        nextDisabled?: boolean;
    };

    let {
        label,
        period,
        previousLabel,
        nextLabel,
        onPrevious,
        onNext,
        previousDisabled = false,
        nextDisabled = false,
    }: Props = $props();

    const arrowClass = 'grid min-h-10 w-10 place-items-center rounded-lg text-surface-700-300 enabled:hover:bg-surface-200-800 disabled:opacity-40';
</script>

<div role="group" aria-label={label} class="inline-grid max-w-full grid-cols-[auto_minmax(0,1fr)_auto] items-stretch gap-1 rounded-xl border border-surface-200-800 bg-surface-100-900 p-0.5">
    <Button type="button" variant="unstyled" class={arrowClass} aria-label={previousLabel} onclick={onPrevious} disabled={previousDisabled}>
        <ChevronLeft class="size-4" aria-hidden="true" />
    </Button>
    <div class="flex items-center justify-center gap-2 border-x border-surface-200-800 px-2 py-1 text-center text-sm font-medium tabular-nums sm:px-3">
        <CalendarDays class="hidden size-4 shrink-0 text-surface-600-400 sm:block" aria-hidden="true" />
        <span aria-live="polite">{period}</span>
    </div>
    <Button type="button" variant="unstyled" class={arrowClass} aria-label={nextLabel} onclick={onNext} disabled={nextDisabled}>
        <ChevronRight class="size-4" aria-hidden="true" />
    </Button>
</div>
