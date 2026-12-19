# Unified dashboard: architecture memory

**Status:** Product direction and architecture memory. Sections labeled current implementation describe shipped behavior; other direction and proposals are not implementation specifications. Update this document when the product direction changes.

## Product direction

Gnaghome is moving away from being a chat and voice application. The intended product is a unified dashboard that brings together different services (initial examples: Steam, Discord, and Minecraft) that are currently separate. The goal is a small, self-hostable application for a known group, not a large public multi-tenant platform.

The intended audience is a close friend group. Prefer a simple permission model over elaborate sharing hierarchies: for each action, decide whether it is available to everyone in the group, only the author/owner, or only an admin. “Everyone” means authenticated Gnaghome users in this group, not the public. Apps still own their resources and enforce the applicable rule on the backend.

## Keep, cut, and add

### Keep as foundations

- OIDC sign-in with Better Auth and the app's local user identity/profile.
- The current Bun workspace, SvelteKit/Svelte 5, Elysia, Drizzle, SQLite, shared TypeScript contracts, and existing test setup.
- The modular backend and dependency-injected service composition; keep it a modular monolith for now.
- Centrifugo for realtime updates to connected frontend clients.
- Useful, non-chat-specific UI shell, theme, preferences, deployment, and reusable components where they remain appropriate.

### Retire from the product

- Chat rooms/channels, DMs, messages, read state, and chat-specific routes, stores, and UI.
- LiveKit voice/VoIP, voice state, webhooks, and voice-specific client/backend code.
- Chat-shaped websocket events/DTOs and protocol-specific authorization concepts.

Retiring a feature does not imply immediately dropping its database tables. Preserve migration history and user data; plan any destructive cleanup separately, with backups and a deliberate migration.

### Add as shared platform capabilities

- A shared authenticated-user context and conventions for module-owned authorization checks.
- Linked external-service accounts, kept distinct from OIDC login accounts.
- A central feed of app-generated activity, with entries referencing the originating app objects and access governed by those apps.
- A durable audit log of changes across apps and platform systems, including create/update/delete actions. This is separate from social feed and provider activity; only admins may read audit records, with authorization enforced by the backend.
- Durable normalized activity collected from external services for consumers such as Stats; this is distinct from app-generated feed events.
- Notifications, comments and reactions on supported dashboard items, and shared Files capability for uploads. When an object appears in the feed and on its app page, both views use the same canonical comments and reactions rather than separate copies.
- A persistent background-task mechanism for provider polling/sync, retries, and related asynchronous work. Image upload is currently synchronous; adding image processing remains future work.

### Shared Files capability

Files is a general-purpose platform capability, not CrewNow-owned media logic. Start with image uploads/retrieval; add other media/file categories only for concrete use cases. Store bytes on local disk beneath the backend's existing Docker-persisted data volume, and keep file metadata in SQLite. Do not expose the storage directory as a public static directory: provide stable `/api/v1/files/<opaque-id>` read URLs through the backend, with an active Gnaghome session required (the deployment's oauth2proxy is an additional outer gate, not a substitute). This path also matches production routing, where `/api` requests go to the backend and other paths go to the frontend.

Each file records its uploader and a `private` flag, plus a lifecycle status and optional pending-upload expiry. New uploads are pending and private to the uploader for 24 hours; the uploader may preview them during that period. Finalization is an internal, idempotent service operation for the owning app to call after persisting a reference; it marks the file ready, clears expiry, and sets its ready-file visibility. Ready non-private files are readable by any signed-in Gnaghome user; ready private files are readable only by their uploader. Pending files are unavailable to other users, and deleting files are hidden. Knowing the opaque ID alone grants no access. There is no generic HTTP delete/finalize endpoint: the app owning a file reference must authorize and update/delete that resource before calling the Files service internally to finalize or remove an unreferenced file. Startup and hourly cleanup removes expired pending uploads and retries records marked deleting after a storage failure. App-triggered deletion also marks the file deleting before removing bytes so a failed storage operation can be retried safely. This is a small Files-owned default rule, not a general resource-sharing system; apps may keep richer resource authorization in their own domain when needed. Storage mechanics sit behind a service interface so a different storage backend can be considered later without coupling apps to local paths. Backups of the Docker data volume must include both SQLite and the files directory for a complete restore.

The initial image scope should validate supported image types from file content, cap upload sizes, avoid user-controlled storage paths, and return safe inline image responses. Decisions about image transcoding/EXIF stripping and future object-storage support remain open until a concrete need justifies their added dependency/complexity.

