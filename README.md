# Rinivo World Market

Rinivo World Market réunit un fil social et une place de marché : les membres peuvent partager des publications, regarder des stories, suivre des boutiques, échanger en privé et découvrir des produits de plusieurs pays. L’interface web est responsive et les projets natifs Android/iOS sont préparés avec Capacitor.

## Lancer Rinivo en local

Installe Node.js 24 ou plus récent, puis depuis ce dossier :

```bash
npm install
npm run dev
```

Le site s’ouvre sur `http://localhost:4175`. La commande démarre aussi l’API locale. Ce mode utilise toujours SQLite dans `data/` et ignore les identifiants Supabase présents dans `.env`, afin qu’un essai local n’écrive pas par accident dans la base hébergée. Pour tester volontairement avec Supabase, utilise `npm run dev:supabase`.

## Ce qui fonctionne dans cette version

- Création de compte et connexion, avec session conservée dans un cookie inaccessible au JavaScript.
- À l’inscription, choix entre compte utilisateur et compte vendeur. Les vendeurs peuvent eux aussi acheter auprès d’autres boutiques; tous les membres connectés peuvent contacter le vendeur depuis une annonce. Le profil permet de passer d’un type à l’autre; les annonces existantes sont conservées, mais un compte utilisateur ne peut pas en publier de nouvelles.
- Fil d’actualité partagé avec publications photo ou texte, réactions « J’aime » et commentaires.
- Stories photo visibles pendant 24 heures, avec un lecteur plein écran.
- Profils de boutiques accessibles depuis les publications et filtres « Pour toi » / « Abonnements ».
- Consultation et publication d’annonces communes aux personnes qui utilisent le même serveur, avec photos, pays et devises proposées (USD, HTG, EUR, CAD et DOP).
- Suivi et retrait du suivi des boutiques.
- Favoris sauvegardés au compte après connexion et synchronisés entre appareils; les favoris invités restent dans le navigateur.
- Conversations privées entre deux comptes; le serveur refuse l’accès aux personnes qui ne participent pas à la conversation.
- Contenu des messages chiffré avec AES-256-GCM dans la base; le transport de production exige HTTPS. Il s’agit du chiffrement standard choisi, pas d’un chiffrement de bout en bout.
- Protection des routes d’écriture par limiteur d’actions, et des inscriptions/connexions par un limiteur plus strict; les en-têtes de sécurité, le contrôle d’origine et l’exigence HTTPS en production sont activés.
- Les photos téléversées sont limitées en taille et contrôlées par leur signature binaire. Android refuse le trafic HTTP non chiffré et désactive la sauvegarde système de ses données.
- Identité Rinivo avec chariot, utilisée sur le site et les icônes Android/iOS.

Les comptes ne sont pas encore vérifiés par e-mail. Les paiements, la livraison, la modération et les notifications ne sont pas intégrés. Le site public est déployé sur Vercel avec son API et sa base Supabase; la version Android n’est pas recompilée ni vérifiée par ce projet de travail.

## Préparer les applications mobiles

Les projets Android et iOS sont présents dans `android/` et `ios/`. Pour synchroniser le dernier code :

```bash
npm run cap:sync
npm run cap:android
# ou
npm run cap:ios
```

Pour préparer une soumission Google Play, voir [ANDROID_PLAYSTORE.md](ANDROID_PLAYSTORE.md). Le bundle release doit être recompilé après configuration de l’API HTTPS de production.

Pour une version native qui se connecte au service public actuel, définis `VITE_API_BASE_URL` à `https://rmmpadzgkuizshobvshl.supabase.co/functions/v1/rinivo-api` avant `npm run cap:sync`. La version 1.0.8 (`versionCode 9`) a produit un APK signé et un AAB signé qui incluent cette URL; aucune installation sur téléphone n’a été confirmée. La compilation et la signature iOS nécessitent macOS et Xcode; l’application iOS n’a pas été compilée.

## Lancer un serveur de production

Avant le lancement, configure les valeurs de `.env.example` dans l’environnement du serveur ou dans un gestionnaire de secrets :

- `MESSAGE_ENCRYPTION_KEY` : une clé aléatoire de 32 octets encodée en Base64. Ne la publie jamais. Sauvegarde-la avec la base; si elle est perdue ou remplacée, les anciens messages ne pourront plus être déchiffrés.
- `APP_ORIGINS` : les origines web exactes en HTTPS, plus `capacitor://localhost` pour l’application mobile.
- `HOST=0.0.0.0` et `TRUST_PROXY=1` pour le service public placé derrière son proxy HTTPS de confiance.
- `VITE_API_BASE_URL` pour compiler les applications mobiles vers l’API HTTPS.

