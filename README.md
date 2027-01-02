# CRAZY GANG

Messagerie privée sur invitation, installable (PWA). React + TypeScript + Vite, Fastify + WebSocket, Neon PostgreSQL et stockage privé S3-compatible (Neon Object Storage). Une seule origine pour l'interface, /api et /ws.

**Pas de chiffrement de bout en bout** : le serveur et ses administrateurs techniques peuvent traiter les messages. Les médias sont placés dans un bucket privé et servis par des URL signées de courte durée.

## Architecture
- server/ : API, temps réel, authentification par invitation, permissions, migrations (server/migrations)
- web/ : interface et PWA
- tests/ : intégration (Vitest) et navigateur (Playwright)
- scripts/ : sauvegarde, restauration, récupération du propriétaire
- docs/ : déploiement, administration, limites et vérifications

Le projet conserve son système d'accès par invitation, surnom et secret Argon2id. **Neon Managed Better Auth n'est pas raccordé à cette application** : ne pas supposer que sélectionner Better Auth dans Neon active automatiquement les comptes de CRAZY GANG.

## En local
Node 22+, PostgreSQL 16.

    npm ci
    cp .env.example .env
    # adapter ; NODE_ENV=development, DATABASE_SSL=off, APP_ORIGIN vide
    set -a; . ./.env; set +a
    npm run build && npm start

Sans les quatre variables de stockage AWS_* et NEON_STORAGE_BUCKET, les messages fonctionnent et les médias sont désactivés. Les migrations s'appliquent au démarrage.

## Tests
    pip install 'moto[server]'
    moto_server -p 5055 &
    createdb cg_test && createdb cg_e2e
    npm run typecheck && npm test
    npm run build && npm run test:e2e

Les tests **effacent** la base visée (TEST_DATABASE_URL) : jamais celle de production.

## Guides
[Déploiement](docs/DEPLOIEMENT.md) · [Administration](docs/ADMINISTRATION.md) · [Limites et vérifications](docs/LIMITES.md)
