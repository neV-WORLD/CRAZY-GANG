# Guide du propriétaire

## Créer le propriétaire
Au premier lancement, saisir `OWNER_SETUP_TOKEN`, un surnom et un secret (8 caractères minimum). L'écran disparaît ensuite ; la variable peut être supprimée.

## Inviter
⚙ Admin → Membres → **Créer une invitation**. Le lien s'affiche une seule fois, sert une fois et expire. L'envoyer à la bonne personne seulement. Révocation dans la liste.

## Gérer un membre
Déplier son nom : suspendre, retirer, couper les sessions, réinitialiser l'accès, nommer administrateur (propriétaire seul), cocher les permissions. Suspendre ou retirer déconnecte immédiatement. Un administrateur n'agit ni sur le propriétaire ni sur un autre administrateur.

## Salons, stickers, médias
- Salons : les cinq zones sont fermées au départ ; **Ouvrir** celles voulues.
- Stickers : n'ajouter que des images créées par le groupe ou sous licence.
- Stockage : occupation, quota, taille maximale, extensions désactivées, suppression des plus gros fichiers (hors messages privés). Alertes à 70 % et 85 %.

## Signalements et journal
Onglet **Activité**. Les messages privés ne sont pas affichés à l'administration.

## Export
Stockage → Exporter (propriétaire) : membres, salons, messages de salon, liste des fichiers. Ni secrets, ni sessions, ni messages privés. La sauvegarde technique complète (`npm run export`) contient tout.

## Secret du propriétaire oublié
    DATABASE_URL=... npx tsx scripts/owner-reset.ts

## Installer
- Android (Chrome) : menu ⋮ → Installer l'application.
- iPhone (Safari) : Partager → Sur l'écran d'accueil.
- Ordinateur (Chrome, Edge) : icône d'installation dans la barre d'adresse.