Puis compile le web et démarre l’API derrière un proxy TLS :

```bash
npm run build
npm start
```

En production, les données structurées vont dans Supabase via `RINIVO_RUNTIME_DATABASE_URL`, qui doit être une connexion dédiée sans privilèges admin; l’API refuse maintenant les rôles PostgreSQL superutilisateurs, `BYPASSRLS` ou `CREATEROLE`. SQLite et `DATABASE_URL` restent disponibles pour le développement local. Les photos et vidéos sont conservées sur le disque de l’hôte API; il faut un disque persistant et une seule instance jusqu’à la migration des médias vers Supabase Storage. Les sauvegardes, la clé de chiffrement et le domaine doivent être administrés avant une ouverture publique.

## Raccorder Rinivo à Supabase

Guide pratique détaillé : [SUPABASE_SETUP.md](SUPABASE_SETUP.md).

Le code local peut se connecter à Supabase en mode explicite; vérifie `http://127.0.0.1:4176/api/health` pour confirmer que l’instance active répond avec `"database":"postgres"`. Le site de cet aperçu est sur `http://localhost:4177`.

Pour le site public, Vercel sert le frontend Vite et relaie `/api/*` vers la fonction Supabase Edge `rinivo-api`; Express dans `server/` sert au développement local et au déploiement auto-hébergé. Supabase héberge la base et cette fonction, pas les fichiers React de l’interface. L’application Android réutilise le frontend et appelle l’URL HTTPS de la fonction.

Pour connecter l’instance locale sans exposer les identifiants :

1. Dans le tableau de bord du projet Supabase **Rinivo**, ouvre **Connect** et choisis **Session pooler** pour le serveur Node persistant. Copie l’URI PostgreSQL et remplace son mot de passe indicatif par le mot de passe de la base.
2. Ouvre le fichier local `.env` de Rinivo et renseigne `DATABASE_URL` avec cette URI. Ne la colle pas dans le code, dans une variable `VITE_...`, dans un ticket ou dans un chat. Le fichier `.env` est ignoré par Git.
3. Démarre l’aperçu Supabase avec `npm run dev:supabase`, puis ouvre `http://127.0.0.1:4176/api/health`. La réponse doit indiquer `"database":"postgres"`. Si elle indique `sqlite` ou si le serveur refuse de démarrer, vérifie l’URI, la référence du projet et l’état des migrations sans partager le mot de passe.
4. Garde `MESSAGE_ENCRYPTION_KEY` identique dans chaque déploiement qui doit lire les mêmes messages chiffrés; conserve-la séparément et de façon sécurisée.

Les changements de schéma passent par les migrations versionnées de `supabase/migrations/`. La fonction Edge enregistre les nouveaux médias dans le bucket Supabase Storage privé `markethub-media` et renvoie des liens signés; les anciennes publications `/uploads/...` pointent encore vers des fichiers de l’ancien serveur et ne sont pas transférées automatiquement. Le serveur Express local garde ses fichiers dans `data/uploads`. Ne migre pas de comptes ou de contenus sans décider séparément quelles données locales doivent être conservées.

### Récupération de mot de passe

Le formulaire **Mot de passe oublié ?** envoie un lien unique, à usage unique et valable 30 minutes. Seul le hash du jeton est enregistré dans `password_reset_tokens`; le changement de mot de passe invalide les sessions existantes. En développement local sans fournisseur d’e-mail, l’écran fournit le lien de test directement; ce mode ne doit pas être exposé en production.

Pour l’envoi en production, configure sur le serveur API `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (adresse d’un expéditeur vérifié) et `PUBLIC_APP_URL` (origine HTTPS du site, également présente dans `APP_ORIGINS`). Ne préfixe jamais la clé Resend par `VITE_` et ne la mets pas dans le code navigateur. L’envoi passe par l’API e-mail Resend. L’API de production refuse maintenant de démarrer sans ces valeurs afin que la récupération de compte soit opérationnelle dès le lancement.

La connexion directe du serveur utilise un compte PostgreSQL côté serveur et contourne les politiques RLS lorsque ce compte est propriétaire des tables. Les politiques RLS actuellement activées sans règle bloquent l’accès via l’API publique Supabase; l’API privée Express reste responsable des autorisations des utilisateurs. Avant l’ouverture publique, il faudra revoir le rôle de base de données du serveur, les autorisations de chaque route et les sauvegardes. Aucune protection ne peut rendre une application impossible à pirater.

Ces protections réduisent plusieurs risques courants sans rendre l’application impossible à pirater. Avant une ouverture publique, il faut encore héberger le serveur en HTTPS, configurer ses secrets et ses sauvegardes, puis faire une revue de sécurité adaptée à l’infrastructure réelle.
