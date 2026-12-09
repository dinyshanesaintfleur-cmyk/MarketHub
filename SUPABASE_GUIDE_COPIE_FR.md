# Guide simple : Rinivo et Supabase

Projet visé : **Rinivo**, référence `rmmpadzgkuizshobvshl`.

## 1. Vérifier la base existante

Dans Supabase, ouvre **Rinivo → SQL Editor → New query**. Colle uniquement cette requête de lecture, puis clique **Run** :

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
ORDER BY table_name;
```

Le projet déjà configuré doit afficher les 11 tables : `conversations`, `follows`, `messages`, `password_reset_tokens`, `post_comments`, `post_likes`, `posts`, `products`, `sessions`, `stories`, `users`.

Pour vérifier aussi les nombres de lignes, exécute cette requête de lecture :

```sql
SELECT 'users' AS table_name, count(*)::bigint AS row_count FROM public.users
UNION ALL SELECT 'products', count(*)::bigint FROM public.products
UNION ALL SELECT 'posts', count(*)::bigint FROM public.posts
UNION ALL SELECT 'stories', count(*)::bigint FROM public.stories
UNION ALL SELECT 'follows', count(*)::bigint FROM public.follows
UNION ALL SELECT 'conversations', count(*)::bigint FROM public.conversations
UNION ALL SELECT 'messages', count(*)::bigint FROM public.messages
UNION ALL SELECT 'post_likes', count(*)::bigint FROM public.post_likes
UNION ALL SELECT 'post_comments', count(*)::bigint FROM public.post_comments
UNION ALL SELECT 'sessions', count(*)::bigint FROM public.sessions
UNION ALL SELECT 'password_reset_tokens', count(*)::bigint FROM public.password_reset_tokens
ORDER BY table_name;
```

Ces deux requêtes ne changent ni le schéma ni les données.

## 2. SQL de création de la base

Le dépôt contient déjà les migrations SQL suivantes, dans cet ordre :

1. `supabase/migrations/20261202140000_markethub_core_schema.sql`
2. `supabase/migrations/20261202150000_password_reset_tokens.sql`
3. `supabase/migrations/20261204134542_markethub_runtime_access.sql`
4. `supabase/migrations/20261204162529_add_user_presence.sql`

**Ne les exécute pas une deuxième fois sur le projet Rinivo actuel** : elles y sont déjà enregistrées comme appliquées. Elles servent à reconstruire un schéma dans une nouvelle base vide, dans l’ordre indiqué.

Le fichier `SUPABASE_TRANSFER_SETUP.sql` est lui aussi réservé à un projet neuf et dédié. `SUPABASE_TRANSFER_PATCH_EXISTING.sql` est une ancienne réparation de schéma existant; ne l’exécute pas ici sans vérifier l’état actuel et faire une sauvegarde.

## 3. Où mettre le code de l’application

Le SQL Editor reçoit du **SQL uniquement**. Il ne reçoit ni React, ni JavaScript/Express.

- Le frontend React/Vite est dans `src/`; il doit être construit puis hébergé sur un hébergeur web HTTPS.
- L’API actuelle est dans `server/index.js` et fonctionne avec Express/Node.js. Elle possède environ 28 routes `/api/...`.
- Supabase Edge Functions exécute du TypeScript/Deno. Le portage est présent dans `supabase/functions/rinivo-api/`; ne colle pas `server/index.js` directement dans l’éditeur Edge Functions.

Pour déployer depuis le tableau de bord, crée ou déploie la fonction `rinivo-api` avec le code de `supabase/functions/rinivo-api/index.ts`. Garde l’ancienne route active jusqu’à ce que la nouvelle soit publiée et testée.

Après le portage et le déploiement, l’URL prévue sera :

```text
https://rmmpadzgkuizshobvshl.supabase.co/functions/v1/rinivo-api
```

## 4. Clés et secrets

- L’URL du projet et la **clé publishable** peuvent être utilisées par le frontend si les autorisations sont correctement configurées.
- Une clé **secret** ne va jamais dans `src/`, une variable `VITE_*`, le SQL Editor, GitHub public ou l’APK.
- Une clé secret qui a été copiée dans une conversation doit être révoquée et remplacée dans **Project Settings → API Keys**. Ne la renvoie pas ici.
- Les secrets serveur, quand le code Edge sera prêt, se configurent dans **Edge Functions → Secrets**. Selon le portage retenu, les noms prévus par `.env.example` comprennent `MESSAGE_ENCRYPTION_KEY`, `RESEND_API_KEY` et `RESEND_FROM_EMAIL`. Ne mets pas de valeur fictive en production.
- N’ajoute `DATABASE_URL` ou `RINIVO_RUNTIME_DATABASE_URL` aux secrets Edge que si le portage Deno les utilise réellement. Ce sont des connexions privées, pas des valeurs frontend.

## 5. État précis du transfert

La base et ses migrations sont déjà dans le projet Rinivo. Le code de l’API Express et du frontend est dans le dépôt local. **Le portage de l’API vers Edge Functions, son déploiement, les secrets de production et l’hébergement HTTPS du frontend restent à faire.** Il n’y a donc pas encore de fichier complet d’API Edge à coller dans Supabase; inventer un faux fichier `index.ts` ferait échouer l’application ou contournerait les contrôles existants.

Documentation Supabase : [créer une Edge Function depuis le Dashboard](https://supabase.com/docs/guides/functions/quickstart-dashboard), [déployer une Edge Function](https://supabase.com/docs/guides/functions/deploy), [configurer les secrets](https://supabase.com/docs/guides/functions/secrets).
