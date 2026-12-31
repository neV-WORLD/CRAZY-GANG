# Limites et vérifications (31 décembre 2026)

## Offres gratuites (à revérifier au déploiement)
| Service | Limites | Source |
|---|---|---|
| Render Free | Mise en veille après 15 min sans trafic, réveil d'environ 1 min ; 750 h par mois et par espace, **partagées avec les autres services gratuits du compte** ; disque effacé à chaque redémarrage | https://render.com/docs/free |
| Supabase Free | 500 Mo de base, 5 Go d'egress, pause après une semaine d'inactivité, pas de sauvegarde automatique ; usage professionnel selon ses conditions | https://supabase.com/pricing · https://supabase.com/terms |
| Cloudflare R2 | 10 Go-mois, 1 M d'opérations A, 10 M d'opérations B, egress gratuit ; au-delà : facturé | https://developers.cloudflare.com/r2/pricing/ |

Les conditions d'âge des comptes fournisseurs n'ont pas été vérifiées : le titulaire du compte doit les lire.

## Ce qui n'a pas été testé
- Aucun téléphone réel : Android simulé dans Chromium ; iPhone/Safari non testé (installation, micro, lecture audio).
- Vrai Cloudflare R2 et vraie base Supabase (tests sur PostgreSQL local et S3 simulé `moto`).
- Notifications push réelles.
- Mesure de performance, audit de contraste, audit de sécurité indépendant.
- Fichier proche de 1 Go sur réseau mobile (testé : 9 Mo en 2 segments avec reprise).

## Limites connues
- Une seule instance serveur (présence et limitation de cadence en mémoire).
- Au retour du réseau, seuls les 40 derniers messages sont resynchronisés ; les plus anciens se rechargent avec « messages précédents ».
- La reprise d'un envoi de fichier demande de resélectionner le même fichier si l'application a été fermée.
- Pas d'aperçu enrichi des liens ; GIF envoyés comme fichiers (pas de moteur de recherche de GIF).
- La vérification des fichiers porte sur leur type réel, ce n'est pas un antivirus.
- `npm audit` : 2 alertes modérées (`glob`, via `@fastify/static`) sur une option que l’application n’utilise pas ; la correction proposée est un retour en arrière de version.
- Mini-jeux, salons vocaux et 3D : non réalisés (priorité 3).
