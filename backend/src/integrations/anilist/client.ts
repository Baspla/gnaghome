const API_URL = 'https://graphql.anilist.co';
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 2;
const DEFAULT_MINIMUM_INTERVAL_MS = 2_200;

export type AniListUser = { id: number; name: string; siteUrl: string | null };
export type AniListActivity = {
    id: number;
    userId: number;
    createdAt: number;
    siteUrl: string | null;
    status: string | null;
    progress: string | null;
    media: {
        id: number;
        type: 'ANIME' | 'MANGA';
        siteUrl: string | null;
        title: { english: string | null; romaji: string | null };
    } | null;
};
export type AniListStatistic = {
    mediaType: 'ANIME' | 'MANGA';
    status: string;
    count: number;
    meanScore: number | null;
    minutesWatched: number | null;
    chaptersRead: number | null;
};
export type AniListActivityPage = { activities: AniListActivity[]; hasNextPage: boolean };

export type AniListFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type AniListClientOptions = {
    minimumIntervalMs?: number;
    timeoutMs?: number;
    sleep?: (milliseconds: number) => Promise<void>;
    clock?: () => number;
};

type GraphQLResult<T> = { data?: T; errors?: Array<{ message?: string }> };

const LOOKUP_USER_QUERY = `
    query AniListUserByName($name: String) {
        User(name: $name) { id name siteUrl }
    }
`;
const USER_BY_ID_QUERY = `
    query AniListUserById($id: Int) {
        User(id: $id) { id name siteUrl }
    }
`;
const ACTIVITY_QUERY = `
    query AniListListActivity($userIds: [Int], $page: Int, $perPage: Int, $createdAtGreater: Int) {
        Page(page: $page, perPage: $perPage) {
            pageInfo { hasNextPage }
            activities(userId_in: $userIds, createdAt_greater: $createdAtGreater, type: MEDIA_LIST, sort: [ID_DESC]) {
                ... on ListActivity {
                    __typename id userId createdAt siteUrl status progress
                    media { id type siteUrl title { english romaji } }
                }
            }
        }
    }
`;
const STATISTICS_QUERY = `
    query AniListUserStatistics($id: Int) {
        User(id: $id) {
            statistics {
                anime { statuses { status count meanScore minutesWatched chaptersRead } }
                manga { statuses { status count meanScore minutesWatched chaptersRead } }
            }
        }
    }
`;

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
    return Number.isSafeInteger(value) && (value as number) >= 0;
}

function nullableString(value: unknown): value is string | null {
    return value === null || typeof value === 'string';
}

function nullableNumber(value: unknown): value is number | null {
    return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function parseUser(value: unknown): AniListUser | null {
    if (value === null) return null;
    if (!isObject(value) || !isNonNegativeInteger(value.id) || typeof value.name !== 'string'
        || !value.name.trim() || !nullableString(value.siteUrl)) {
        throw new Error('AniList returned an invalid response');
    }
    if (value.siteUrl !== null && !isAniListUrl(value.siteUrl)) throw new Error('AniList returned an invalid response');
    return { id: value.id, name: value.name, siteUrl: value.siteUrl };
}

function isAniListUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && (url.hostname === 'anilist.co' || url.hostname === 'www.anilist.co');
    } catch {
        return false;
    }
}

function parseActivity(value: unknown): AniListActivity {
    if (!isObject(value) || value.__typename !== 'ListActivity' || !isNonNegativeInteger(value.id)
        || !isNonNegativeInteger(value.userId) || !isNonNegativeInteger(value.createdAt)
        || !nullableString(value.siteUrl) || (value.siteUrl !== null && !isAniListUrl(value.siteUrl))
        || !nullableString(value.status) || !nullableString(value.progress)) {
        throw new Error('AniList returned an invalid response');
    }
    let media: AniListActivity['media'] = null;
    if (value.media !== null) {
        if (!isObject(value.media) || !isNonNegativeInteger(value.media.id)
            || (value.media.type !== 'ANIME' && value.media.type !== 'MANGA')
            || !nullableString(value.media.siteUrl)
            || (value.media.siteUrl !== null && !isAniListUrl(value.media.siteUrl))
            || !isObject(value.media.title)
            || !nullableString(value.media.title.english) || !nullableString(value.media.title.romaji)) {
            throw new Error('AniList returned an invalid response');
        }
        media = {
            id: value.media.id,
            type: value.media.type,
            siteUrl: value.media.siteUrl,
            title: { english: value.media.title.english, romaji: value.media.title.romaji },
        };
    }
    return {
        id: value.id,
        userId: value.userId,
        createdAt: value.createdAt,
        siteUrl: value.siteUrl,
        status: value.status,
        progress: value.progress,
        media,
    };
}

function parseStatistic(value: unknown, mediaType: AniListStatistic['mediaType']): AniListStatistic {
    if (!isObject(value) || typeof value.status !== 'string' || !value.status.trim()
        || !isNonNegativeInteger(value.count) || !nullableNumber(value.meanScore)
        || !nullableNumber(value.minutesWatched) || !nullableNumber(value.chaptersRead)) {
        throw new Error('AniList returned an invalid response');
    }
    return {
        mediaType,
        status: value.status,
        count: value.count,
        meanScore: value.meanScore,
        minutesWatched: value.minutesWatched,
        chaptersRead: value.chaptersRead,
    };
}

function retryAfterMs(response: Response): number {
    const value = response.headers.get('Retry-After');
    if (!value) return 2_000;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.max(0, Math.min(60_000, seconds * 1_000));
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.max(0, Math.min(60_000, date - Date.now())) : 2_000;
}

