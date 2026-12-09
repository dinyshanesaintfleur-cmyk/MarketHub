# API Rinivo et Supabase — projet de Diny Shane

## Projet et données

Projet Supabase **Rinivo World Market**, référence `rmmpadzgkuizshobvshl`. La base PostgreSQL et ses données ont été vérifiées sur ce projet. Ne rejoue pas les scripts SQL d’installation ni les anciennes migrations sur cette base.

## Noms et compatibilité

L’interface, le nom des paquets Node, les variables d’environnement locales et la nouvelle route API utilisent maintenant le nom Rinivo. Les noms plus anciens du rôle PostgreSQL, du bucket média et de l’identifiant Android sont conservés temporairement : ils sont déjà liés à des données, des secrets et à l’installation mobile. Les renommer sans migration coordonnée couperait l’API ou empêcherait la mise à jour en place de l’application.

Les préférences de langue et de favoris migrent automatiquement des anciennes clés navigateur vers les nouvelles clés Rinivo. Les anciennes clés de requête et d’environnement serveur restent reconnues le temps d’une transition.

## API

- Backend Node/Express : `server/index.js`.
- Portage Supabase Edge Function local : `supabase/functions/rinivo-api/index.ts`.
- URL cible de la nouvelle route : `https://rmmpadzgkuizshobvshl.supabase.co/functions/v1/rinivo-api`.
- L’API accepte le nouvel en-tête `X-Rinivo-Request` et l’en-tête historique `X-Markethub-Request`. Le frontend garde temporairement l’en-tête historique parce que la route déployée l’exige encore; il sera basculé après mise en ligne et vérification de la route Rinivo.

L’ancienne route Edge `markethub-api` était encore déployée lors du dernier contrôle; elle répondait correctement à l’API de santé, tandis que la nouvelle route Rinivo renvoyait 404. Le portage local a compilé côté Vite, mais `deno check` a relevé des erreurs de typage dans le portage. La nouvelle fonction ne doit donc pas être déclarée publiée ou prête tant que ces erreurs ne sont pas corrigées, puis qu’elle n’a pas été déployée et vérifiée sur le bon projet.

Commandes après correction du portage et authentification Supabase sur le compte de Diny Shane :

```powershell
npx supabase link --project-ref rmmpadzgkuizshobvshl
npx supabase functions deploy rinivo-api --project-ref rmmpadzgkuizshobvshl
```

Après déploiement seulement, vérifier `/api/health`, l’inscription, la connexion, la récupération de compte, les publications et les messages, puis reconstruire le web et l’application avec l’adresse API vérifiée.

## Secrets

Les variables serveur locales portent le préfixe `RINIVO_`. Elles restent dans `.env` ignoré par Git ou dans un gestionnaire de secrets. Ne mets aucune connexion PostgreSQL, clé privée Supabase, clé de chiffrement ou clé d’e-mail dans `src/`, une variable `VITE_*`, l’APK, ni le dépôt.

L’Edge Function accepte encore les anciens noms de secrets du projet pendant la migration. Aucun secret distant n’a été supprimé ou remplacé par ce renommage local. La nouvelle route n’a pas été publiée dans cette tâche.

## Limites de déploiement

Le tableau de bord navigateur ciblait bien le projet de Diny Shane, mais les connexions CLI et MCP disponibles ne donnaient pas accès à cette référence. Ne déploie pas sur un projet homonyme ou sur Render. L’hébergement public HTTPS du frontend reste à configurer sur un domaine contrôlé par le propriétaire.
