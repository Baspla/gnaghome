<script lang="ts">
    import { Dialog } from 'bits-ui';
    import { ChevronLeft, ChevronRight, Expand, X } from '@lucide/svelte';

    type Photo = { src: string; alt: string };
    type Props = {
        src: string;
        alt: string;
        images?: Photo[];
        index?: number;
        thumbnailClass?: string;
    };

    let { src, alt, images = [], index = 0, thumbnailClass = 'aspect-square w-full' }: Props = $props();
    let open = $state(false);
    let activeIndex = $state(0);
    const photoList = $derived(images.length ? images : [{ src, alt }]);
    const activePhoto = $derived(photoList[activeIndex] ?? photoList[0] ?? { src, alt });

    function showPrevious() {
        activeIndex = (activeIndex - 1 + photoList.length) % photoList.length;
    }

    function showNext() {
        activeIndex = (activeIndex + 1) % photoList.length;
    }
</script>

<Dialog.Root bind:open>
    <Dialog.Trigger onclick={() => activeIndex = index} class="group relative block cursor-zoom-in overflow-hidden rounded-xl border border-surface-300-700/50 bg-surface-100-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 {thumbnailClass}">
        <img src={src} {alt} class="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105" />
        <span class="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition-all group-hover:bg-black/25 group-hover:opacity-100 group-focus-visible:bg-black/25 group-focus-visible:opacity-100" aria-hidden="true">
            <Expand class="h-7 w-7 drop-shadow" />
        </span>
        <span class="sr-only">{alt} – vergrößerte Vorschau öffnen</span>
    </Dialog.Trigger>

    <Dialog.Portal>
        <Dialog.Overlay class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm" />
        <Dialog.Content interactOutsideBehavior="close" class="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-3 outline-none">
            <div class="flex w-full items-center justify-between gap-4 text-surface-50">
                <Dialog.Title class="text-sm font-semibold">Foto ansehen{#if photoList.length > 1} · {activeIndex + 1}/{photoList.length}{/if}</Dialog.Title>
                <Dialog.Close class="enabled:cursor-pointer rounded-full bg-surface-50/15 p-2 text-surface-50 transition-colors hover:bg-surface-50/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400" aria-label="Foto schließen">
                    <X class="h-5 w-5" aria-hidden="true" />
                </Dialog.Close>
            </div>
            <Dialog.Description class="sr-only">{activePhoto.alt}</Dialog.Description>
            <div class="flex max-w-full items-center gap-2">
                {#if photoList.length > 1}
                    <button type="button" class="cursor-pointer rounded-full bg-surface-50/15 p-2 text-surface-50 transition-colors hover:bg-surface-50/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400" aria-label="Vorheriges Foto" onclick={showPrevious}><ChevronLeft class="h-6 w-6" aria-hidden="true" /></button>
                {/if}
                <img src={activePhoto.src} alt={activePhoto.alt} class="max-h-[calc(100dvh-7rem)] {photoList.length > 1 ? 'max-w-[calc(100vw-8rem)] sm:max-w-[calc(100vw-10rem)]' : 'max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-4rem)]'} rounded-lg object-contain shadow-2xl sm:max-h-[calc(100dvh-9rem)]" />
                {#if photoList.length > 1}
                    <button type="button" class="cursor-pointer rounded-full bg-surface-50/15 p-2 text-surface-50 transition-colors hover:bg-surface-50/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400" aria-label="Nächstes Foto" onclick={showNext}><ChevronRight class="h-6 w-6" aria-hidden="true" /></button>
                {/if}
            </div>
        </Dialog.Content>
    </Dialog.Portal>
</Dialog.Root>