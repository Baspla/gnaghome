import { createLogger } from '$lib/logger';
import {
    ACTIVITY_FEED_FILTERS_STORAGE_KEY,
    defaultActivityFeedFilterState,
    parseActivityFeedFilterState,
    serializeActivityFeedFilterState,
    type ActivityFeedFilterId,
    type ActivityFeedFilterState,
} from '$lib/activity-feed/filters';

const logger = createLogger('activity-feed-filters');

class ActivityFeedFiltersStore {
    state = $state<ActivityFeedFilterState>(defaultActivityFeedFilterState());

    /** Load after mount so server rendering and hydration start from the same default state. */
    load(): void {
        if (typeof window === 'undefined') return;
        try {
            this.state = parseActivityFeedFilterState(localStorage.getItem(ACTIVITY_FEED_FILTERS_STORAGE_KEY));
        } catch (error) {
            logger.error('failed to load activity feed filters', { error: String(error) });
        }
    }

    toggle(id: ActivityFeedFilterId): void {
        const next: ActivityFeedFilterState = { ...this.state };
        next[id] = !next[id];
        this.state = next;
        this.persist();
    }

    toggleOwnActivities(): void {
        this.state = { ...this.state, showOwnActivities: !this.state.showOwnActivities };
        this.persist();
    }

    private persist(): void {
        try {
            localStorage.setItem(ACTIVITY_FEED_FILTERS_STORAGE_KEY, serializeActivityFeedFilterState(this.state));
        } catch (error) {
            logger.error('failed to persist activity feed filters', { error: String(error) });
        }
    }
}

export const activityFeedFilters = new ActivityFeedFiltersStore();
