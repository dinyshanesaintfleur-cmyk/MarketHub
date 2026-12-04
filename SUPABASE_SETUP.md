# Connecter Markethub à Supabase

## État vérifié le 2 décembre 2026

- Le projet Supabase **MarketHub** actuellement ouvert dans le compte utilisateur est actif.
- Le schéma Markethub (11 tables) a été créé dans ce projet le 2 décembre 2026, avec RLS activé et sans accès public aux tables.
- Une vérification dans SQL Editor confirme que les données ont été transférées dans ce projet. L’erreur `relation "public.users" does not exist` venait de l’absence initiale de schéma dans ce projet.
- Un import antérieur a été fait dans un autre projet (`oxjahmswflurmkzfqyfl`) par erreur. Le projet MarketHub ouvert ici est `rmmpadzgkuizshobvshl`; les données de l’autre projet n’ont pas été supprimées.
- Le backend Node/Express est maintenant connecté à PostgreSQL via le Session Pooler du projet cible. Le secret est stocké uniquement dans le `.env` local, après réussite de `SELECT 1`.
- `MARKETHUB_SUPABASE_PROJECT_REF` fixe le projet attendu (`rmmpadzgkuizshobvshl`). Les scripts de développement et le serveur en production comparent cette référence à l’URL de connexion avant de lancer l’API afin d’éviter une connexion silencieuse au projet homonyme `oxjah...`.
- Le certificat racine officiel Supabase est conservé dans `certs/supabase-prod-ca-2021.crt`; le client Node vérifie toujours la chaîne TLS avec `rejectUnauthorized: true`.
- Vérification du 2 décembre 2026 : `http://127.0.0.1:4174/api/health` renvoie `{"ok":true,"database":"postgres"}`; le frontend web répond `200` sur `http://127.0.0.1:4175/`.
- Le tableau de bord actuellement connecté confirme que le projet **MarketHub** (`rmmpadzgkuizshobvshl`) est **Healthy**. Son panneau Connect affiche le Session Pooler `aws-1-us-west-2.pooler.supabase.com:5432`, base `postgres`, utilisateur `postgres.rmmpadzgkuizshobvshl`.
- Vérification du 4 décembre 2026 : la connexion Supabase MCP actuelle ne liste que l’ancien projet homonyme `oxjahmswflurmkzfqyfl` et refuse l’accès au projet cible; ne pas modifier ce homonyme. La connexion PostgreSQL locale privée a été vérifiée sur `rmmpadzgkuizshobvshl` et a servi à appliquer/enregistrer la migration de présence.
- L’URI de ce pooler contient le marqueur `[YOUR-DATABASE-PASSWORD]`; Supabase ne révèle pas le mot de passe existant. L’outil MCP Supabase connecté est relié à un autre projet `oxjah...`, et ne donne pas l’URI privée du projet cible.
- Les fichiers du site React, du serveur Express et de l’application Capacitor ne sont pas stockés dans la base Supabase. Ils restent dans ce dossier et doivent être versionnés/déployés vers un hébergeur d’applications.

Le fichier `SUPABASE_SETUP_SCHEMA.sql` contient le schéma exécuté. Il peut être rejoué sans recréer les tables déjà présentes.

## Basculer le test local vers PostgreSQL

1. Dans le tableau de bord de Supabase, ouvre le projet **Markethub**, puis **Connect**.
2. Le panneau Session Pooler de ce projet donne ce modèle : `postgresql://postgres.rmmpadzgkuizshobvshl:[YOUR-DATABASE-PASSWORD]@aws-1-us-west-2.pooler.supabase.com:5432/postgres`.
3. Vérifie que `.env` contient `MARKETHUB_SUPABASE_PROJECT_REF=rmmpadzgkuizshobvshl`. Sur ce poste, `DATABASE_URL` est déjà renseignée et validée. Pour une configuration sur une autre machine, lancer `powershell -ExecutionPolicy Bypass -File .\scripts\configure-supabase.ps1` depuis le dossier Markethub. Le script demande le mot de passe de façon masquée, valide TLS avec le certificat racine officiel `certs/supabase-prod-ca-2021.crt`, teste `SELECT 1` sur le pooler et n’écrit `DATABASE_URL` dans `.env` qu’après une connexion valide. La vérification TLS reste activée : ne la désactive pas.
4. Enregistre `.env` localement. Il est exclu du dépôt par `.gitignore`; ne l’ajoute jamais à Git, à une variable `VITE_...`, à l’APK ou au code React.
5. Démarre l’app avec `npm run dev`, puis vérifie `http://localhost:4174/api/health`. La réponse doit contenir `"database":"postgres"`. Si elle affiche `sqlite`, l’API n’a pas chargé `DATABASE_URL`.

### Aperçu web isolé avec le backend Supabase

Pour laisser un autre aperçu SQLite tourner sur les ports habituels sans mélanger ses données avec la base connectée, lance `npm run dev:supabase`. Le backend écoute seulement sur `127.0.0.1:4176`, Vite sur `127.0.0.1:4177`, et les requêtes `/api` et `/uploads` de cette page sont envoyées au backend Supabase. La commande refuse de lancer le frontend si l’API ne confirme pas `database: postgres`. Ouvre `http://127.0.0.1:4177/`; ce mode reste local et n’expose pas la base sur Internet.