Current implementation: `backend/src/platform/files` provides authenticated image upload and read, internal finalization/deletion, and startup/hourly expired-pending cleanup. It stores metadata in SQLite and bytes under `GNAGHOME_FILES_DIRECTORY` (default `backend/data/files`, mounted under the existing Docker data volume in deployment). Reads use `/api/v1/files/<id>`, matching the production `/api` backend route. The accepted formats are PNG, JPEG, GIF, WebP, AVIF, and APNG, with a 10 MiB limit; content type is detected with the `file-type` library. The initial version does not transcode or strip EXIF metadata.

## Backend organization

Keep the backend as one modular monolith, but make the roles of its modules visible in the source tree:

```text
backend/src/
  platform/       # Shared foundations used across product areas
    auth/
    users/
    realtime/     # Centrifugo transport and platform event delivery
    files/        # Shared image upload/storage capability
    notifications/
    jobs/
  apps/           # User-facing dashboard areas; each owns its data and rules
    photos/
    literature/
    calendar/
  integrations/   # External provider connectors and provider-owned data
    steam/
    discord/
    minecraft/
```

The active platform modules include `platform/auth`, `platform/users`, `platform/realtime`, `platform/files`, and `platform/activity-feed`. Implemented product apps include `apps/crewnow` and `apps/callit`. Call It owns trackers, predictions, settings, and per-tracker OHLCV candle history; `integrations/yahoo-finance` owns the Yahoo Finance calls and response mapping. Call It predictions use the shared Reactions platform (`callit.prediction`), tracker pages use the shared Discussions platform (`callit.tracker`), and prediction create/resolve events are recorded as `callit.prediction.created` / `callit.prediction.completed` feed activities whose target visibility is delegated to Call It. CrewNow owns post behavior and authorization, while Files owns reusable upload/storage mechanics and its general private-file rule. CrewNow posts have immutable front/back images, editable captions and photo tags, an infinite cursor-paginated timeline, and individual post pages. Capture starts parallel pending/private uploads after both images are taken; retake/cancel discards unreferenced pending files, and publishing finalizes them. A post's one `crewnow.image_posted` activity resolves live tags from the owning post when read, so edits update the activity description; a feed collection-change event prompts connected feed views to refetch. The `integrations/` directory contains boundary guidance for future connectors. Integrations contribute through explicit contracts and must not write directly into app-owned tables. These are source-code boundaries inside one deployment, not separate services or a plugin framework.

## Integration and data boundaries

The frontend consumes the backend API through Eden Treaty; its API client may import the backend `App` type for type inference. Other frontend or shared code must not import backend implementation code or types. Browser-safe logic used by both sides belongs in `shared/`, and frontend API types can be derived from the Eden client.

### Testing and image builds

Frontend behavior tests are not part of the project workflow. Run the Svelte check for relevant frontend changes; CI verifies the production build in the frontend Docker image. Backend and shared behavior remains tested, and the backend suite checks workspace import boundaries. CI gates both images on backend type-checking and backend and shared tests.

Each provider integration owns its API calls, credential handling, rate limits, cursors, and provider-specific records. Integrations contribute normalized external activity or request notifications through explicit platform services/contracts; they do not write directly into another module's tables. App-generated feed events are a separate source of activity: apps publish them through a platform contract, and feed entries reference app-owned objects rather than replacing or duplicating those objects. Audit records are a separate administrative trail of changes; app and platform operations should record relevant create/update/delete actions through a shared contract, and audit-log reads must be restricted to admins by backend authorization.

Model externally collected activity with a small common envelope (for example: actor, source/provider, event type, occurred-at time, and a reference or validated payload for provider-specific details). Keep provider-specific information available without forcing unrelated services into a single oversized schema. A user-defined arbitrary collection system is not a prerequisite; introduce it only when a concrete use case establishes its ownership, validation, and access rules. For app-generated feed items, preserve a stable reference to the originating object so feed and object-page views can resolve the same object and its shared comments/reactions under the owning app's authorization rules.

Use a job queue for work to perform (for example, “sync Steam activity”), and activity records for the results (for example, “Steam reported this user started a game”). Start with persistence appropriate to the existing SQLite deployment and a worker alongside the backend; do not add separate queue infrastructure before workload justifies it. Jobs should be retryable, safe to rerun, and respectful of provider rate limits.

### Current task system

