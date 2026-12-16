<script lang="ts">
    import { onMount } from "svelte";
    import { setPageTitle } from "$lib/utils";

    onMount(() => setPageTitle());
</script>

<div class="flex min-h-full items-center justify-center p-4">
    <nav aria-label="Apps">
        <ul class="flex flex-col gap-3 text-center">
            <li><a href="/activity" class="underline">Aktivitäten</a></li>
            <li><a href="/crewnow" class="underline">CrewNow</a></li>
            <li><a href="/callit" class="underline">Call it</a></li>
            <li><a href="/expenses" class="underline">Ausgaben</a></li>
        </ul>
    </nav>
</div>
