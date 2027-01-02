# Portes de publication — CRAZY GANG

Date de préparation : 2 janvier 2027  
Périmètre : PR #1 `neon-align-storage` et PR #2 `feature/plateforme-immersive`.

Ce document est une liste de contrôle opérationnelle. Il ne constitue ni une autorisation de fusion ni la preuve que les services externes ont été configurés.

## 1. État de référence

- Le service Render `crazy-gang` suit `main` et déploie automatiquement les nouveaux commits.
- La production observée utilise le commit `fb59e47c96be8e1287219e1ffd5306e5b30d8047`.
- PR #1 adapte le backend à Neon PostgreSQL et Neon Object Storage.
- PR #2 est empilée sur la branche de PR #1 et ajoute notamment la plateforme immersive ainsi que la migration additive `002_receipts_notifications.sql`.
- Le rapport de PR #2 signale un défaut de la seule PR #1 : le rôle applicatif limité ne pouvait pas lire les tables protégées par RLS. Le correctif est inclus dans la branche de PR #2.

**Conséquence : ne pas fusionner ni déployer PR #1 isolément.** La correction RLS de PR #2 doit faire partie du changement intégré avant que le service de production bascule vers le rôle applicatif limité.

## 2. Contrôles avant toute fusion

### GitHub
- [ ] PR #1 et PR #2 sont relues sur leurs derniers commits.
- [ ] PR #2 n'est plus en brouillon et sa CI est verte.
- [ ] La comparaison confirme que PR #2 contient toujours la correction RLS et la migration 002.
- [ ] Aucun secret, jeton, URL de connexion complète ou export de données n'apparaît dans les fichiers, commits, commentaires ou journaux.
- [ ] L'ordre d'intégration respecte l'empilement : intégrer d'abord PR #2 dans la branche de PR #1, puis intégrer l'ensemble dans `main`. Ne pas fusionner PR #1 avant d'y avoir intégré le correctif de PR #2.

### PostgreSQL / Neon
- [ ] Confirmer le projet et la branche Neon de production sans afficher de chaîne de connexion.
- [ ] Faire et vérifier une sauvegarde de la base avant le déploiement.
- [ ] Confirmer la stratégie de rôle dans Render :
  - premier passage des migrations avec le rôle propriétaire, via une connexion pooled dans `DATABASE_URL` ; ou
  - rôle limité dans `DATABASE_URL` avec `MIGRATION_DATABASE_URL` propriétaire et direct, selon le guide de déploiement.
- [ ] Ne basculer vers `crazy_gang_app` qu'après avoir confirmé que la version contenant le correctif RLS a démarré avec les privilèges nécessaires et que les contrôles de lecture/écriture sont concluants.
- [ ] Vérifier que la migration 002 n'a pas déjà été appliquée avant de la rejouer manuellement.
- [ ] Ne jamais exécuter `npm test` ou `npm run test:e2e` contre la base de production : les tests peuvent effacer la base définie par `TEST_DATABASE_URL`.

### Stockage privé
- [ ] Confirmer que le bucket `crazy-gang-media` est privé.
- [ ] Confirmer que les variables serveur `AWS_ENDPOINT_URL_S3`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` et `NEON_STORAGE_BUCKET` sont présentes dans Render, sans copier leurs valeurs dans GitHub.
- [ ] Confirmer la règle CORS de l'origine de production et la lecture du header `ETag`.
- [ ] Tester un envoi et un téléchargement avec un compte autorisé, puis vérifier qu'un compte non autorisé ne peut pas récupérer le média.

### Render
- [ ] Confirmer la présence de `OWNER_SETUP_TOKEN` sans l'afficher ni le communiquer.
- [ ] Confirmer que le service suit `main`, que la commande de build et le contrôle `/healthz` sont corrects.
- [ ] Ne modifier ni le plan, ni les ressources payantes.
- [ ] Noter le dernier commit de production et l'identifiant du déploiement avant la fusion.

## 3. Vérifications après déploiement

Effectuer ces contrôles manuellement avec des comptes de test autorisés :

1. `GET /healthz` retourne `{"ok":true}`.
2. Connexion et déconnexion fonctionnent.
3. Le propriétaire et un membre ordinaire voient uniquement les fonctions permises par leur rôle.
4. Un message de salon est envoyé et reçu en temps réel.
5. Une conversation privée reste inaccessible aux autres membres.
6. Les accusés envoyé/reçu/lu et le centre d'activités fonctionnent.
7. Un média peut être envoyé et téléchargé par un membre autorisé ; l'accès direct non autorisé est refusé.
8. La navigation mobile, les sons et les préférences de réduction des animations sont vérifiés sur un appareil réel.
9. Les journaux ne contiennent ni secret ni contenu privé de conversation.

Consigner le commit déployé, l'identifiant Render, l'heure du contrôle et le résultat de chaque point. Un statut Render « live » ne remplace pas ces essais fonctionnels.

## 4. Arrêt et retour arrière

Arrêter la publication et ne pas partager le lien aux membres si la santé du service, les permissions, les messages privés ou l'accès aux médias ne sont pas conformes.

La migration 002 est annoncée comme additive, mais une migration appliquée ne doit pas être supprimée ni modifiée pour tenter un retour arrière. Avant de revenir à un ancien commit applicatif, vérifier sa compatibilité avec le schéma déjà migré. Si cette compatibilité n'est pas démontrée, conserver l'état de la base et préparer un correctif applicatif en avant.

## 5. État de cette liste de contrôle

Au 2 janvier 2027 :
- CI du commit de tête de PR #2 : succès.
- Déploiement Render de `main` : statut `live` pour le commit de production indiqué plus haut.
- Accès HTTP public à l'application et à `/healthz` : non confirmé par la vérification web de cette mission.
- Secrets Render, connexion réelle Neon, stockage réel, migration en production et parcours multi-appareils : non vérifiés ici.
- PR #1 et PR #2 : ouvertes ; aucune fusion ni bascule de production effectuée dans cette mission.

**Prochaine étape :** compléter les contrôles de secrets et de base dans les consoles autorisées, puis faire relire la PR #2 avant de modifier l'ordre d'intégration.
