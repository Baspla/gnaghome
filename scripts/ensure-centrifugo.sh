#!/usr/bin/env bash
set -eu

container="${GNAGHOME_CENTRIFUGO_CONTAINER:-gnagchat_centrifugo}"
if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    printf '%s\n' 'Docker ist nicht erreichbar. Bitte Docker starten und den Zugriff prüfen.' >&2
    exit 1
fi
if ! state=$(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null); then
    printf 'Centrifugo-Container "%s" nicht gefunden. GNAGHOME_CENTRIFUGO_CONTAINER auf den vorhandenen Container setzen.\n' "$container" >&2
    exit 1
fi
if [ "$state" != true ]; then
    docker start "$container" >/dev/null
fi
printf 'Centrifugo-Container "%s" läuft.\n' "$container"
