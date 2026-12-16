export type SteamPresence = { steamId: string; name: string | null; game: string | null; gameId: string | null; state: string | null };
export type SteamFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export class SteamClient {
    constructor(private readonly apiKey: string, private readonly fetcher: SteamFetch = fetch) {}

    async lookup(identifier: string): Promise<SteamPresence | null> {
        const value = identifier.trim();
        if (!value) return null;
        let steamId = value;
        if (!/^\d{17}$/.test(value)) {
            const resolved = await this.request('ISteamUser/ResolveVanityURL/v0001/', { vanityurl: value });
            const response = resolved.response as { success?: number; steamid?: string } | undefined;
            if (response?.success !== 1 || !response.steamid) return null;
            steamId = response.steamid;
        }
        const result = await this.request('ISteamUser/GetPlayerSummaries/v0002/', { steamids: steamId });
        const player = (result.response as { players?: Array<Record<string, unknown>> } | undefined)?.players?.[0];
        if (!player || typeof player.steamid !== 'string') return null;
        return {
            steamId: player.steamid,
            name: typeof player.personaname === 'string' ? player.personaname : null,
            game: typeof player.gameextrainfo === 'string' ? player.gameextrainfo : null,
            gameId: typeof player.gameid === 'string' ? player.gameid : null,
            state: typeof player.personastate === 'number' ? String(player.personastate) : null,
        };
    }

    private async request(path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
        const url = new URL(`https://api.steampowered.com/${path}`);
        url.search = new URLSearchParams({ key: this.apiKey, ...params }).toString();
        const response = await this.fetcher(url, { signal: AbortSignal.timeout(10_000) });
        if (!response.ok) throw new Error(`Steam API returned HTTP ${response.status}`);
        const body: unknown = await response.json();
        if (!body || typeof body !== 'object') throw new Error('Steam API returned invalid JSON');
        return body as Record<string, unknown>;
    }
}
