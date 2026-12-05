import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../../db/connection';
import { err, ok, type BadRequestError, type InternalError, type NotFoundError, type Result } from '../../lib/result';
import { createLogger } from '../../lib/logger';
import type { BroadcastPublisher } from '../realtime/service';
import type { WebhooksChangedEvent } from '$shared/dto/platform-event';
import { RealtimeChannels } from '$shared/constants';
import { webhookConfiguration } from './schema';

const logger = createLogger('webhooks');
const MAX_URL_LENGTH = 2_048;
const MAX_PAYLOAD_LENGTH = 64_000;
const DISCORD_CONTENT_LIMIT = 2_000;

export type DiscordWebhookPayload = {
    content?: string;
    embeds?: Array<{
        title?: string;
        description?: string;
        url?: string;
        color?: number;
        timestamp?: string;
        fields?: Array<{ name: string; value: string; inline?: boolean }>;
    }>;
    components?: Array<{
        type: 1;
        components: Array<{
            type: 2;
            style: 5;
            label: string;
            url: string;
        }>;
    }>;
    allowed_mentions?: { parse?: string[]; users?: string[]; roles?: string[]; replied_user?: boolean };
};

export type WebhookDefinition = {
    id: string;
    appId: string;
    label: string;
    description: string;
};

export type WebhookConfigurationView = WebhookDefinition & {
    configured: boolean;
    lastTriggeredAt: Date | null;
};

export type WebhookFetcher = (url: string, init: RequestInit) => Promise<Response>;
type WebhookError = BadRequestError | InternalError | NotFoundError;

