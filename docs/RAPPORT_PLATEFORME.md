# Rapport — CRAZY GANG, plateforme immersive (2 janvier 2027)

## Branche et stratégie
Branche `feature/plateforme-immersive` = `neon-align-storage` (PR #1) + fusion de `main` (sélecteur d'emojis) + les nouveautés.
Aucun commit perdu ; la PR #1 n'est ni modifiée, ni fermée, ni fusionnée. La nouvelle PR est empilée sur sa branche, donc sans contradiction.

## Audit
- Production : `main` (fb59e47) sur Render ; base Neon avec le rôle propriétaire ; 2 comptes et des messages réels. Non modifiée.
- PR #1 : ouverte, non fusionnée, sans le commit des emojis.
- **Défaut trouvé dans la PR #1** : les 18 tables ont la RLS sans aucune politique. Avec le rôle `crazy_gang_app`, l'application n'aurait vu aucune donnée et n'aurait pas démarré. Corrigé ici et couvert par un test.
- Stockage Neon : les buckets privés `crazy-gang-media` et `uploads` existent ; clés, CORS et envoi réel non vérifiés.

## Matrice
| Fonctionnalité | État du code | Test | Prévisualisation | Production | Dépendance | Prochaine action |
|---|---|---|---|---|---|---|
| Navigation (Accueil, Messages, Explorer, Activités, Profil) | Opérationnel | navigateur | captures | non publié | — | publier |
| Envoyé / reçu / lu, infos du message | Opérationnel | API + navigateur | captures | non publié | migration 002 | publier |
| Centre d'activités, badges, réglage par salon | Opérationnel | API + navigateur | captures | non publié | migration 002 | publier |
| Sons, volume, heures calmes, ne pas déranger | Développé, non vérifié | heures calmes seulement | — | non publié | vrai appareil | écouter sur téléphone |
| Animations et mouvement réduit | Opérationnel | navigateur | captures | non publié | — | publier |
| Recherche globale, galerie de conversation | Opérationnel | API | captures | non publié | — | publier |
| Correctif du rôle limité (RLS, migrations) | Opérationnel | PostgreSQL local | — | non publié | — | publier avec le rôle propriétaire |
| Photos, vidéos, vocaux, documents | Développé, non vérifié | stockage simulé | captures | non vérifié | clés S3 Neon dans Render | ajouter les clés puis tester |
| Notifications push | Développé, non vérifié | — | — | non vérifié | vrai appareil | tester |
| Appels audio et vidéo | Première intégration LiveKit sur `feature/livekit-calls` | CI à vérifier ; aucun test réel | code uniquement | non publié | clé de service LiveKit dans Render, tests multi-appareils | configurer la clé et valider audio/vidéo |
| Fil, publications, stories, vidéos courtes | À développer | — | — | — | stockage | lot 4 |
| Communautés, forums, événements | À développer | — | — | — | — | lot 6 |
| Messages temporaires, profils étendus, activités, IA | À développer | — | — | — | consentement pour l'IA | lots suivants |

Retiré : le menu latéral « ☰ » sur téléphone, remplacé par la barre de navigation ; la liste des membres est dans Explorer.

## Tests (local, base et stockage de test)
`npm run typecheck` : réussi. `npm test` : 40/40. `npm run build` : réussi (avertissement : le sélecteur d'emojis dépasse 500 Ko). `npm run test:e2e` : 2/2. Mise à niveau d'une base 001 remplie vers 002 : données conservées. Lint : aucun outil configuré.

## Prévisualisation
Aucun lien en ligne : il faudrait une base séparée et ses secrets. Aperçu local : `npm ci && npm run build && npm run test:e2e`, captures dans `test-results/shots`.

## Publication
Non faite : le stockage et les appareils réels ne sont pas validés. La migration `002` est uniquement additive. Avant publication : sauvegarde (`scripts/backup.sh` ou branche Neon).
