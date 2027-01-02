# Déploiement CRAZY GANG — Neon + Render

Cette configuration vise une bêta privée avec un budget initial de 0 FCFA. Les offres gratuites ont des quotas stricts : « libre » ne signifie pas « illimité ».

**Aucun secret ne doit entrer dans GitHub, le code source, une capture publique ou un message.** Les valeurs privées sont saisies uniquement dans l'environnement du service Render.

## 1. Architecture retenue

- **Application et WebSocket :** Render Web Service, région Frankfurt, plan Free.
- **Base :** Neon PostgreSQL, région Frankfurt (aws-eu-central-1).
- **Fichiers :** Neon Object Storage, bucket privé, accès via URL S3 présignées.
- **Interface :** PWA servie par le même serveur que l'API et /ws.

Le code utilise PostgreSQL avec le pilote pg. La chaîne de connexion du serveur doit être la chaîne Neon **pooled** (hôte avec -pooler). Les migrations utilisent un verrou consultatif transactionnel, compatible avec le mode de pool transactionnel de Neon.

## 2. Neon — base PostgreSQL

1. Ouvrir le projet Neon existant et sélectionner sa branche de production (normalement main).
2. Cliquer sur **Connect** et activer **Connection pooling** si ce n'est pas déjà fait.
3. Copier la chaîne PostgreSQL pooled complète. Elle contient un identifiant et un mot de passe : ne pas la publier.
4. Dans Render, la coller dans la variable DATABASE_URL.

La connexion doit utiliser TLS. Le code vérifie le certificat du serveur par défaut. Ne désactiver DATABASE_SSL qu'en développement local.

**Important :** ne lance jamais les tests automatisés contre la base Neon de production. Le script de tests peut supprimer et recréer des tables dans la base de test désignée par TEST_DATABASE_URL.

## 3. Neon — Object Storage privé

Le code attend les variables S3 officielles de Neon. Dans le projet et la branche utilisés par CRAZY GANG :

1. Vérifier qu'un bucket nommé crazy-gang-media existe. Sinon, le créer avec l'accès **private** (pas public_read).
2. Dans **Connect → Storage**, récupérer l'endpoint S3, la région et les identifiants de stockage. Le credential doit disposer des droits storage:read et storage:write et être associé à la branche de production.
3. Les identifiants sont des secrets de serveur : ils ne doivent jamais être envoyés au navigateur.
4. Configurer le CORS du bucket pour autoriser uniquement https://crazy-gang.onrender.com :

       CORSRules:
         - AllowedOrigins: ["https://crazy-gang.onrender.com"]
           AllowedMethods: ["GET", "PUT", "HEAD"]
           AllowedHeaders: ["*"]
           ExposeHeaders: ["ETag"]
           MaxAgeSeconds: 3000

   Les envois multipart directs depuis le navigateur ont besoin de lire le header ETag. Si un domaine personnalisé est ajouté plus tard, il faudra l'ajouter explicitement à AllowedOrigins.

5. Utiliser les valeurs copiées pour renseigner dans Render :
   - AWS_ENDPOINT_URL_S3 : endpoint de l'onglet Storage.
   - AWS_REGION : région affichée par Neon (pour Frankfurt : eu-central-1).
   - AWS_ACCESS_KEY_ID : identifiant du credential Neon.
   - AWS_SECRET_ACCESS_KEY : secret du credential Neon.
   - NEON_STORAGE_BUCKET : crazy-gang-media.

Les buckets créés via l'API S3 peuvent ne pas avoir de règle CORS initiale. Toujours vérifier la règle dans Neon avant de tester les uploads. Ne pas rendre le bucket public pour contourner CORS.

## 4. Render — service existant

Le dépôt contient déjà render.yaml et le service crazy-gang existe sur Render à l'adresse :

https://crazy-gang.onrender.com

