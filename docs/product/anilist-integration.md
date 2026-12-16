# AniList integration: research and progress

**Status:** Implementation is complete. Product decisions below are confirmed. Schema, APIs, sync, settings, feed, profile stats, realtime, and the aggregated AniList Discord webhook are in place. The webhook lists newly persisted activity once per sync cycle and preserves AniList's status text without translation. Backend tests/typecheck and frontend check/build passed.

## Goal

Allow a Gnaghome user to link an AniList account from settings, show opted-in recent AniList list activity in the shared activity feed, and show AniList status statistics on the user's Gnaghome profile.

## Confirmed research

- AniList provides a public GraphQL API at `https://graphql.anilist.co`. Public reads do not require storing an AniList access token; authenticated requests use a Bearer token.
- The live GraphQL schema was checked with introspection. `Page.activities` accepts `userId_in: [Int]`, so activity for multiple linked AniList accounts can be requested together. The result is a single combined activity list, not a separate page per user.
- `Page(page:, perPage:)` has a maximum `perPage` of 50. This is a maximum number of activity entries in the page, not a maximum number of users in `userId_in`. Use `pageInfo.hasNextPage` to catch up when results exceed one page; AniList warns that `total` and `lastPage` can be inaccurate.
- `Page.activities` supports `createdAt_greater`, `userId_in`, and `sort`. The Activity union includes `ListActivity`, `TextActivity`, and `MessageActivity`. `MessageActivity` has an `isPrivate` field and may be visible only to sender and recipients; exclude message activities from the shared feed rather than risking private content.
- Statistics type hierarchy: `User.statistics` is `UserStatisticTypes`, with `anime` and `manga` fields of type `UserStatistics`. Each `UserStatistics` object has overall aggregate fields and a `statuses` list whose entries are `UserStatusStatistic`. Query `statuses` because the chosen stats are status-specific; query the five selected entry fields `status`, `count`, `meanScore`, `minutesWatched`, and `chaptersRead`. Do not request or store `mediaIds`. The older `User.stats` field (type `UserStats`) is deprecated in favor of `User.statistics`.
- The official rate-limit guide states a normal quota of 90 requests/minute and currently warns that AniList is temporarily degraded to 30 requests/minute. It also documents burst limiting and `429` responses with `Retry-After` and rate-limit headers. Polling should be paced and retry logic should respect those headers.
- AniList's terms prohibit using its API as backup/data storage and prohibit “hoarding” or mass collection. Keep collection purpose-limited: opt-in, recent activity only, no historical backfill, and bounded retention. The terms reviewed did not specify a cache TTL. This integration's confirmed behavior is to retain cached records after disconnect and let the 90-day rolling retention policy expire them; disconnect does not trigger immediate cache deletion.

Sources:

- [AniList API rate limiting](https://anilist.gitbook.io/anilist-apiv2-docs/docs/guide/rate-limiting)
- [AniList API terms of use](https://anilist.gitbook.io/anilist-apiv2-docs/docs/guide/terms-of-use)
- [Root Query / Page pagination maximum](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/query)
- [Page fields](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/page)
- [PageInfo](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/pageinfo)
- [User fields](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/user)
- [Activity union](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/union/activityunion)
- [ActivityType](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/enum/activitytype)
- [ListActivity](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/listactivity)
- [TextActivity](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/textactivity)
- [MessageActivity](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/messageactivity)
- [UserStatisticTypes](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/userstatistictypes)
- [UserStatistics](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/userstatistics)
- [UserStatusStatistic](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/userstatusstatistic)
- [Deprecated UserStats](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/object/userstats)
- [MediaListStatus](https://anilist.gitbook.io/anilist-apiv2-docs/docs/reference/enum/medialiststatus)

## Project fit

Relevant existing code:

- `backend/src/platform/tasks/`: durable SQLite-backed scheduled tasks, retries, and recurring schedules.
- `backend/src/integrations/`: provider-owned API behavior, rate limits, cursors, and records.
- `backend/src/platform/activity-feed/`: app-generated activity feed and read API. Do not write AniList data into `activity_feed_item` or call `ActivityFeedService.recordActivity` for external-provider activity; the architecture keeps these sources separate.
- `frontend/src/lib/components/settings/UserSettingsView.svelte`: current settings UI.
- `frontend/src/routes/(app)/+page.svelte`: current feed renderer.
- `frontend/src/routes/(app)/profile/[id]/+page.svelte`: profile page with existing per-user stats cards.
- `shared/dto/platform-event.ts`: thin realtime event union. The existing `activity-feed.changed` collection event can signal cached feed changes.

### Settings placement (confirmed product decision)

AniList connection and display controls belong in a shared **“Integrationen”** settings tab, not a dedicated AniList tab. The tab will contain integration-specific sections, each under its own heading (for example, “AniList”). Keep the structure extensible so future integrations can add their own sections without creating a separate top-level settings tab per provider.

### Scope decisions (confirmed product decisions)

- Sync AniList list activities only. Do not fetch or display `TextActivity`; do not fetch or display `MessageActivity`.
- Refresh activity on a 15-minute cadence.
- Username linking is self-attested; AniList-account ownership verification is not required.
- For media titles in list activity, request `Media.title.english` and `Media.title.romaji` separately; do not request `userPreferred` because Gnaghome's public unauthenticated API calls should not depend on a viewer-specific title preference.
- Profile statistics use AniList `UserStatusStatistic` fields `count`, `meanScore`, `minutesWatched`, `chaptersRead`, and `status` for anime and manga status lists. Do not request or store `mediaIds`; it is unnecessary for the planned profile UI. The AniList profile link is separate account metadata (`User.siteUrl`), not a statistic.

Keep provider records in the AniList integration and add an explicit contract for the feed API to read/merge externally collected activity. The database/API remains authoritative; connected feed clients refetch on `activity-feed.changed` and reconnect.

## Proposed account behavior

- Use the AniList numeric user ID as the identity key; keep username as refreshable display/link metadata.
- If a username entered in Gnaghome settings resolves to the same AniList numeric ID already linked, update the username metadata and preserve cache/sync state.
- If it resolves to a different ID, treat it as an account switch: confirm with the user, validate the new account first, then replace the linked username and ID. Do not immediately delete cached activity or statistics; retain them with their AniList source ID and let the rolling retention policy expire them. Start collection for the new account from link time.
- Disabling the integration clears the active AniList username and numeric ID together and stops sync/display for that account. It does not immediately delete cached records; retain them with their AniList source ID until the 90-day rolling retention policy expires them. Do not expose disconnected-account cache in the feed or profile.
- If lookup fails or AniList is unreachable, leave the old link and cache intact and report a recoverable error.
- A username lookup proves the account exists, not that the Gnaghome user owns it. Ownership verification is intentionally not required; treat linking as self-attested.
- If a user renames their AniList account, retain the association through the numeric ID and refresh the username/profile URL from AniList during sync. Existing Gnaghome activity stays attributed to the linked Gnaghome user.

## Proposed first-pass schema

Exact names and columns should be finalized during implementation; these are the intended responsibilities.

### `anilist_account`

Keep one integration-state row per Gnaghome user so cached records can remain associated after disconnect. The active-link fields are either both set (integration on) or both unset (integration off):

- `user_id`: primary key and FK to local user, cascading on delete.
- `anilist_user_id`: nullable stable AniList numeric ID; unique when set to prevent multiple local users claiming one account.
- `username`: nullable cached current username, not the identity key. It is set/unset together with `anilist_user_id`.
- Linking is a single integration-wide on/off control. There are no independent activity-sharing and stats-display switches. When off, do not sync or display cached records.
- `activity_start_at`: don't import activity from before the link.
- `activity_watermark_at`: last fully processed activity time for pagination/catch-up.
- `last_activity_sync_at`, `last_stats_sync_at`: operational refresh timestamps.
- `created_at`, `updated_at`.

### `anilist_activity`

A normalized, bounded cache for feed rendering. Only `ListActivity` is in scope; do not request text or message activity fields.

- local `id`, local `user_id` FK to `anilist_account`, source `anilist_user_id`, and `anilist_activity_id`.
- `activity_type`, `occurred_at`, `site_url`.
- Optional list-activity fields: `media_id`, `media_type`, `media_title_english`, `media_title_romaji`, `status`, `progress`.
- `created_at` for cache insertion time.
- Unique `(anilist_user_id, anilist_activity_id)` for idempotent sync; index fields for feed order, e.g. `(user_id, occurred_at, id)`.

Do not store raw GraphQL responses or `MessageActivity`. Define a retention bound so the integration is not an indefinite archive. Unlinking must not immediately delete cached rows; let the retention policy expire them. Keep the source AniList ID on each row so cache for an old account cannot be exposed as activity from a newly linked account.

### `anilist_user_status_statistic`

Cache the selected `UserStatusStatistic` fields for each linked user's anime and manga status groups, with one row per media type and AniList status:

- `user_id`: FK to `anilist_account`; retain the source `anilist_user_id` so stale statistics can be distinguished from the active linked account.
- `media_type`: `ANIME` or `MANGA`.
- Requested provider fields: `status`, `count`, `mean_score` (from `meanScore`), `minutes_watched` (from `minutesWatched`), and `chapters_read` (from `chaptersRead`). Do not request/store `mediaIds`.
- `fetched_at` as cache metadata.
- Composite primary/unique key over source `anilist_user_id`, `media_type`, and `status`, so switching linked accounts does not overwrite the previous account's retained cache.

The API response and UI should expose/render these five selected provider fields for the status rows; do not request or persist `mediaIds`. Refresh stats alongside a scheduled account sync unless request load indicates a slower cadence is needed.

## Proposed sync behavior

1. Use the existing task runner with a recurring 15-minute schedule; process linked accounts in controlled batches.
2. Query `Page.activities(userId_in: ..., createdAt_greater: ..., type: MEDIA_LIST, sort: [ID_DESC])` with `perPage: 50`. `MEDIA_LIST` includes both anime and manga list updates; `ANIME_LIST` alone would omit manga activity. For `media.title`, request `english` and `romaji`, not `userPreferred`. Fetch only fields needed for list activity. Do not fetch text or message activity. Query the exact anime/manga status statistics via `User` aliases for linked user IDs in the same GraphQL operation if reliable and maintainable.
3. Process activities oldest-to-newest when advancing per-account watermarks, or otherwise only advance a watermark after all pages in the interval have been durably stored. Deduplicate every activity by AniList ID.
4. If more than 50 matching activities exist, follow `hasNextPage` until caught up. The limit applies to returned activities in aggregate, not linked-user count. Avoid silently advancing the sync watermark after only the first page.
5. Use a shared paced requester, sequential or carefully rate-limited calls, a request timeout, and `Retry-After`/quota-header handling. Per-user invalid/deleted accounts should not prevent other accounts from syncing.
6. On new cached feed items, publish the existing thin public `activity-feed.changed` event. On stats changes, add a typed user-stats event keyed by local Gnaghome user ID and have a visible profile card refetch its API resource.
7. No initial history import. Unlinking or switching accounts does not immediately delete provider caches. Apply a bounded rolling retention policy to cached activities and stats, deleting items older than 90 days. This cap is a project privacy/operational safeguard, not an AniList-documented TTL.

## Progress tracker

- [x] Inspect current feed, task, settings, integration, profile, and event architecture.
- [x] Verify official AniList API docs, quota, terms, activity union, statistics, and page-size limit.
- [x] Verify with live GraphQL introspection that `Page.activities` accepts `userId_in` for combined multi-user polling.
- [x] Define proposed account rename/switch semantics.
- [x] Confirm AniList settings live under a shared “Integrationen” tab with provider-specific headings.
- [x] Confirm activity scope: list activities only; no text or message activities.
- [x] Confirm media titles use separate English and romaji fields, not viewer-dependent `userPreferred`.
- [x] Confirm stats scope and selected fields: `count`, `meanScore`, `minutesWatched`, `chaptersRead`, and `status` for anime and manga statuses; exclude `mediaIds`.
- [x] Confirm AniList username linking is self-attested; ownership verification is not required.
- [x] Confirm 15-minute sync cadence.
- [x] Confirm one integration-wide on/off control; disabling unsets the AniList username and ID without immediately deleting cached data.
- [x] Confirm 90-day rolling cache-retention cap; disconnect/account switch does not immediately delete cached records.
- [x] Implement integration schema and generate migration through the repository Drizzle script; review migration and test database migration.
- [x] Implement user-scoped settings/link API with same-ID rename and different-ID switch behavior.
- [x] Add the shared “Integrationen” settings tab and AniList section under its own heading.
- [x] Implement AniList GraphQL client, runtime response validation, timeout, rate handling, and focused tests.
- [x] Implement task registration/schedule and bounded, idempotent pagination/catch-up sync.
- [x] Implement cached stats endpoint/card.
- [x] Implement feed merge/pagination and German rendering/filter category for supported AniList activity.
- [x] Add typed realtime invalidation/refetch and reconnect recovery.
- [x] Run focused AniList and activity-feed backend tests (24 passed), backend typecheck, and frontend Svelte check (0 errors/warnings).
- [x] Implement an app-owned aggregated Discord webhook for each sync cycle with newly inserted activities; preserve AniList status text as provided by AniList.
- [x] Run the full backend suite (266 passed), backend typecheck, frontend Svelte check (0 errors/warnings), and frontend production build.

## Implementation notes

- Database changes must use Drizzle schema and a generated migration through the repository's `bun run db:generate` script. Do not rewrite migrations or experiment against a live DB.
- Backend/shared behavior changes follow red-green-refactor TDD. Frontend behavior tests are not part of this project's workflow; run the frontend check for relevant changes. CI verifies the production build.
- This file tracks AniList-specific decisions; keep shared architectural rules in `unified-dashboard-architecture.md` and update that memory only if the broader project direction changes.

## User notes
This was manually added here by the user.
The stats should be two blocks. one for anime one for manga. each block should show five numbers for how many entries are in each status and when clicked a popover should show the details for that status.