`backend/src/platform/tasks` implements a SQLite-backed task service. Other backend modules can register typed task handlers, enqueue JSON-object payloads, and create or pause recurring schedules using five-field UTC cron syntax. The backend process runs one task at a time, retries failures up to a bounded attempt count, and recovers interrupted work after restart. Delivery is at-least-once: handlers should be safe to repeat if a process stops after performing side effects but before marking a task complete. Recurring schedules enqueue at most one overdue occurrence after downtime and then advance to the next future cron time. `TasksService.getScheduledTaskState()` returns schedule metadata and the latest associated execution without payloads. Admin-only task endpoints expose this view and queue a schedule for immediate execution, and Settings → Administration → Geplante Aufgaben shows schedules, last-run timestamps, status, and failures. A manual execution does not alter the recurring schedule. Startup recovery assumes one backend task runner per database. Call It registers a `callit.sync` worker with a `callit.price-sync` recurring schedule; its interval is admin-configurable and the schedule is upserted on startup and after settings changes.

## Module-owned authorization and OIDC groups

Modules own the rules for their resources and expose user-scoped operations, rather than requiring every caller to implement permission checks:

```text
module.operationAsUser(authenticatedUser, resourceId, input)
```

The owning module loads the relevant resource, checks its relationships, and returns a domain error or performs the operation. Shared conventions should provide an authenticated user context and reusable primitives only where genuinely common; avoid a universal policy engine unless actual complexity justifies one.

Intended broad rules:

- Admins can manage high-level dashboard configuration.
- Users can create/read/update/delete their own user-authored content.
- Users can read other users' content only when explicitly shared with them; otherwise deny.
- Admin status does not implicitly grant edit access to every user's private content.
- Provider-synced facts remain owned and updated by their integration module, not treated as user-authored content.

Admin status is derived from the current OIDC group memberships using an exact group name configured by `GNAGHOME_ADMIN_GROUP`. It is computed per authenticated request, not persisted as a database flag, so group changes take effect with the refreshed OIDC claims. An unset/blank group name, malformed group claim, or nonmatching membership must produce `isAdmin: false`. The current-user response may expose this derived boolean for UI presentation, but the backend remains authoritative.

OIDC group claims remain available on the authenticated backend user for module-owned sharing and membership checks. Treat claims as untrusted input, parse defensively, and never infer access from a missing or malformed membership. The legacy channel permission tables contain historical allow-all design; those records are retained only for data preservation and are not policy.

### Backend transition status

- Authenticated backend requests now derive `user.isAdmin` from the configured `GNAGHOME_ADMIN_GROUP` and expose normalized OIDC groups to backend modules.
- Shared backend foundations live under `backend/src/platform/auth`, `backend/src/platform/users`, `backend/src/platform/realtime`, and `backend/src/platform/files`; `backend/src/apps/` and `backend/src/integrations/` hold boundary guidance for future domains/connectors, not implemented feature modules.
- The `/users/me` response exposes `isAdmin`; it is presentation data and does not secure other routes by itself.
- This remains foundational plumbing: future dashboard resource modules still need to implement and test their own user-scoped ownership/sharing rules.
- Chat and LiveKit API modules, frontend flows, and provider dependencies have been removed. Legacy database schema declarations remain registered so existing tables are preserved and Drizzle will not infer destructive drops.
- Centrifugo remains active with the access-level `public` and `user:<userId>` channels. Its client/server payload contract is the typed, discriminated thin `PlatformEvent` union described below.

## Centrifugo and frontend reactivity

Centrifugo is the realtime transport, with access-level channels rather than feature channels. Authenticated clients subscribe statically to exactly `public` and `user:<userId>`; the optional `admin` channel is reserved for future privileged broadcasts. `public` carries only changes all authenticated users may know about. Personal preferences and private notifications use the affected user's channel. Do not add feature-specific topics, device channels, or global presence.

Durable database state remains canonical. Every publication is a thin event with `{ id, occurredAt, type, action, entityId }`; never send full records or a `data` field (even `{}`). `occurredAt` is a required ISO-8601 timestamp. `action` is `CREATED`, `UPDATED`, or `DELETED`. Use an exact resource ID for entity events and a documented collection/singleton ID for collection-change events. The client validates publications against the shared discriminated union, then the GatewayManager dispatches by event type. A consumer must match the event ID to data currently displayed before fetching: retrieve a matching entity and patch/remove it, or refetch the matching visible collection/singleton. Ignore unrelated events and rely on a canonical API refetch after reconnect to recover missed updates. Consider a database-backed outbox if reliable publication across database writes and process failures becomes necessary.