Le service existant suit la branche main, région Frankfurt, plan Free, commande de compilation npm ci --include=dev && npm run build, démarrage npm start et contrôle /healthz.

Après fusion du correctif Neon dans main, ouvrir le service dans Render → **Environment** et saisir les variables suivantes :

| Variable | Valeur |
|---|---|
| DATABASE_URL | chaîne Neon pooled complète |
| DATABASE_SSL | on |
| AWS_ENDPOINT_URL_S3 | endpoint S3 Neon |
| AWS_REGION | eu-central-1 pour Frankfurt |
| AWS_ACCESS_KEY_ID | credential Neon |
| AWS_SECRET_ACCESS_KEY | secret du credential Neon |
| NEON_STORAGE_BUCKET | crazy-gang-media |
| STORAGE_LIMIT_BYTES | 4000000000 |
| MAX_FILE_BYTES | 1000000000 |
| APP_ORIGIN | https://crazy-gang.onrender.com |

**Rôle de base de données.** Deux réglages sont valables :

- simple : `DATABASE_URL` avec le rôle propriétaire (`neondb_owner`), sans autre variable ;
- rôle limité : `DATABASE_URL` avec `crazy_gang_app` **et** `MIGRATION_DATABASE_URL` avec le rôle propriétaire (connexion directe, sans « pooler »).

Ne passe pas au rôle limité avant qu'une version contenant la migration `002` ait démarré une fois avec le rôle propriétaire : c'est ce démarrage qui crée les droits et les politiques RLS du rôle limité. Sans eux, le rôle limité ne voit aucune donnée.

OWNER_SETUP_TOKEN doit également être présent et rester secret. Le Blueprint peut le générer automatiquement ; sur un service déjà créé manuellement, vérifier sa présence dans Environment et le définir comme secret aléatoire long s'il manque. Il sert uniquement à créer le premier propriétaire et ne doit jamais être communiqué aux autres membres.

Les variables VAPID_* sont facultatives ; les notifications push peuvent rester désactivées pour le premier essai.

**Ne pas cliquer sur un changement de plan payant.** Le plan Free met le serveur en veille après une période d'inactivité ; le premier accès peut donc prendre du temps. Neon Free suspend également son calcul après cinq minutes sans activité. Ces comportements ne signifient pas que les conversations sont supprimées.

## 5. Création du propriétaire et invitations

1. Une fois le déploiement sain, vérifier https://crazy-gang.onrender.com/healthz : réponse attendue {"ok":true}.
2. Ouvrir l'application et créer le propriétaire avec OWNER_SETUP_TOKEN, un surnom et un secret personnel d'au moins 8 caractères.
3. Dans **Admin → Membres**, générer une invitation individuelle pour chaque ami. Chaque lien est à usage unique et expire.
4. Chaque membre choisit son secret personnel. Le surnom seul ne donne pas accès au compte.

## 6. Vérifications avant de partager le lien

- Connexion et déconnexion du propriétaire.
- Création et révocation d'une invitation.
- Connexion d'un second membre sur un autre appareil.
- Message dans le salon général et réception en direct.
- Conversation privée entre deux membres.
- Upload et téléchargement d'une image dans le bucket privé.
- Refus d'un accès non invité et d'un accès à un message privé par un autre membre.
- Installation PWA sur au moins un téléphone Android ; iPhone/Safari doit être vérifié séparément.

## 7. Sauvegarde et restauration

Le plan Neon Free inclut une courte fenêtre de restauration et un seul instantané manuel ; il ne fournit pas de sauvegarde planifiée. Exporter régulièrement PostgreSQL avec une **connexion directe** (pas pooled) et conserver le fichier en lieu sûr.

Pour les médias, prévoir une copie séparée du bucket. Ne jamais supposer qu'une sauvegarde de PostgreSQL contient les objets du stockage.

Une migration déjà appliquée ne se modifie pas : ajouter un nouveau fichier SQL numéroté, après sauvegarde.
