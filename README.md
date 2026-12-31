# CRAZY GANG

Messagerie privée sur invitation, installable (PWA). React + TypeScript + Vite, Fastify + WebSocket, PostgreSQL, stockage compatible S3 (Cloudflare R2). Une seule origine pour l'interface, `/api` et `/ws`.

**Pas de chiffrement de bout en bout** : le serveur et ses administrateurs techniques peuvent traiter les messages.

## Structure
- `server/` API, temps réel, permissions, migrations (`server/migrations`)
- `web/` interface et PWA
- `tests/` intégration (Vitest) et navigateur (Playwright)
- `scripts/` sauvegarde, restauration, récupération du propriétaire
- `docs/` déploiement, administration, limites et vérifications

## En local
Node 22+, PostgreSQL 16.

    npm ci
    cp .env.example .env      # adapter ; NODE_ENV=development, DATABASE_SSL=off, APP_ORIGIN vide
    set -a; . ./.env; set +a
    npm run build && npm start   # http://localhost:3000

Sans variables `R2_*`, la messagerie fonctionne et les médias sont désactivés.
Les migrations s'appliquent au démarrage.

## Tests
    pip install 'moto[server]'        # faux stockage S3
    moto_server -p 5055 &
    createdb cg_test && createdb cg_e2e
    npm run typecheck && npm test
    npm run build && npm run test:e2e

Les tests **effacent** la base visée (`TEST_DATABASE_URL`) : jamais celle de production.

## Guides
[Déploiement](docs/DEPLOIEMENT.md) · [Administration](docs/ADMINISTRATION.md) · [Limites et vérifications](docs/LIMITES.md)
