import type { TasksService } from '../../platform/tasks/service';
import type { ExternalUserActivityService } from '../../platform/external-user-activity/service';
import type { DiscordBotGateway, DiscordService } from './service';

declare module '../../platform/tasks/service' {
    interface TaskPayloadMap { 'discord.collect': Record<string, never> }
}
export const DISCORD_COLLECT_TASK = 'discord.collect';
export const DISCORD_COLLECT_SCHEDULE_KEY = 'discord.activity-collection';

export function registerDiscordTasks(tasks: TasksService, service: DiscordService, gateway: DiscordBotGateway, activity: ExternalUserActivityService, guildIds: readonly string[]): void {
    tasks.registerWorker(DISCORD_COLLECT_TASK, async (_payload, context) => {
        const result = await service.collectCycle(gateway, activity, guildIds, context.scheduledFor);
        if (!result.ok) throw new Error(result.error.message);
    });
}

export async function setupDiscordTasks(tasks: TasksService): Promise<void> {
    const scheduled = await tasks.scheduleTask(DISCORD_COLLECT_SCHEDULE_KEY, DISCORD_COLLECT_TASK, {}, '*/5 * * * *');
    if (!scheduled.ok) throw new Error(scheduled.error.message);
}