### Current typed-event implementation

The shared DTO and runtime validator live in `shared/dto/platform-event.ts` and `shared/dto/platform-event-validation.ts`. Variants include activity-feed and custom-emoji collection-change events; discussion changes keyed by discussion ID; user-scoped notification settings and CrewNow preferences singletons; CrewNow post changes plus a creation-time timeline collection-change event; and Call It prediction, user-stats, tracker, and settings changes. The backend token grants only `public` and `user:<userId>`, and broadcast channel types prevent arbitrary feature channels. Tests cover allowed event variants, routing fields, timestamps, actions, and rejection of unknown events or any extra/data fields.

### Adding and recording app-generated activity

Activity types and their payload contracts live in `backend/src/platform/activity-feed/service.ts`: extend `ACTIVITY_TYPES`, `ActivityDataByType`, `RecordActivityInput`, and runtime validation together. Require a namespaced target type and matching target ID where an event refers to an app object; keep actor and subject semantics explicit for user actions versus system-generated items. When an activity refers to an app object that has a canonical discussion (CrewNow posts, Call It trackers), it also stores that `discussionId` so the feed and the object page resolve the same comments rather than separate copies. Record events through `ActivityFeedService.recordActivity`; do not write `activity_feed_item` rows directly. A successful durable activity write emits `activity-feed.changed` on `public` with `entityId: 'activity-feed'`; clients refetch that collection only while viewing it. A publication failure must not undo the durable action. Update the feed API's target visibility/resolution logic and its tests before exposing new target types, and update the dashboard renderer for newly supported activity types. When adding a new activity type, also categorize it in the client-side filter registry at `frontend/src/lib/activity-feed/filters.ts`: add the type to an existing filter's `activityTypes` or introduce a new filter definition. Uncategorized types remain under the catch-all “Sonstige” filter, so a distinct app category should be added deliberately when it needs its own toggle. Keep activity feeds separate from audit records and external-provider activity.

When adding a realtime event, define its literal discriminator and schema/type in `shared/dto/platform-event.ts`, add it to `PlatformEventSchema`, validate it in `shared/dto/platform-event-validation.ts`, and test accepted variants plus malformed/extra fields. Choose only `public` or the affected `user:<userId>` access-level channel; do not add feature-specific topics. Add a typed GatewayManager listener and implement entity matching before fetching canonical state. Never put private contents or target permissions in a public event.

### Current Discussions implementation

`backend/src/platform/discussions/` stores one canonical `discussion` per namespaced target and ordered `discussion_message` rows. Each consuming app supplies a `canViewDiscussionTarget` authorization contract; the platform module resolves the target and applies that contract before message reads and writes. Any authenticated user may comment, but only the message author may edit or delete. Edits set `edited_at`; message create/edit/delete publishes thin `discussion.changed` events keyed by discussion ID and an `activity-feed.changed` collection-change event. CrewNow posts and feed rows reference the same discussion ID, feed comment counts are computed from persisted messages, and the shared `Discussion.svelte` panel refetches only when its discussion ID matches, plus on reconnect. The initial migration backfills existing posts; a later idempotent repair migration covers pre-existing installations that applied the feature schema before the backfill was added. This is implemented for CrewNow (`crewnow.post`) and Call It trackers (`callit.tracker`); Call It prediction activities store the tracker's discussion ID, so their feed comment counts come from the tracker discussion. Future apps must add their target authorization to the app-level callback before attaching Discussions. Discussion notification URLs are resolved by an app-provided callback so tracker comments link to `/callit/trackers/<id>` rather than a generic URL.

### Current Reactions implementation

`backend/src/platform/reactions/` stores one reaction per user and namespaced `{ targetType, targetId }`, enforced by a unique database index. The generic API checks target access through each consuming app's `canViewReactionTarget` contract. A reaction toggle with the same emoji removes it; another emoji replaces it. Reads return the target's count, viewer reaction, and reactor summaries; count-only reads support feed and timeline summaries. Reactions do not create activity-feed rows. Durable changes publish a thin public `reaction.changed` event keyed by `<targetType>:<URL-encoded targetId>`; consumers match that target and refetch persisted state, including after reconnect. CrewNow removes a post's reactions when the post is deleted. Its owner receives an opt-in `crewnow.post.reaction` push topic only on a newly created reaction by another user, not on edits or removals. Call It predictions (`callit.prediction`) and shared expense transactions (`expenses.transaction`) also use the shared `frontend/src/lib/components/Reactions.svelte` component and display reaction counts in the feed. Expenses rechecks existence inside reaction writes and removes reactions atomically with transaction deletion.