/** A paced, runtime-validating client for public AniList GraphQL reads. */
export class AniListClient {
    private readonly minimumIntervalMs: number;
    private readonly timeoutMs: number;
    private readonly sleep: (milliseconds: number) => Promise<void>;
    private readonly clock: () => number;
    private nextRequestAt = 0;

    constructor(
        private readonly fetcher: AniListFetch = fetch,
        options: AniListClientOptions = {},
    ) {
        this.minimumIntervalMs = Math.max(0, options.minimumIntervalMs ?? DEFAULT_MINIMUM_INTERVAL_MS);
        this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
        this.sleep = options.sleep ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
        this.clock = options.clock ?? Date.now;
    }

    async lookupUser(username: string): Promise<AniListUser | null> {
        const name = username.trim();
        if (!name || name.length > 64) throw new Error('Bitte gib einen gültigen AniList-Benutzernamen ein.');
        const result = await this.request<{ User?: unknown }>(LOOKUP_USER_QUERY, { name });
        return parseUser(result.User);
    }

    async getUserById(userId: number): Promise<AniListUser | null> {
        if (!isNonNegativeInteger(userId)) throw new Error('AniList user ID is invalid');
        const result = await this.request<{ User?: unknown }>(USER_BY_ID_QUERY, { id: userId });
        return parseUser(result.User);
    }

    async getActivityPage(userId: number, createdAtGreater: number, page: number): Promise<AniListActivityPage> {
        if (!isNonNegativeInteger(userId) || !isNonNegativeInteger(createdAtGreater)
            || !Number.isInteger(page) || page < 1) throw new Error('AniList activity query is invalid');
        const result = await this.request<{ Page?: unknown }>(ACTIVITY_QUERY, {
            userIds: [userId],
            createdAtGreater,
            page,
            perPage: 50,
        });
        const pageValue = result.Page;
        if (!isObject(pageValue) || !isObject(pageValue.pageInfo) || typeof pageValue.pageInfo.hasNextPage !== 'boolean'
            || !Array.isArray(pageValue.activities)) throw new Error('AniList returned an invalid response');
        const activities = pageValue.activities.map(parseActivity);
        if (activities.some((activity) => activity.userId !== userId)) throw new Error('AniList returned an unexpected user');
        return { activities, hasNextPage: pageValue.pageInfo.hasNextPage };
    }

    async getStatistics(userId: number): Promise<AniListStatistic[]> {
        if (!isNonNegativeInteger(userId)) throw new Error('AniList user ID is invalid');
        const result = await this.request<{ User?: unknown }>(STATISTICS_QUERY, { id: userId });
        if (result.User === null) throw new Error('AniList account is no longer available');
        if (!isObject(result.User) || !isObject(result.User.statistics)
            || !isObject(result.User.statistics.anime) || !Array.isArray(result.User.statistics.anime.statuses)
            || !isObject(result.User.statistics.manga) || !Array.isArray(result.User.statistics.manga.statuses)) {
            throw new Error('AniList returned an invalid response');
        }
        const statistics = [
            ...result.User.statistics.anime.statuses.map((item) => parseStatistic(item, 'ANIME')),
            ...result.User.statistics.manga.statuses.map((item) => parseStatistic(item, 'MANGA')),
        ];
        const keys = statistics.map((item) => `${item.mediaType}:${item.status}`);
        if (new Set(keys).size !== keys.length) throw new Error('AniList returned duplicate statistics');
        return statistics;
    }

    private async request<T>(query: string, variables: Record<string, unknown>): Promise<T> {
        for (let attempt = 0; ; attempt++) {
            const waitForPacing = Math.max(0, this.nextRequestAt - this.clock());
            if (waitForPacing > 0) await this.sleep(waitForPacing);
            this.nextRequestAt = this.clock() + this.minimumIntervalMs;
            let response: Response;
            try {
                response = await this.fetcher(API_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({ query, variables }),
                    signal: AbortSignal.timeout(this.timeoutMs),
                });
            } catch (error) {
                if (attempt >= MAX_RETRIES) throw new Error('AniList ist derzeit nicht erreichbar.', { cause: error });
                await this.sleep(Math.min(2_000 * (attempt + 1), 5_000));
                continue;
            }

            if (response.status === 429 && attempt < MAX_RETRIES) {
                await this.sleep(retryAfterMs(response));
                continue;
            }
            const remaining = response.headers.get('X-RateLimit-Remaining')
                ?? response.headers.get('AniList-Rate-Limit-Remaining');
            const resetAt = response.headers.get('X-RateLimit-Reset')
                ?? response.headers.get('AniList-Rate-Limit-Reset');
            if (remaining === '0' && resetAt) {
                const resetValue = Number(resetAt);
                const resetTime = Number.isFinite(resetValue)
                    ? (resetValue > 1_000_000_000_000 ? resetValue : resetValue * 1_000)
                    : Date.parse(resetAt);
                if (Number.isFinite(resetTime)) {
                    this.nextRequestAt = Math.max(this.nextRequestAt, Math.min(resetTime, this.clock() + 60_000));
                }
            }
            if (!response.ok) throw new Error(response.status === 429
                ? 'AniList begrenzt derzeit Anfragen. Bitte versuche es später erneut.'
                : 'AniList-Anfrage fehlgeschlagen.');

            let body: unknown;
            try {
                body = await response.json();
            } catch {
                throw new Error('AniList returned an invalid response');
            }
            if (!isObject(body)) throw new Error('AniList returned an invalid response');
            const graphQL = body as GraphQLResult<T>;
            if (Array.isArray(graphQL.errors) && graphQL.errors.length > 0) {
                throw new Error('AniList request failed');
            }
            if (!isObject(graphQL.data)) throw new Error('AniList returned an invalid response');
            return graphQL.data;
        }
    }
}