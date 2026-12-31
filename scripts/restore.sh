#!/usr/bin/env bash
# Restaure dans une base VIDE (nouveau projet), jamais par-dessus la base en service.
set -euo pipefail
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL manquant}"
pg_restore --no-owner --no-privileges --clean --if-exists -d "$TARGET_DATABASE_URL" "$1"
