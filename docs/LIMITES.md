# Limites et vérifications (1er janvier 2027)

Les quotas changent : vérifier les pages officielles avant d'ouvrir le groupe à davantage de membres ou d'augmenter les volumes.

## Offres gratuites retenues

| Service | Quotas / comportement pertinents | Conséquence pour CRAZY GANG |
|---|---|---|
| Render Free Web Service | Mise en veille après 15 min sans trafic, réveil à froid pouvant prendre environ une minute ; 750 heures mensuelles partagées dans l'espace ; pas de disque persistant | Le premier accès peut être lent. Ne jamais conserver des fichiers sur le disque local du serveur. |
| Neon Free PostgreSQL | 1 Go de stockage par projet ; 100 CU-hours par projet et par mois ; calcul suspendu après 5 min d'inactivité ; 5 Go de transfert réseau par projet et par mois | Historique, index et pièces jointes ne doivent pas remplir la base. Le transfert est partagé entre Postgres, Object Storage et Functions. |
| Neon Object Storage Free | 5 Go par projet ; stockage régional, sans CDN ; les téléchargements consomment le quota de transfert réseau Neon | Le code plafonne le volume des pièces jointes à 4 Go et chaque fichier à 1 Go pour garder une marge. |

Sources officielles :
- Render : https://render.com/docs/free
- Neon plans : https://neon.com/docs/introduction/plans
- Neon Object Storage : https://neon.com/docs/storage/overview

Sur Neon Free, dépasser le quota mensuel de transfert suspend le calcul du projet jusqu'au prochain cycle ou à un changement de plan ; ce n'est pas une capacité illimitée. Les plans payants facturent le stockage ou les transferts selon les tarifs publiés. Aucun passage à un plan payant ne doit être fait sans décision explicite du propriétaire.

## Vérifications déjà réalisées

- CI GitHub sur le commit initial : succès.
- Vérification TypeScript, tests Vitest, compilation Vite et scénario navigateur Playwright : succès.
- Les tests de médias emploient un stockage S3 simulé (moto) et PostgreSQL local.
- Le serveur et les routes de l'application sont présents dans le dépôt.

## Vérifications de production encore nécessaires

- Connexion réelle à la base Neon de ce projet.
- Existence du bucket privé crazy-gang-media sur la branche de production et validité de son credential.
- Règle CORS Neon sur le domaine exact de l'application.
- Test réel d'upload multipart et de téléchargement depuis un téléphone.
- Fonctionnement du premier démarrage propriétaire avec OWNER_SETUP_TOKEN.
- Installation réelle Android et iPhone/Safari.
- Notifications push réelles.
- Audit indépendant de sécurité, de contraste et de performance.

## Limites connues de la version actuelle

- Une seule instance serveur ; présence et limitation de cadence en mémoire.
- Les 40 derniers messages sont resynchronisés au retour du réseau ; les plus anciens se rechargent avec « messages précédents ».
- La reprise d'un envoi demande de resélectionner le même fichier si l'application a été fermée.
- Pas d'aperçu enrichi des liens ; GIF envoyés comme fichiers, sans moteur de recherche intégré.
- La vérification des fichiers porte sur leur type réel, ce n'est pas un antivirus.
- npm audit : 2 alertes modérées (glob, via @fastify/static) déjà recensées ; à réexaminer sans imposer un retour arrière de dépendance.
- « Reçu » signifie que le contenu est arrivé sur au moins un appareil connecté du destinataire ; il n'y a pas d'accusé quand l'application est fermée et ne reçoit qu'une notification push.
- Les messages envoyés avant la migration 002 n'ont pas d'accusés : aucune date n'est inventée.
- Les heures calmes sont appliquées dans l'application ; les notifications push ne respectent que « Ne pas déranger » et le réglage par salon.
- Les sons ne jouent qu'après un premier geste sur la page (règle des navigateurs).
- Appels audio/vidéo : première intégration LiveKit sur une branche de développement ; non configurée en production, clé serveur absente et tests multi-appareils à effectuer.
- Live, fil social, stories, communautés, événements, messages temporaires et assistant IA : non développés.
- Aucun outil de lint n'est configuré.
- Mini-jeux, salons vocaux et avatars 3D animés ne sont pas réalisés dans cette bêta.