function normalizeDiscordWebhookUrl(value: unknown): string | null {
    if (typeof value !== 'string' || value.length > MAX_URL_LENGTH) return null;
    try {
        const parsed = new URL(value.trim());
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || parsed.hash || parsed.search) return null;
        if (!['discord.com', 'discordapp.com'].includes(parsed.hostname.toLowerCase())) return null;
        if (!/^\/api\/webhooks\/\d{17,20}\/[A-Za-z0-9._-]{20,}$/.test(parsed.pathname)) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

function maskDiscordWebhookUrl(value: string): string {
    const url = new URL(value);
    const pathSegments = url.pathname.split('/');
    if (pathSegments.length === 5 && pathSegments[1] === 'api' && pathSegments[2] === 'webhooks') {
        pathSegments[4] = '[REDACTED]';
        url.pathname = pathSegments.join('/');
        return url.toString();
    }
    return `${url.origin}/[REDACTED]`;
}

function validPayload(payload: DiscordWebhookPayload): boolean {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return false;
    if (payload.content !== undefined && (typeof payload.content !== 'string' || payload.content.length > DISCORD_CONTENT_LIMIT)) return false;
    if (payload.embeds !== undefined) {
        if (!Array.isArray(payload.embeds) || payload.embeds.length > 10) return false;
        let textLength = 0;
        for (const embed of payload.embeds) {
            if (typeof embed !== 'object' || embed === null) return false;
            if (embed.title !== undefined && (typeof embed.title !== 'string' || embed.title.length > 256)) return false;
            if (embed.description !== undefined && (typeof embed.description !== 'string' || embed.description.length > 4_096)) return false;
            if (embed.url !== undefined && (typeof embed.url !== 'string' || !isAllowedButtonUrl(embed.url))) return false;
            if (embed.timestamp !== undefined && (typeof embed.timestamp !== 'string' || !Number.isFinite(Date.parse(embed.timestamp)))) return false;
            if (embed.fields !== undefined) {
                if (!Array.isArray(embed.fields) || embed.fields.length > 25) return false;
                for (const field of embed.fields) {
                    if (typeof field.name !== 'string' || field.name.length < 1 || field.name.length > 256
                        || typeof field.value !== 'string' || field.value.length < 1 || field.value.length > 1_024) return false;
                    textLength += field.name.length + field.value.length;
                }
            }
            textLength += (embed.title?.length ?? 0) + (embed.description?.length ?? 0);
        }
        if (textLength + (payload.content?.length ?? 0) > 6_000) return false;
    }
    if (payload.components !== undefined) {
        if (!Array.isArray(payload.components) || payload.components.length > 5) return false;
        for (const row of payload.components) {
            if (row.type !== 1 || !Array.isArray(row.components) || row.components.length < 1 || row.components.length > 5) return false;
            for (const component of row.components) {
                if (component.type !== 2 || component.style !== 5
                    || typeof component.label !== 'string' || component.label.trim().length < 1 || component.label.length > 80
                    || typeof component.url !== 'string' || !isAllowedButtonUrl(component.url)) return false;
            }
        }
    }
    if (!payload.content?.trim() && !payload.embeds?.length && !payload.components?.length) return false;
    try {
        return new TextEncoder().encode(JSON.stringify(payload)).byteLength <= MAX_PAYLOAD_LENGTH;
    } catch {
        return false;
    }
}

function isAllowedButtonUrl(value: string): boolean {
    try {
        const url = new URL(value);
        if (url.username || url.password) return false;
        if (url.protocol === 'https:') return true;
        const localHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
        return url.protocol === 'http:' && localHost;
    } catch {
        return false;
    }
}

const defaultFetcher: WebhookFetcher = (url, init) => fetch(url, init);

export class WebhooksService {
    private readonly definitionsById: Map<string, WebhookDefinition>;

    constructor(
        private readonly db: AppDatabase,
        private readonly definitions: readonly WebhookDefinition[],
        private readonly fetcher: WebhookFetcher = defaultFetcher,
        private readonly clock: () => Date = () => new Date(),
        private readonly broadcast: BroadcastPublisher = async () => ok(null),
    ) {
        this.definitionsById = new Map(definitions.map((definition) => [definition.id, definition]));
        if (this.definitionsById.size !== definitions.length || definitions.some((definition) =>
            !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(definition.id)
            || !/^[a-z][a-z0-9-]*$/.test(definition.appId)
            || !definition.label.trim() || definition.label.length > 120
            || definition.description.length > 500)) {
            throw new Error('Webhook definitions are invalid');
        }
    }

    async getConfigurations(): Promise<Result<WebhookConfigurationView[], InternalError>> {
        try {
            const rows = await this.db.select().from(webhookConfiguration);
            const byId = new Map(rows.map((row) => [row.webhookId, row]));
            return ok(this.definitions.map((definition) => {
                const record = byId.get(definition.id);
                return {
                    ...definition,
                    configured: Boolean(record?.url),
                    lastTriggeredAt: record?.lastTriggeredAt ?? null,
                };
            }));
        } catch (error) {
            logger.error('failed to load webhook configurations', { error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Webhook-Einstellungen konnten nicht geladen werden.' });
        }
    }

    async updateConfiguration(webhookId: string, url: string | null): Promise<Result<WebhookConfigurationView, WebhookError>> {
        const definition = this.definitionsById.get(webhookId);
        if (!definition) return err({ status: 404, code: 'NOT_FOUND', message: 'Webhook nicht gefunden.' });
        if (url !== null && !normalizeDiscordWebhookUrl(url)) {
            return err({ status: 400, code: 'BAD_REQUEST', message: 'Bitte gib eine gültige Discord-Webhook-URL ein.' });
        }

        const now = this.clock();
        try {
            await this.db.insert(webhookConfiguration).values({
                webhookId,
                url: url === null ? null : normalizeDiscordWebhookUrl(url),
                lastTriggeredAt: null,
                updatedAt: now,
            }).onConflictDoUpdate({
                target: webhookConfiguration.webhookId,
                set: { url: url === null ? null : normalizeDiscordWebhookUrl(url), updatedAt: now },
            });
            await this.publishChanged();
            const [record] = await this.db.select().from(webhookConfiguration)
                .where(eq(webhookConfiguration.webhookId, webhookId)).limit(1);
            return ok({ ...definition, configured: Boolean(record?.url), lastTriggeredAt: record?.lastTriggeredAt ?? null });
        } catch (error) {
            logger.error('failed to save webhook configuration', { webhookId, error: String(error) });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Webhook-Einstellung konnte nicht gespeichert werden.' });
        }
    }

    async trigger(webhookId: string, payload: DiscordWebhookPayload): Promise<Result<{ triggered: boolean }, WebhookError>> {
        if (!this.definitionsById.has(webhookId)) {
            return err({ status: 404, code: 'NOT_FOUND', message: 'Webhook nicht gefunden.' });
        }
        if (!validPayload(payload)) {
            return err({ status: 400, code: 'BAD_REQUEST', message: 'Der Discord-Webhook-Inhalt ist ungültig oder zu groß.' });
        }

        try {
            const [record] = await this.db.select({ url: webhookConfiguration.url })
                .from(webhookConfiguration).where(eq(webhookConfiguration.webhookId, webhookId)).limit(1);
            if (!record?.url) return ok({ triggered: false });

            let response: Response;
            try {
                const requestPayload = { ...payload, allowed_mentions: payload.allowed_mentions ?? { parse: [] } };
                logger.info('sending Discord webhook request', {
                    webhookId,
                    url: maskDiscordWebhookUrl(record.url),
                    payload: requestPayload,
                });
                response = await this.fetcher(record.url, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(requestPayload),
                    redirect: 'error',
                    signal: AbortSignal.timeout(10_000),
                });
            } finally {
                const triggeredAt = this.clock();
                await this.db.update(webhookConfiguration)
                    .set({ lastTriggeredAt: triggeredAt, updatedAt: triggeredAt })
                    .where(eq(webhookConfiguration.webhookId, webhookId));
                await this.publishChanged();
            }
            if (!response.ok) {
                logger.warn('Discord webhook delivery failed', { webhookId, status: response.status });
                return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Discord-Webhook konnte nicht zugestellt werden.' });
            }
            return ok({ triggered: true });
        } catch (error) {
            logger.warn('Discord webhook delivery failed', { webhookId, error: error instanceof Error ? error.name : 'unknown' });
            return err({ status: 500, code: 'INTERNAL_ERROR', message: 'Discord-Webhook konnte nicht zugestellt werden.' });
        }
    }

    private async publishChanged(): Promise<void> {
        const event: WebhooksChangedEvent = {
            id: randomUUID(),
            occurredAt: this.clock().toISOString(),
            type: 'webhooks.changed',
            action: 'UPDATED',
            entityId: 'webhooks',
        };
        try {
            const result = await this.broadcast([RealtimeChannels.PUBLIC], event);
            if (!result.ok) logger.warn('webhook state event publication failed', { error: result.error.message });
        } catch {
            // The database is authoritative; admins reload the state after reconnect.
        }
    }
}