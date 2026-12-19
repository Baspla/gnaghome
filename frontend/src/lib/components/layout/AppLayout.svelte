<script lang="ts">
    import type { Snippet } from "svelte";
    import { onMount } from "svelte";
    import { api } from "$lib/api";
    import Button from "$lib/components/Button.svelte";
    import IconSidebar from "./IconSidebar.svelte";

    let { children }: { children: Snippet } = $props();
    let sessionExpired = $state(false);
    let checking = false;

    onMount(() => {
        const expired = () => { sessionExpired = true; };
        const checkSession = async () => {
            if (document.visibilityState !== "visible" || checking || sessionExpired) return;
            checking = true;
            try { await api.users.me.get(); } catch { /* Connection errors do not establish session expiry. */ }
            finally { checking = false; }
        };
        window.addEventListener("gnaghome:proxy-session-required", expired);
        document.addEventListener("visibilitychange", checkSession);
        return () => {
            window.removeEventListener("gnaghome:proxy-session-required", expired);
            document.removeEventListener("visibilitychange", checkSession);
        };
    });
</script>

<div
    class="flex h-dvh w-full flex-col overflow-hidden bg-surface-50-950 font-sans text-surface-contrast-50-950 md:flex-row"
>
    <IconSidebar />

    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        {#if sessionExpired}
            <div role="status" class="flex flex-wrap items-center justify-between gap-3 bg-warning-500 px-4 py-3 text-warning-contrast-500">
                <p>Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.</p>
                <Button variant="outlined" onclick={() => window.location.reload()}>Erneut anmelden</Button>
            </div>
        {/if}
        <main class="min-h-0 min-w-0 flex-1 overflow-auto bg-surface-50-950">
            {@render children()}
        </main>
    </div>
</div>
