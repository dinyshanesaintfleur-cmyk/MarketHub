# Déploiement de Rinivo sans Render

## Compte et projet Supabase confirmés

Le compte ouvert dans le tableau de bord est l’organisation `dinyshanesaintfleur-cmyk`. Le projet sélectionné est **Rinivo**, référence `rmmpadzgkuizshobvshl`, branche `main`. La configuration `.env` locale vise cette même référence.

La vérification en lecture seule du 15 décembre 2026 confirme les 13 tables requises, RLS actif, aucun accès en lecture aux tables privées pour `anon` ou `authenticated` et le rôle `markethub_runtime` sans privilèges d’administration. Les comptes et contenus n’ont pas été exportés dans cette passe.

## Render

Render est retiré du projet à la demande de l’utilisateur. Le dépôt ne contient plus `render.yaml`; aucun service Render n’a été créé dans le parcours de déploiement suivi ici, donc il n’y a pas de service Rinivo à supprimer. L’API publique n’est pas hébergée sur Render.

## Site web public et API Supabase

Le site public est `https://rinivo.vercel.app/`; il répondait HTTP 200 le 14 décembre 2026. Le fichier `vercel.json` configure le routage du site Vite : les appels `/api/*` passent par l’Edge Function `rinivo-api` du projet Supabase Rinivo et les autres routes reviennent vers `index.html` pour l’application React. Le navigateur garde ainsi la même origine pour l’interface et l’API, ce qui évite un proxy CORS côté client.

Le dépôt GitHub Diny Shane utilise la branche `main`; le commit `91dd930` a le contrôle Vercel « success » (« Deployment has completed »). Au contrôle du 15 décembre 2026, `rinivo.vercel.app` sert encore l’ancien bundle `index-OYt1WwXj.js`, alors que le build local du commit contient `index-DhVnpjs0.js`. L’URL `/uploads/rinivo-sneaker-promo-18s.mp4` renvoie encore une page HTML (742 octets), avec un cache Vercel HIT daté du 14 décembre. L’API publique est bien reliée à PostgreSQL : `/api/health` renvoie `{"ok":true,"database":"postgres"}`, `/api/session` répond 200 et le pré-vol CORS depuis `https://rinivo.vercel.app` répond 204 avec cette origine autorisée. Le succès du contrôle Vercel ne prouve donc pas que le nouveau bundle est associé au domaine de production. La session Chrome/Vercel de Diny Shane n’est pas disponible dans le navigateur pilotable de cette tâche; l’URL de détail Vercel du déploiement est `https://vercel.com/rinivo/rinivo/2yCTj7T4waeANgY9UUvmKsPBG3wX`. Aucune URL `louissaint...chatgpt.site` ne doit être utilisée.

## État courant et blocages

Supabase héberge la base, les migrations et la fonction Edge `rinivo-api`; Vercel sert le frontend web et relaie ses appels `/api/*` vers Supabase. Le serveur Express dans `server/` reste la version locale de référence et ne s’exécute pas sur Vercel.

La fonction Edge possède un chemin d’envoi authentifié vers le bucket Storage privé `markethub-media` et renvoie des URL signées pour les objets stockés. Les anciennes publications qui référencent `/uploads/...` pointent vers le disque de l’ancien serveur; elles ne sont pas migrées automatiquement. Les médias externes restent servis par leurs URL d’origine. L’état actuel du bucket n’a pas pu être relu via la connexion Supabase disponible. Ne configure pas d’écriture anonyme dans Storage.

Le frontend Vite et l’API Edge sont déjà configurés ensemble dans `vercel.json`; il reste à associer le dernier déploiement au domaine de production et à vérifier les médias sur l’URL publique. L’APK/AAB Android 1.0.8 (`versionCode 9`) sont compilés, mais aucune installation sur téléphone n’a été confirmée.

Le démarrage Express sur la connexion Supabase locale s’arrête avec « missing required tables: orders »; la migration `20261210100000_rinivo_orders.sql` existe dans le dépôt. Le contrôle en lecture seule a été renforcé pour inclure cette table et signaler les tables manquantes. Le projet configuré `rmmpadzgkuizshobvshl` n’apparaît pas dans les projets accessibles par la connexion Supabase actuelle de Codex; aucune migration n’a été appliquée à un autre projet.

## Préparation d’un serveur Docker HTTPS

Un premier paquet de déploiement est maintenant présent dans `compose.production.yaml` et `deploy/Caddyfile`. Il sert le site et l’API depuis le même domaine, laisse Caddy gérer HTTPS, ne publie pas le port interne de l’API et conserve les téléversements dans un volume Docker lors des remplacements de conteneur. Les trois secrets serveur sont lus depuis des fichiers Docker Secrets; les fichiers locaux `secrets/`, `.env.production` et `.caddy.env` sont exclus de Git et du contexte Docker.

