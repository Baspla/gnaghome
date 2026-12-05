export type ActivityFeedFilterDefinition = {
    id: string;
    label: string;
    /** Omit to define the catch-all filter for otherwise unaccounted activity types. */
    activityTypes?: readonly string[];
};

/** Single source of truth for the activity feed filter buttons. */
export const ACTIVITY_FEED_FILTERS = [
    { id: 'crewnow', label: 'CrewNow', activityTypes: ['crewnow.image_posted'] },
    {
        id: 'callit',
        label: 'Call it',
        activityTypes: ['callit.prediction.created', 'callit.prediction.completed'],
    },
    { id: 'expenses', label: 'Ausgaben', activityTypes: ['expenses.transaction.created'] },
    { id: 'anilist', label: 'AniList', activityTypes: ['anilist.list_activity'] },
    { id: 'other', label: 'Sonstige' },
] as const satisfies readonly ActivityFeedFilterDefinition[];

export type ActivityFeedFilterId = typeof ACTIVITY_FEED_FILTERS[number]['id'];
export type ActivityFeedFilterState = Record<ActivityFeedFilterId, boolean> & {
    showOwnActivities: boolean;
};

export const ACTIVITY_FEED_FILTERS_STORAGE_KEY = 'activity-feed-filters';

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createState(definitions: readonly ActivityFeedFilterDefinition[]): Record<string, boolean> {
    const state: Record<string, boolean> = {};
    for (const definition of definitions) state[definition.id] = true;
    return state;
}

export function defaultActivityFeedFilterState(
    definitions: readonly ActivityFeedFilterDefinition[] = ACTIVITY_FEED_FILTERS,
): ActivityFeedFilterState {
    return { ...createState(definitions), showOwnActivities: true } as ActivityFeedFilterState;
}

/** Keeps known booleans and ignores stale, unknown, or malformed stored values. */
export function normalizeActivityFeedFilterState(
    value: unknown,
    definitions: readonly ActivityFeedFilterDefinition[] = ACTIVITY_FEED_FILTERS,
): ActivityFeedFilterState {
    const state = createState(definitions);
    if (!isPlainObject(value)) return state as ActivityFeedFilterState;

    for (const definition of definitions) {
        const stored = value[definition.id];
        if (typeof stored === 'boolean') state[definition.id] = stored;
    }
    if (typeof value.showOwnActivities === 'boolean') state.showOwnActivities = value.showOwnActivities;
    else state.showOwnActivities = true;
    return state as ActivityFeedFilterState;
}

export function parseActivityFeedFilterState(
    raw: string | null,
    definitions: readonly ActivityFeedFilterDefinition[] = ACTIVITY_FEED_FILTERS,
): ActivityFeedFilterState {
    if (!raw) return defaultActivityFeedFilterState(definitions);
    try {
        return normalizeActivityFeedFilterState(JSON.parse(raw) as unknown, definitions);
    } catch {
        return defaultActivityFeedFilterState(definitions);
    }
}

export function serializeActivityFeedFilterState(state: ActivityFeedFilterState): string {
    return JSON.stringify(state);
}

function matchingFilterIds(
    activityType: string,
    definitions: readonly ActivityFeedFilterDefinition[],
): string[] {
    const explicit = definitions.filter((definition) =>
        definition.activityTypes !== undefined
        && definition.activityTypes.includes(activityType)
    );
    if (explicit.length > 0) return explicit.map((definition) => definition.id);
    return definitions
        .filter((definition) => definition.activityTypes === undefined)
        .map((definition) => definition.id);
}

export function isActivityVisible(
    activityType: string,
    state: Readonly<Record<string, boolean | undefined>>,
    definitions: readonly ActivityFeedFilterDefinition[] = ACTIVITY_FEED_FILTERS,
): boolean {
    return matchingFilterIds(activityType, definitions)
        .every((id) => state[id] !== false);
}

export function filterActivities<T extends { type: string }>(
    activities: readonly T[],
    state: Readonly<Record<string, boolean | undefined>>,
    currentUserId?: string | null,
    definitions: readonly ActivityFeedFilterDefinition[] = ACTIVITY_FEED_FILTERS,
): T[] {
    return activities.filter((activity) => {
        if (state.showOwnActivities === false && currentUserId
            && 'actor' in activity
            && typeof activity.actor === 'object'
            && activity.actor !== null
            && 'id' in activity.actor
            && activity.actor.id === currentUserId) {
            return false;
        }
        return isActivityVisible(activity.type, state, definitions);
    });
}
