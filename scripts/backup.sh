#!/usr/bin/env bash
# Sauvegarde complète (contient les DM et les hachages de secrets : garder hors de Git, chiffrée).
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL manquant}"
mkdir -p backups
out="backups/crazy-gang-$(date -u +%Y%m%d-%H%M%S).dump"
pg_dump --no-owner --no-privileges --schema=public -Fc "$DATABASE_URL" -f "$out"
echo "$out"
