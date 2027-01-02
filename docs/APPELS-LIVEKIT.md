# Appels CRAZY GANG — LiveKit

## Architecture

- CRAZY GANG reste l'autorité pour l'identité, les conversations et les permissions.
- Le backend vérifie la session CRAZY GANG et l'accès à la conversation avant de délivrer un jeton LiveKit temporaire.
- LiveKit Cloud transporte l'audio et la vidéo ; les médias ne transitent pas par Render ni PostgreSQL.
- Le navigateur charge le client officiel `livekit-client` depuis jsDelivr, version épinglée `2.26.3`.
- Les secrets API restent exclusivement côté serveur.

## Configuration

Projet LiveKit : `p_02maa3r6p17`, URL `wss://crazy-gang-ee2oh3ho.livekit.cloud`, région de données UE (Francfort).

Le 2 janvier 2027, Render a confirmé la présence des trois variables nécessaires :
- `LIVEKIT_URL`
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`

Seuls les noms des variables ont été vérifiés ; leurs valeurs ne sont ni lues ni exposées dans les journaux ou dans GitHub.

## Fonctionnalités de cette première tranche

- Appels audio et vidéo depuis les salons et les conversations privées.
- Invitations en temps réel aux membres connectés, avec acceptation et refus.
- Commandes microphone, caméra et raccrochage.
- Repli audio si l'accès caméra est refusé.
- Jetons JWT signés côté serveur, valables dix minutes, avec identité temporaire.
- Publication limitée aux pistes microphone et caméra ; pas de partage d'écran.
- Salle média LiveKit isolée pour chaque appel.

## Limites et contrôles encore nécessaires

- Aucun essai réel multi-appareils ou sur réseau mobile n'a encore été réalisé.
- Les appels entrants ne disposent pas encore d'une notification push dédiée.
- Pas d'enregistrement, d'historique détaillé, de partage d'écran ni de salles vocales permanentes.
- Une session d'appel expire au bout de deux heures si elle n'est pas terminée.
- Le SDK navigateur dépend du CDN jsDelivr.

## État de publication au 2 janvier 2027

- Branche de travail : `feature/livekit-calls`.
- PR #3 reste en brouillon ; elle cible `feature/plateforme-immersive`.
- La divergence de branche a été résolue par un commit de fusion, sans modification de `main`.
- Le CI du commit précédent `4f0299d` a réussi (typecheck, tests, build et E2E). Le commit de fusion suivant doit encore recevoir son propre contrôle CI.
- Les migrations 002 et 003 ne sont pas encore appliquées à la base de production.
- Aucun déploiement Render ni changement de données de production n'a été effectué.

## Porte de publication

Avant toute intégration dans `main` :
1. Obtenir un CI vert sur le dernier commit.
2. Intégrer ensemble les changements Neon et le correctif RLS des PR #1 et #2 ; ne jamais publier la PR #1 seule.
3. Vérifier le rôle PostgreSQL utilisé par Render et exécuter les migrations avec le rôle propriétaire.
4. Confirmer les identifiants de stockage Neon dans Render si l'envoi de médias doit rester actif.
5. Tester deux comptes sur des appareils distincts : appel audio, appel vidéo, refus, raccrochage, permissions caméra/micro et réseau mobile.
6. Tester les appels de groupe et vérifier qu'un utilisateur non autorisé ne peut pas rejoindre une conversation privée.

La configuration LiveKit est prête dans Render ; le code d'appel n'est pas encore en production.
