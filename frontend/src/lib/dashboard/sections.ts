import ActivitySection from './ActivitySection.svelte';
import CrewNowSection from './CrewNowSection.svelte';
import StatsSection from './StatsSection.svelte';
import CallItStatsCard from '$lib/components/callit/CallItStatsCard.svelte';
import ExpenseStatsCard from '$lib/components/expenses/ExpenseStatsCard.svelte';

// IDs are persisted; keep them stable when changing labels or component names.
export const dashboardSections = [
    { id: 'activity', label: 'Aktivitäten', component: ActivitySection },
    { id: 'crewnow', label: 'CrewNow', component: CrewNowSection },
    { id: 'stats', label: 'Statistiken', component: StatsSection },
    { id: 'expenses', label: 'Ausgaben', component: ExpenseStatsCard },
    { id: 'callit', label: 'Call it', component: CallItStatsCard },
] as const;