En production, le serveur exige `MARKETHUB_RUNTIME_DATABASE_URL` et refuse de démarrer sur SQLite ou avec le rôle administrateur PostgreSQL. En développement local, `DATABASE_URL` peut utiliser le rôle actuel; SQLite reste disponible pour les essais sans configuration Supabase.

La chaîne Session pooler contient un mot de passe de base de données. Garde-la uniquement dans le `.env` local ou dans les secrets de l’hébergeur, jamais dans le chat, le SQL Editor, le frontend, l’APK ou Git. Sur ce poste, l’état PostgreSQL est vérifié avec `http://127.0.0.1:4174/api/health`.

L’URI de base et l’adresse HTTPS de l’API sont deux réglages différents. Sur Android, `VITE_API_BASE_URL` devra indiquer l’API Node déployée en HTTPS; il ne doit pas contenir le mot de passe PostgreSQL. Sur le web, le frontend passe par cette API. Le code React actuel ne fait pas d’accès direct à la base.

## Déploiement réel

Pour mettre Markethub en ligne, déploie le serveur Express sur un hébergeur Node avec les variables secrètes configurées sur cet hébergeur, puis déploie le frontend web et compile la version Android avec l’URL HTTPS de l’API. Supabase garde PostgreSQL et peut héberger les médias avec Storage, mais l’API Express actuelle doit tourner sur un hébergeur Node séparé, à moins de la réécrire pour Supabase Edge Functions.

Les migrations de schéma doivent aussi être conservées comme fichiers SQL versionnés dans le projet avant les prochaines modifications. Les photos/vidéos sont actuellement écrites dans `data/uploads` sur le disque du serveur : il faudra les déplacer vers Supabase Storage pour un déploiement qui peut redémarrer ou utiliser plusieurs serveurs.

## Transfert des données vers le bon projet — terminé

Les données de `data/markethub.sqlite` sont importées dans le projet MarketHub relié au compte utilisateur. Les nombres vérifiés dans SQL Editor sont : 12 utilisateurs, 6 produits, 6 publications, 2 conversations, 4 stories, 5 abonnements, 2 messages, 7 réactions et 5 commentaires. Les 6 comptes de démonstration sont inclus. Les sessions ne sont pas copiées; les membres devront se reconnecter. Un import antérieur existe aussi dans le projet distinct `oxjahmswflurmkzfqyfl`.

L’import ponctuel a été effectué depuis l’éditeur SQL Supabase dans une transaction, à partir d’un export généré localement en lecture seule avec `scripts/export-sqlite-to-supabase-sql.mjs`. Pour préparer un export manuel futur vers une destination vide, la commande `node scripts/export-sqlite-to-supabase-sql.mjs | Set-Clipboard` copie le SQL dans le presse-papiers Windows. Ce SQL contient des hachages de mots de passe et des messages chiffrés : ne le partage pas et colle-le seulement dans le SQL Editor du bon projet. Il vérifie que les tables cibles sont vides avant insertion. La base SQLite locale reste intacte.

Les photos et vidéos ne sont pas copiées par cet import. Les chemins locaux comme `/uploads/...` exigent que les fichiers de `data/uploads` soient aussi envoyés dans un bucket Storage et que leurs URL soient mises à jour. La même `MESSAGE_ENCRYPTION_KEY` doit rester disponible côté serveur pour lire les messages transférés.

Le script `scripts/migrate-sqlite-to-supabase.mjs` peut aussi servir pour un futur import via `DATABASE_URL`. Son aperçu est sans écriture; sa commande `--apply` refusera d’importer dans une destination non vide afin d’éviter les doublons.

## Sécurité et état avant l’ouverture publique

Vérification du 4 décembre 2026 sur le projet exact `rmmpadzgkuizshobvshl` : les 11 tables ont RLS et les rôles publics `anon`/`authenticated` n’ont pas accès aux données. Le backend utilise `markethub_runtime`, un rôle distinct du propriétaire `postgres`, sans superutilisateur, `BYPASSRLS` ni `CREATEROLE`, limité aux tables Markethub et aux politiques serveur dédiées; sa connexion TLS a été vérifiée. La migration `20261204162529_add_user_presence` ajoute uniquement `users.last_seen_at`; elle est enregistrée dans l’historique Supabase. Le statut n’est renvoyé par l’API que dans les conversations dont l’utilisateur connecté est membre. L’API HTTPS publique, sa configuration d’e-mail, les sauvegardes/restaurations, le transfert des médias vers Storage et une revue finale avant lancement restent à faire. Aucun système ne peut garantir qu’une application est impossible à pirater.

Ne remplace pas `MESSAGE_ENCRYPTION_KEY` lors du déploiement d’une base qui contient déjà des messages chiffrés; garde-la secrète et sauvegardée avec accès restreint. Perdre cette clé rend les anciens messages illisibles.

### Récupération de mot de passe

La table `public.password_reset_tokens` est maintenant créée dans la base MarketHub active; sa migration est conservée dans `supabase/migrations/`. Elle est protégée par RLS sans accès via les rôles `anon` et `authenticated`; seule l’API privée du serveur gère les jetons. En local sans service e-mail, l’API renvoie un lien de test à l’interface. Pour la production, configure `RESEND_API_KEY`, `RESEND_FROM_EMAIL` avec un expéditeur vérifié et `PUBLIC_APP_URL` en HTTPS sur le serveur API. L’expéditeur et l’origine publique doivent être disponibles dans les secrets/environnements de l’hébergeur, jamais dans Vite.
