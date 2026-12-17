# Incidental findings

Record actionable issues found outside the current task here so they can be handled in a focused effort. Check for an existing entry first. Include the observed issue, relevant file or evidence, and a useful next step. Remove or update entries when resolved or invalidated.

## Historical Gnagstats voice sessions are missing from statistics

The former Gnagstats importer (see `backend/src/platform/external-user-activity/gnagstats-source.ts` at `5fba675^`) stored `serverId` and `channelName` for voice observations. The session derivation in `backend/src/apps/stats/derive.ts` requires `channelId` as well, so it skips those observations in the timeline and weekly statistics. The Discord collector includes the ID for live observations.

Check the affected row counts and mapping coverage on a disposable copy of the database. Add a regression test with the historical payload and define a server-scoped identity for old channels that accounts for duplicate names and channel renames before including those rows.