### Current emoji implementation

`frontend/src/lib/components/EmojiPicker.svelte` is the shared picker used by the discussion composer, both CrewNow caption modes (create/edit via `PostEditor.svelte`), and the reusable `EmojiInput.svelte` and `EmojiTextarea.svelte` fields used for expense titles and notes. Standard emoji are inserted as Unicode. Custom emoji are inserted as `:emoji_name:` tokens and stay tokens in persisted text; `frontend/src/lib/components/InlineText.svelte` renders only catalog-known tokens as images, preserving unknown/malformed tokens as literal text. Inline custom images are constrained to `1em` square with `object-fit: contain` and baseline alignment, so they do not render larger than the surrounding text's normal emoji size.

Reactions use this same representation: standard emoji persist as Unicode, and custom emoji persist as `:emoji_name:` tokens. The reaction service validates Unicode emoji and confirms custom tokens exist in the public custom emoji catalog on write. Reaction views use `InlineText`, so if a custom emoji is deleted later the durable token remains visible literally unless a matching catalog entry is restored.

The global custom emoji catalog is stored in SQLite (`custom_emoji`) and uses the Files platform for image bytes. Signed-in users can read the catalog; create/delete routes require the backend-computed `user.isAdmin`. Names are unique while present, use the lowercase token-safe name format, and may be reused after deletion; existing `:name:` references then resolve to the newly uploaded emoji. Catalog entries include the uploader's public user ID/name and creation date. Supported animated image formats are served as uploaded through Files. Catalog create/delete emits `custom-emojis.changed` on `public` with the `custom-emojis` collection ID; the shared frontend catalog refetches through the API at startup, after a matching collection-change event, and on reconnect. The database/API remains authoritative.

Future text-entry surfaces that support custom emoji should compose the shared picker and preserve their input's cursor, selection, and length-limit behavior. Future text display surfaces that support custom emoji should use `InlineText` rather than injecting HTML or rendering image markup into stored text. Keep picker image thumbnails and inline text images within their respective normal-emoji size bounds.

### Hash-fragment navigation decision

Do not use hash-fragment URLs (`#...`) for frontend navigation. The CrewNow activity-feed comment-count link previously appended `#comments`, but opening that URL did not reliably bring the discussion into view in the app's scroll layout; the post could open with its image visible while the comments remained below the viewport. The agreed behavior is to remove the fragment and open the post route normally. Do not add custom fragment-scrolling behavior unless the product direction changes.

## UI direction

Use shared primary navigation: a left-side navigation bar on desktop and a bottom navigation bar on mobile. This shared navigation provides entry points to the apps and shared platform areas, but does not prescribe a common page layout for them. Each app owns its view hierarchy, content, and any app-specific navigation beyond the shared primary navigation.

Use Bits UI as the foundation for reusable, consistently styled controls shared across apps (such as buttons and inputs). Shared wrappers belong in the frontend component layer; app-specific UI should compose them rather than create parallel versions of common controls.

For horizontally scrolling tab/navigation lists on mobile, leave a small bottom gap between the items and the scrollbar (for example, mobile-only `pb-2` reset at the desktop breakpoint). Firefox renders a visible horizontal scrollbar that can otherwise sit flush against the tab controls; preserve this spacing when adding similar scrollers.

### Activity feed filters

The activity feed uses a client-side filter registry in `frontend/src/lib/activity-feed/filters.ts`. Each entry has an ID, a German label, and optional activity types; an entry without activity types is the catch-all “Sonstige” button and automatically covers every type not claimed by an explicit entry. Adding a future app filter therefore only requires a new registry entry, and stale or unknown stored IDs are ignored when loading. Filter state is stored only in the browser's `localStorage` under `activity-feed-filters`, never in the database, API, or realtime events. The dashboard keeps the fetched feed unfiltered and derives visible items from the local state, so realtime and reconnect refetches remain canonical while pagination continues from the server cursor.

Apps can expose whichever views suit their use cases—for example activity, service status, people, or settings—without requiring every app to adopt a dashboard-wide column or page structure. Shared platform capabilities remain reusable where relevant, while app-specific presentation stays with the app.

## Suggested transition sequence

