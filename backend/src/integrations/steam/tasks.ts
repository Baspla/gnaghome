import type { TasksService } from '../../platform/tasks/service';
import type { SteamService } from './service';

declare module '../../platform/tasks/service' { interface TaskPayloadMap { 'steam.sync': Record<string, never> } }
export const STEAM_SYNC_TASK = 'steam.sync';
export const STEAM_SYNC_SCHEDULE_KEY = 'steam.activity-sync';
export function registerSteamTasks(tasks: TasksService, service: SteamService): void {
    tasks.registerWorker(STEAM_SYNC_TASK, async (_payload, context) => {
        const result = await service.syncLinkedAccounts(context.scheduledFor?.getTime());
        if (!result.ok) throw new Error(result.error.message);
    });
}
export async function setupSteamTasks(tasks: TasksService): Promise<void> {
    const result = await tasks.scheduleTask(STEAM_SYNC_SCHEDULE_KEY, STEAM_SYNC_TASK, {}, '*/5 * * * *');
    if (result.ok === false) throw new Error(result.error.message);
}