Avant de lancer ce paquet, il faudra un hôte Linux avec Docker Compose, un nom de domaine que tu contrôles, un enregistrement DNS dirigé vers l’hôte et les ports 80/443 accessibles. Préparer `.env.production` depuis `.env.production.example`, `.caddy.env` depuis `.caddy.env.example`, puis ces fichiers secrets dans `secrets/` : `RINIVO_RUNTIME_DATABASE_URL`, `MESSAGE_ENCRYPTION_KEY` (32 octets encodés en Base64) et `RESEND_API_KEY`. Le compte d’envoi Resend doit être vérifié et le fichier `.env.production` doit contenir le domaine réel et la référence Rinivo confirmée.

Depuis le dossier du projet sur l’hôte, la commande prévue est `docker compose -f compose.production.yaml up --build -d`; vérifier ensuite `docker compose -f compose.production.yaml ps` et les journaux de démarrage. Le conteneur démarre uniquement si les secrets, l’URL publique, le domaine HTTPS et la connexion au projet Supabase sont valides. **Ce paquet n’a pas encore été validé par Docker ni déployé : Docker n’est pas installé dans l’environnement local et aucun hôte ni domaine n’est connecté.**

Après publication, définir `VITE_API_BASE_URL` à `https://<domaine-public>` avant `npm run cap:sync`, puis reconstruire et installer l’APK. Le volume Docker protège les médias contre un simple remplacement de conteneur, mais pas contre la perte de la VM. Une sauvegarde chiffrée hors site et le transfert vers un stockage d’objets restent indispensables avant la bêta publique. Ce serveur unique est une étape de bêta fermée, pas une architecture certifiée pour 10 millions d’utilisateurs. [Secrets Compose Docker](https://docs.docker.com/compose/how-tos/use-secrets) · [Configuration Compose en production](https://docs.docker.com/compose/how-tos/production/) · [Image officielle Caddy](https://hub.docker.com/_/caddy/).

## Sauvegarde chiffrée indépendante

Les scripts `scripts/backup-supabase.mjs` et `scripts/restore-supabase-backup.mjs` produisent et restaurent une archive PostgreSQL chiffrée AES-256-GCM. Le contrôle local utilise uniquement des données fictives. Aucun export de la base réelle n’a été lancé ni copié vers un stockage externe.

Pour créer une sauvegarde, installer les outils clients PostgreSQL (`pg_dump` et `pg_restore`) sur une machine privée, puis configurer `RINIVO_BACKUP_DATABASE_URL` (ou `RINIVO_BACKUP_DATABASE_URL_FILE`), `RINIVO_BACKUP_ENCRYPTION_KEY_FILE` et `RINIVO_SUPABASE_PROJECT_REF` dans son environnement privé. La clé doit être une clé aléatoire de 32 octets codée en Base64 et conservée séparément de l’archive. Lancer `npm run backup:supabase`; l’archive `.rbackup` apparaît dans `backups/`, un dossier exclu de Git. Copier ensuite cette archive chiffrée vers un stockage indépendant et tester régulièrement sa restauration dans une base de test vide après application des migrations.

Pour restaurer, définir `RINIVO_RESTORE_DATABASE_URL` (ou `RINIVO_RESTORE_DATABASE_URL_FILE`), `RINIVO_BACKUP_ENCRYPTION_KEY_FILE`, `RINIVO_RESTORE_PROJECT_REF`, `RINIVO_RESTORE_CONFIRM_PROJECT_REF` et `RINIVO_RESTORE_SOURCE_REF`, puis lancer `npm run restore:supabase -- "chemin\vers\archive.rbackup"`. Les références doivent être confirmées explicitement; la restauration échoue si l’archive ne s’authentifie pas, si sa source n’est pas confirmée ou si le projet de destination ne correspond pas à la confirmation. Elle est prévue pour une base de test vide dont le schéma a déjà été migré. Ne jamais valider cette procédure en écrasant la base Rinivo de production.

Cette procédure n’est pas encore une sauvegarde opérationnelle : `pg_dump` et `pg_restore` ne sont pas installés dans l’environnement observé, aucune destination hors site n’est choisie, et aucun essai sur une vraie sauvegarde ni restauration de test n’a eu lieu. Le tableau de bord vu le 4 décembre affichait le plan Supabase Free, sans sauvegardes automatiques quotidiennes; ce statut de forfait n’a pas été revérifié depuis.

## Sécurité et archive

Le code React/Vite, Express, scripts, Android et iOS reste dans le dépôt privé et l’archive source. Le `.env`, la base locale, médias et secrets sont exclus de l’archive. Ne colle jamais une URL PostgreSQL avec mot de passe, une clé `service_role`, un jeton ou `MESSAGE_ENCRYPTION_KEY` dans SQL Editor, React, APK, GitHub ou le chat.

## Vérifications observées

Vérifications locales effectuées le 5 décembre 2026 :

- `npm run qa:supabase:readonly` : réussi sur `rmmpadzgkuizshobvshl`; certificat TLS vérifié, 12 tables avec RLS, aucun accès de lecture des tables privées pour les rôles publics, rôle `markethub_runtime` sans privilèges d’administration ni contournement RLS, et données applicatives présentes.
- `npm run qa:production-config` : 20/20 contrôles réussis.
- `npm run qa:core` : 39/39 parcours backend réussis sur une SQLite temporaire isolée. Ce résultat valide des règles applicatives, pas la capacité de la base Supabase en charge.
- `npm run build` : compilation web réussie.

Mise à jour du 15 décembre 2026 : la migration des commandes est appliquée et la vérification en lecture seule confirme 13 tables avec RLS; le rôle serveur limité peut les lire et les rôles publics n’ont pas accès aux tables privées. En production, `/api/health` renvoie `database=postgres`, `/api/session` répond 200, et le pré-vol CORS répond 204 pour `https://rinivo.vercel.app`. Le commit `91dd930` est poussé et son contrôle Vercel est « success », mais le domaine sert encore `index-OYt1WwXj.js` au lieu du build local `index-DhVnpjs0.js`; la vidéo renvoie HTML au lieu d’un MP4. La session Chrome/Vercel de Diny Shane n’est pas accessible dans le navigateur pilotable ici, donc la promotion de ce déploiement sur le domaine n’a pas été faite. Aucun test de charge, changement de forfait, export de la base réelle ou installation sur téléphone n’a été effectué dans cette passe.

## Récupération du compte par e-mail

Le parcours actuel envoie un **lien sécurisé à usage unique de 30 minutes**, pas un code numérique. Le code serveur utilise Resend. Le 14 décembre, un contrôle sans compte réel ni envoi d’e-mail sur l’API publique a répondu `503` avec « La récupération par e-mail n’est pas encore configurée. » : les réglages effectifs d’envoi ne sont donc pas complets.

Pour activer l’envoi, il faut un compte Resend, sa clé API, une adresse expéditrice sur un domaine vérifié et l’origine publique HTTPS `https://rinivo.vercel.app`. Configurer ensuite `RESEND_API_KEY`, `RESEND_FROM_EMAIL` et `PUBLIC_APP_URL` dans les secrets Edge Functions du projet Supabase **Rinivo `rmmpadzgkuizshobvshl`**. Ces valeurs restent côté serveur; ne pas les mettre dans `VITE_*`, React, l’APK ou Git. La configuration ne peut pas être terminée sans la clé Resend et le domaine d’envoi vérifié. Après configuration, vérifier l’envoi réel et le lien à usage unique avant le lancement.

## Fiabilité de l’interface et mise en production

L’interface affiche maintenant l’état hors ligne en haut de page et distingue les problèmes de connexion, les limites de requêtes (`429`) et les erreurs serveur (`5xx`). La messagerie n’effectue pas de renvoi automatique : cela évite les doubles messages quand la réponse réseau est perdue.

Surveiller `/api/health` et les journaux de la fonction `rinivo-api` dans Supabase. Avant d’ouvrir à davantage d’utilisateurs, établir une sauvegarde chiffrée dans un stockage indépendant, faire un essai de restauration dans un projet de test, et définir une procédure de vérification régulière. Les scripts existent, mais aucune sauvegarde réelle ou restauration complète n’a encore été vérifiée.

## API d’inscription et de connexion

Contrôle local du 15 décembre 2026 : `npm run dev` répond sur `127.0.0.1:4174` avec `database=sqlite` et Vite répond sur le port 4175. Ce mode local ignore désormais les identifiants Supabase; `npm run dev:supabase` sert à tester explicitement la base configurée. L’API publique répond, mais le domaine web sert encore l’ancien frontend.

## Hébergement envisagé pour une bêta

Render reste exclu. Une VM OCI Always Free est un candidat pour exécuter le Dockerfile actuel et fournir une API HTTPS stable : Oracle publie une allocation gratuite de calcul Ampere A1 équivalente à 2 OCPU et 12 Go de mémoire par mois, sous réserve de la région d’origine et de la capacité disponible ([quotas Always Free Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)). Cette offre ne garantit pas la disponibilité dans chaque région et ne constitue pas une architecture pour 10 millions d’utilisateurs. Aucun compte OCI ni serveur n’est connecté ou créé à ce stade.

Cloudflare Pages peut servir gratuitement le frontend statique; ses fonctions gratuites sont limitées à 100 000 requêtes par jour et 10 ms de CPU par requête ([limites Workers](https://developers.cloudflare.com/workers/platform/limits/)). Ce n’est pas un remplacement direct du serveur Express existant. Il faudrait soit l’associer à une API hébergée ailleurs, soit porter et retester le backend.
