# Déploiement (budget zéro)

Aucune clé ne doit entrer dans Git. Elles se saisissent uniquement dans Render.

## 1. Dépôt GitHub
Créer un dépôt **vide** `CRAZY-GANG` (sans README), de préférence privé, puis y pousser ce code.

## 2. Base PostgreSQL (Supabase Free)
1. Créer un projet, région Europe (Francfort).
2. **Connect** → chaîne **Session pooler** (port 5432). La connexion directe est en IPv6 et Render ne l'atteint pas.
3. Conseillé : Database → SSL Configuration → télécharger le certificat et coller son contenu dans `DATABASE_CA_CERT` (la chaîne TLS est alors vérifiée).

Attention : les conditions de Supabase réservent le service à un usage professionnel. À lire avant de l'utiliser pour un groupe d'amis. Toute autre base PostgreSQL gratuite et durable (Neon, par exemple, après lecture de ses conditions) fonctionne sans changer le code. Ne pas utiliser Render Postgres Free : elle expire après 30 jours.

## 3. Stockage (Cloudflare R2)
L'activation de R2 demande en général un moyen de paiement, et le dépassement des quotas est facturé. L'application bloque à 8 Go ; configurer aussi une alerte de facturation.

1. R2 → Create bucket `crazy-gang-media`. Laisser l'accès public **désactivé**.
2. Manage R2 API Tokens → jeton **Object Read & Write** limité à ce bucket.
3. Bucket → Settings → CORS policy (mettre l'adresse réelle) :

        [{"AllowedOrigins":["https://crazy-gang.onrender.com"],"AllowedMethods":["GET","PUT","HEAD"],"AllowedHeaders":["*"],"MaxAgeSeconds":3600}]

4. Conserver la règle de cycle de vie qui abandonne les envois multipart incomplets (7 jours).

`R2_ENDPOINT` = `https://<account-id>.r2.cloudflarestorage.com`.

## 4. Render
New → Blueprint → choisir le dépôt (`render.yaml`, plan **free**). Saisir les variables demandées.
`OWNER_SETUP_TOKEN` est généré : le lire dans Environment.
Avec un domaine personnalisé, définir `APP_ORIGIN` avec son adresse.

Notifications push (facultatif) : `npx web-push generate-vapid-keys`, puis renseigner les trois variables `VAPID_*`.

## 5. Vérifier
`/healthz` doit répondre `{"ok":true}`. Ouvrir l'application sur un téléphone, créer le propriétaire, envoyer une image dans le salon.

## Sauvegarde et restauration
    DATABASE_URL=... npm run export                     # pg_dump dans backups/
    TARGET_DATABASE_URL=... scripts/restore.sh backups/fichier.dump

Sauvegarder chaque semaine (le plan gratuit n'a pas de sauvegarde automatique). Les médias se copient à part, par exemple `rclone sync r2:crazy-gang-media ./medias`.
Une migration déjà appliquée ne se modifie pas : ajouter un nouveau fichier numéroté, après sauvegarde.
