# Appels CRAZY GANG — LiveKit

## Architecture

- CRAZY GANG reste l'autorité pour l'identité, les conversations et les permissions.
- Le backend Render vérifie la session CRAZY GANG et l'accès au salon avant de délivrer un jeton LiveKit temporaire.
- LiveKit Cloud transporte l'audio et la vidéo. Les médias ne transitent pas par le serveur web Render ni par PostgreSQL.
- Le navigateur charge le client officiel `livekit-client` à la demande depuis le CDN jsDelivr, version épinglée `2.26.3`.
- Les identifiants LiveKit ne doivent jamais être placés dans le navigateur, dans le dépôt, dans les journaux ou dans un message.

## Configuration requise

Variables serveur à ajouter dans Render > Environment :

- `LIVEKIT_URL` : `wss://crazy-gang-ee2oh3ho.livekit.cloud`
- `LIVEKIT_API_KEY` : clé API dédiée au backend CRAZY GANG.
- `LIVEKIT_API_SECRET` : secret correspondant.

Le projet LiveKit est configuré avec la région de données `eu` (Union européenne / Francfort) et l'URL de serveur ci-dessus. Le routage média reste mondial pour privilégier le chemin réseau le plus proche ; le forcer en Europe est une option de conformité distincte qui peut augmenter la latence et nécessite une offre LiveKit supérieure.

La connexion OAuth disponible pour cette mission autorise la lecture du projet, mais LiveKit a refusé la création d'une clé API par l'API OAuth. Aucune clé personnelle n'a été réutilisée. Il faut générer une clé de service dédiée depuis l'environnement local avec la procédure LiveKit indiquée par le CLI, puis copier ses valeurs directement dans Render. Ne jamais communiquer le secret dans ChatGPT ni le commiter.

## Fonctionnalités incluses dans cette première tranche

- Appels audio et vidéo depuis un salon ou une conversation privée.
- Invitation en temps réel des membres connectés.
- Acceptation / refus d'un appel entrant.
- Commandes micro, caméra et raccrochage.
- Jetons à durée limitée, identité LiveKit propre à chaque connexion.
- Vérification côté serveur que l'utilisateur est membre de la conversation avant de recevoir un jeton.
- Une salle média LiveKit isolée par appel.
- Fin d'appel propagée aux participants.

## Limites actuelles / validations nécessaires

- Aucun test réel multi-appareils ou sur réseau mobile n'a encore été exécuté.
- Le secret de service LiveKit n'est pas encore configuré dans Render ; les appels répondront donc `503` tant que les trois variables ne sont pas présentes.
- Les appels entrants sont signalés aux membres connectés ; une notification push dédiée aux appels n'est pas encore incluse.
- Pas encore de partage d'écran, enregistrement, historique détaillé, appel de groupe planifié ou salles vocales permanentes.
- Les appels actifs expirent au bout de deux heures si aucun participant ne les termine.
- Le SDK navigateur est chargé à la demande depuis jsDelivr ; la disponibilité du CDN est donc une dépendance de cette bêta.

## Ordre de validation avant publication

1. Ajouter la clé de service dédiée à Render, sans l'exposer dans GitHub.
2. Lancer le CI de la branche et corriger toute erreur.
3. Tester deux comptes sur deux appareils dans un appel audio privé.
4. Tester vidéo, refus, raccrochage, changement Wi-Fi / données mobiles et permissions caméra / microphone.
5. Répéter avec un salon de groupe et plusieurs participants.
6. Vérifier qu'un compte extérieur au salon privé reçoit un refus serveur.
7. Publier uniquement après les contrôles de sécurité et de stockage documentés dans `docs/PORTES-DE-PUBLICATION.md`.

Aucun changement de production n'est effectué par cette branche.
