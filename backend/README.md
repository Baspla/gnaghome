# Gnaghome Backend

The backend uses Bun, Elysia, Eden Treaty, Drizzle, and SQLite. Better Auth provides OIDC-backed sessions.

Centrifugo is retained for realtime UI updates. Authenticated clients receive access-level channel grants for `public` and `user:<userId>` (not feature-specific, device, or presence channels). Publications are thin `{ id, occurredAt, type, action, entityId }` events with no data payload; durable state remains in SQLite and clients refetch matching API entities, collections, or singletons after events and reconnects.

External-service integrations should own their provider-specific behavior and call shared platform services through explicit contracts. Resource authorization belongs in module-owned user-scoped operations. The authenticated user includes OIDC group memberships and a computed `isAdmin` derived from `GNAGHOME_ADMIN_GROUP`.

Backend code is organized by responsibility: `src/platform/` contains shared foundations (`auth`, `users`, `realtime`, and `files` today), `src/apps/` is the home for user-facing product domains, and `src/integrations/` is the home for provider connectors. See those directories' README files for ownership and dependency boundaries.

The Files platform accepts authenticated image uploads at `POST /api/v1/files` and serves them inline at `GET /api/v1/files/:id`. Uploads start pending, private to the uploader, and expire after 24 hours. An owning app finalizes an upload through `FilesService.finalizeUpload` after it has persisted a resource reference; finalization is idempotent, clears the expiry, and selects the ready file's visibility. Pending files can be previewed by their uploader but cannot be read by other users. Startup and hourly cleanup remove expired pending files, retrying records marked for deletion after storage failures. There is intentionally no generic HTTP delete/finalize endpoint: apps use internal service methods after their own authorization and reference handling. The internal delete operation hides a file before removing its bytes; the scheduled cleanup retries if storage deletion fails. Bytes are stored under `GNAGHOME_FILES_DIRECTORY` (default `data/files`) on local disk; mount and back up that directory with the SQLite database. Images are verified from their content, limited to PNG, JPEG, GIF, WebP, AVIF, and APNG, and capped at 10 MiB. Ready non-private files are readable by any signed-in user; ready private files are uploader-only. The deployment proxy routes `/api` to the backend, keeping these file URLs behind the existing frontend/auth proxy rather than exposing the storage directory.

The internal Tasks platform is available from `src/platform/tasks`. Modules augment `TaskPayloadMap` with named JSON payload types, register a matching worker on the shared `TasksService`, and enqueue tasks or set up recurring five-field UTC cron schedules. The serial runner starts with the backend, allows three total attempts by default (configurable to at most 20), and records queued/running/succeeded/failed state in SQLite. Task delivery is at-least-once, so handlers should be idempotent. Run one backend task runner against a database; task claiming is safe between competing runners, but startup recovery assumes a single runner. The admin-only `GET /api/v1/admin/tasks` endpoint returns recurring schedule metadata and each schedule's latest execution without payloads; `POST /api/v1/admin/tasks/:scheduleKey/run` queues an immediate execution using that schedule's configured payload. Admins can review schedules, run timestamps, status, and failures from Settings → Administration → Geplante Aufgaben. Cron expressions use UTC.

The Notifications platform at `src/platform/notifications` stores opt-in topic preferences and browser Push API subscriptions in SQLite. Apps register stable topics through `NotificationsService.registerTopics()` and request delivery through `notifyUsers()` / `notifyAll()`; the service enforces per-user topic preferences. Push subscriptions and VAPID private keys are sensitive and are never returned through the API or written to logs. Configure `GNAGHOME_VAPID_PUBLIC_KEY`, `GNAGHOME_VAPID_PRIVATE_KEY`, and `GNAGHOME_VAPID_SUBJECT` from one stable VAPID key pair (`bunx web-push generate-vapid-keys`); serve the site over HTTPS (localhost is allowed by browsers for local development). Without both VAPID keys configured, the settings view explains that push is unavailable. The initial topics cover new CrewNow posts, tagged CrewNow posts, post discussions, an opt-in daily CrewNow reminder, and Call it prediction activity (new predictions by others, other users' completed predictions, and the recipient's own completed predictions). The reminder chooses one server-wide random minute from 09:00 through 20:00 Europe/Berlin, skips users who posted during that Berlin calendar day, and is scheduled by the existing Tasks runner. Push transport failures are best-effort; invalid/expired (404/410) browser subscriptions are removed. Notification preference and device changes publish thin `notification-settings.changed` events to the owner's `user:<userId>` channel with `entityId: 'notification-settings'`; the browser refetches settings only while that singleton is visible and after reconnect. The database remains authoritative.

```ts
declare module '../../platform/tasks/service' {
    interface TaskPayloadMap {
        'example.refresh': { resourceId: string };
    }
}

tasks.registerWorker('example.refresh', async ({ resourceId }) => {
    // Refresh the resource; make side effects safe to repeat.
});

await tasks.enqueueTask('example.refresh', { resourceId: 'resource-123' });
await tasks.scheduleTask('example.daily-refresh', 'example.refresh', { resourceId: 'resource-123' }, '0 3 * * *');
```

Legacy chat and permission table declarations remain registered with Drizzle to prevent accidental destructive migrations. They are not active backend modules; remove the legacy schema only as part of a deliberate data migration/retention decision.