1. Agree on the first dashboard use case and first integration; use it to validate the activity shape and product navigation.
2. Detach voice/chat from the active product while retaining useful auth, profile, settings, and deployment foundations. Keep shared foundations under `platform/`; add future product areas under `apps/` and provider connectors under `integrations/`.
3. Migrate dashboard modules to user-scoped operations with module-owned owner/share checks; test authorization denial and allowed cases before exposing protected data.
4. Implement one end-to-end integration flow: scheduled/background sync → persisted external activity → API read → Centrifugo update → frontend refresh/update.
5. Add app-generated feed events for concrete app actions, and add comments, reactions, uploads, notifications, audit logging, and richer collections only against concrete dashboard objects/use cases, reusing shared platform services. Feed and object-page views must resolve comments and reactions against the same canonical target; audit records remain separate and admin-only.
6. Add integrations incrementally; defer service splitting or extra infrastructure until operational evidence requires it.

## Open design questions

- Which integration and user-facing dashboard view should be first?
- Which OIDC group identifiers/claims does the deployed provider actually supply, and what exact group value should configure dashboard admins?
- For each app action, which operations are available to everyone in the friend group, only the author/owner, or only admins? Keep any exceptions explicit and enforced by the owning app.
- What data should each integration retain, and what retention/deletion controls are expected?
- Which app/platform actions and metadata belong in the audit log, what retention and integrity guarantees are needed, and how should sensitive data be excluded while ensuring only admins can read it?
- If local media storage later becomes insufficient, what operational need justifies adding an S3-compatible storage adapter?
### External user activity recording

Steam and Discord are integration-owned collectors. The external user activity platform owns SQLite snapshots and per-provider cycle status, distinct from the social activity feed. Each scheduled five-minute occurrence supplies its persisted scheduled time as the common cycle key, while observations retain their actual collection time. Game, voice, and voice-channel snapshots retain provider identities and source-specific details. Account links are self-attested, local-user scoped, and stored by their integrations; disconnecting stops future collection without deleting recorded history. Discord channel snapshots include all members in counts and a separate linked-user count.

Previously imported snapshots and their provenance are retained, but importing gnagstats history is no longer supported. Historical gaps do not prove inactivity. The Stats dashboard reconstructs approximate sessions from five-minute observations and computes weekly totals and overlapping voice pairs. Results are cached briefly in memory and invalidated on new observations; gaps are not treated as proof of inactivity. Timeline history is restricted by an administrator setting, while weekly summaries remain available for earlier weeks. Newsletter behavior is not implemented. See the README for deployment configuration.

## Home dashboard sections

The authenticated home route shows a greeting and a user-configurable overview. Its initial sections are recent activities, the latest CrewNow post, current voice and game groups from Stats, the current user's existing Call it statistics, and their expense balance. Each section fetches its own authorized app API and handles loading, empty and error states independently. The Stats section reuses the app's current-group panels and shows the latest observation time; the Call it and expense sections reuse the existing profile statistics cards. Visible sections subscribe to relevant thin events and refetch authoritative API state on reconnect; hiding a section unmounts it and removes its listeners.

Dashboard preferences are stored per user in `dashboard_preference`, exposed through authenticated `GET` and `PUT /api/v1/dashboard/preferences`, and changed through the customization dialog. The ordered list contains stable section IDs and visibility flags. Missing IDs are appended in registry order and shown by default; unknown IDs are retained so temporarily unavailable or newer sections do not lose their preferences. Reset restores the defaults for known sections. Updates publish `dashboard.preferences.changed` with entity ID `dashboard-preferences` to the affected user's channel; connected home views refetch, and reconnect does the same.

To add a home section:

1. Create a frontend component with a `userId: string` prop, preferably beside the owning app's presentation. Read data through that app's authorized API; add an app-owned overview operation only if its existing API is unsuitable. Do not query another app's tables directly.
2. Add a unique, stable lowercase ID, German label and component to `frontend/src/lib/dashboard/sections.ts`. The registry order is the default, and new sections appear visible for existing users. Do not reuse retired IDs for unrelated sections.
3. Keep requests bounded and provide loading, empty and error states. Subscribe only to events that affect the displayed entity or collection, fetch persisted state after relevant events and reconnects, and clean up listeners when unmounted. Keep private data within the owning app's backend authorization rules.
4. Check the home page at mobile and desktop widths and run the frontend check. For new backend/shared behavior, follow the repository's focused red-green-refactor tests and relevant validation commands.
