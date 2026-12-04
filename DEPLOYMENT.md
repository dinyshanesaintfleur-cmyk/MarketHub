# Déploiement MarketHub (web + API)

Le serveur Express sert aussi le build Vite quand `NODE_ENV=production`. L’image Docker construit donc une seule application web/API, avec des appels web en URL relative et un seul domaine HTTPS. Le navigateur et l’API utilisent le même service.

## Préparer le service

**État vérifié le 4 décembre 2026 :** le projet Supabase MarketHub `rmmpadzgkuizshobvshl` contient 11 tables, toutes protégées par RLS. Le rôle privé `markethub_runtime` a accès aux opérations nécessaires sur ces 11 tables seulement; les politiques qui lui sont destinées ne s’appliquent pas aux rôles publics. Le rôle n’est ni superutilisateur, ni `BYPASSRLS`, ni `CREATEROLE`. Sa connexion TLS aux 11 tables a été vérifiée. Son URI se trouve uniquement dans le `.env` local ignoré par Git; ne pas l’afficher, le mettre dans le code, ni le commettre.

**Le serveur public n’est pas encore déployé.** Le dépôt Git local est initialisé et les sources sont préparées dans la branche `main`, mais aucun commit distant, dépôt GitHub Markethub ni compte Render n’est connecté. Le `.env`, les clés, bases locales, builds et captures Playwright sont exclus de Git. Un modèle de déploiement Render est prêt dans `render.yaml`; sa création nécessite un dépôt privé relié à Render et une session dans le compte d’hébergement. Le modèle sélectionne Virginia, un service 1 CPU/2 Go et un disque de médias de 5 Go. Au tarif Render consulté le 4 décembre 2026, cela représente environ 26,25 USD/mois avant trafic excédentaire, taxes ou autres services (25 USD pour le calcul et 0,25 USD/Go/mois pour le disque). La création du service n’a pas été lancée et aucun frais n’a été déclenché.

1. Créer un dépôt GitHub privé pour ce projet et le connecter à Render. Ne jamais publier `.env`, la clé Android ou le contenu de `.appforge`; `.gitignore` et `.dockerignore` les excluent.
2. Dans Render, utiliser « New > Blueprint » sur ce dépôt et laisser Render lire `render.yaml`. Le service choisi nécessite un plan payant pour rester actif et attacher le disque; vérifier le montant affiché avant de confirmer la création.
3. Le Blueprint reprend automatiquement `RENDER_EXTERNAL_URL` comme `PUBLIC_APP_URL` après attribution du domaine HTTPS; le serveur autorise cette seule origine exacte en plus de `capacitor://localhost`. Si un domaine personnalisé est ajouté, l’inclure aussi dans `APP_ORIGINS` et mettre à jour `PUBLIC_APP_URL` dans Render.
4. Configurer ces secrets dans Render, jamais dans le dépôt Git ni dans le bundle web :
   - `MARKETHUB_RUNTIME_DATABASE_URL` : valeur du `.env` local, contenant le compte runtime du projet `rmmpadzgkuizshobvshl`. Ne pas utiliser le rôle admin `postgres`.
   - `MARKETHUB_SUPABASE_PROJECT_REF` : valeur exacte `rmmpadzgkuizshobvshl`; l’API refuse maintenant une URL qui cible un autre projet.
   - `MESSAGE_ENCRYPTION_KEY` : la même clé de 32 octets encodée en Base64 utilisée pour chiffrer les messages déjà stockés; ne pas la remplacer après le lancement.
   - `APP_ORIGINS` : le Blueprint inclut `capacitor://localhost`; ajouter toute origine de domaine personnalisé ici.
   - `PUBLIC_APP_URL` : le Blueprint la lie à l’URL HTTPS attribuée par Render.
   - `RESEND_API_KEY` et `RESEND_FROM_EMAIL` : expéditeur vérifié nécessaires à la récupération de compte.
   - `PG_POOL_MAX` : optionnel; valeur par défaut 10.
5. Configurer un expéditeur vérifié dans Resend. Garder `NODE_ENV=production`, `HOST=0.0.0.0` et `TRUST_PROXY=1`. Render fournit le HTTPS et transmet les requêtes HTTPS au service.
6. Le Blueprint monte le disque sur `/app/data/uploads`, chemin défini par `MARKETHUB_UPLOAD_DIR`. Utiliser une seule instance avec ce disque. Pour plusieurs instances ou une meilleure durabilité, déplacer les médias vers Supabase Storage avant d’augmenter le nombre d’instances.
7. Vérifier `https://<domaine>/api/health`; le résultat doit être HTTP 200 avec `database` égal à `postgres`. Ouvrir ensuite le domaine et vérifier inscription, connexion, recherche, annonce, commentaire, conversation et récupération de mot de passe.

## Android

Après que le domaine HTTPS du service fonctionne, construire la version Android en définissant temporairement `VITE_API_BASE_URL` à cette même origine HTTPS, puis exécuter `npm run cap:sync` et compiler le bundle signé avec le JDK 21 et la clé de signature conservée localement. La valeur de cette variable est intégrée à l’application Android; elle ne doit jamais contenir `DATABASE_URL` ni une clé Supabase secrète.

## Limites avant ouverture publique
- Le backend doit utiliser uniquement le projet `rmmpadzgkuizshobvshl`. Ne pas utiliser le projet homonyme `oxjahmswflurmkzfqyfl`.
- Les fichiers médias restent sur le disque persistant jusqu’à leur migration Storage; ne pas lancer plusieurs instances sans cette migration.
- Le point de santé confirme la disponibilité de la base, mais ne remplace pas les essais avec deux comptes distincts et les contrôles de permissions/messages.
- Prévoir des sauvegardes PostgreSQL et surveiller les journaux, limites de taille, quotas et erreurs avant d’inviter des utilisateurs externes.
- Aucun essai de charge représentatif ni test de restauration de sauvegarde n’a été fait; ne pas annoncer de capacité de plusieurs millions d’utilisateurs sans les mesurer sur l’hébergement choisi.
