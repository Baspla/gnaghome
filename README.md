# Gnag Home

Gnag Home is transitioning into a unified dashboard for services used by a small group. The goal is a self-hostable application, not a large public multi-tenant platform.

## Techstack
- Backend: Bun, Elysia, Eden Treaty, Drizzle, SQLite, Better Auth
- Frontend: Svelte 5, SvelteKit, Eden Treaty, Tailwind CSS, Lucide, Bits UI, Skeleton UI, Better Auth
- Realtime UI updates: Centrifugo

Alle genaueren genutzten Libraries sind in den jeweiligen frontend/package.json und backend/package.json Dateien zu finden.

## Authentication and authorization

An OIDC provider is required for sign-in. The backend derives `isAdmin` from the OIDC group configured by `GNAGHOME_ADMIN_GROUP`. Resource ownership and sharing checks belong to the module that owns each resource.

## Documentation

See the [documentation index](docs/README.md) for architecture, product notes, guides, and the engineering backlog.

## Product roadmap

The planned apps, shared platform systems, integrations, and future ideas are tracked in the [product roadmap](docs/product/product-roadmap.md).

## Datenschutz
This application is intended for a small, trusted group. Review the data each connected service contributes and secure the deployment and credentials appropriately.

## Deployment
Die App wird bei jedem Commit automatisch als Docker Image gebaut und ist im GitHub Container Registry verfügbar.
Nach erfolgreichem Build der Images ruft der Workflow bei Änderungen auf `main` den Produktions-Webhook per HTTP POST auf. Hinterlege dessen URL als GitHub-Repository-Secret `PRODUCTION_DEPLOY_WEBHOOK_URL`; Pull Requests lösen keinen Produktions-Deploy aus.
Die Compose Datei für das Deployment ist in docker-compose.yml zu finden.
Diese Datei sollte up-to-date mit meinem aktuellen Deployment sein, spezifische Anpassungen hinsichtlich Netzwerk, Ports, Volumes und Secrets müssen eventuell noch gemacht werden.

Deployment environment variables use the `GNAGHOME_` prefix (and `PUBLIC_GNAGHOME_` for frontend variables). Update existing deployment environment files when upgrading; the previous prefix is no longer read. The Compose configuration retains the existing Docker data volume while changing the project's name.

## LLM-Nutzung
Beim erstellen des Codes wurden LLMs (Deepseek V4,Deepseek V4.1-Flash, OpenAI-Terra, OpenAI-Luna 6, ect.) genutzt, die mich bei der Eintwicklung unterstützt haben.

### External activity collection

Configure `GNAGHOME_STEAM_API_KEY` for Steam. For Discord, configure `GNAGHOME_DISCORD_BOT_TOKEN` and comma-separated `GNAGHOME_DISCORD_GUILD_IDS`

To import gnagstats history, stop the old collector and make a consistent SQLite backup (including any WAL contents). Mount the backup and a JSON mapping file read-only into the backend container. The mapping format is `{"people":[{"id":"OIDC_ACCOUNT_ID_OR_GNAGHOME_USER_ID","steamId":"STEAM_ID","discordId":"DISCORD_ID"}]}`; provider IDs may be omitted. The `id` can be the OIDC subject in `account.account_id` or the internal `user.id`; the account must already exist and resolve to exactly one user. Ambiguous IDs are rejected; use an unambiguous internal user ID instead. Set `GNAGHOME_GNAGSTATS_IMPORT_ENABLED=true`, `GNAGHOME_GNAGSTATS_IMPORT_DB` to the mounted database path, and `GNAGHOME_GNAGSTATS_MAPPING_PATH` to the mounted mapping path. The import runs at startup, records progress in `gnagstats_import_job`, and logs its report. Unmapped user rows are counted and skipped; update the mapping and restart to import them. Disable the import and remove the mounts after checking the report. Keep the original backup. Do not mount a database that is still being written to.

### Lokale Entwicklung

`bun run dev` benötigt Bun 1.4 oder neuer und ein laufendes Docker. Der Befehl startet den vorhandenen Centrifugo-Container `gnagchat_centrifugo`, falls er gestoppt ist, und führt Backend und Frontend parallel aus. Mit `GNAGHOME_CENTRIFUGO_CONTAINER` kann ein anderer bereits konfigurierter Containername gewählt werden. Der Container muss vorab existieren und zu den Centrifugo-Einstellungen des Backends passen.
