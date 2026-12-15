# Préparer Rinivo pour Google Play

## État de compilation — 15 décembre 2026

- Capacitor a recompilé le site Vite et synchronisé les assets Android et iOS.
- La cible Android est déjà `compileSdk 36` et `targetSdk 36`.
- Gradle a généré `app-release.apk` et `app-release.aab` signés pour la version `1.0.8` (`versionCode 9`). La compilation a réussi avec JDK 21 portable.
- `VITE_API_BASE_URL` pointe vers l’Edge Function HTTPS du projet Supabase Rinivo; le build Android inclut cette configuration et la vidéo de démonstration restaurée.
- La compilation a utilisé JDK 21 portable dans le dossier temporaire Windows; elle n’a pas modifié la configuration Java système.
- Aucun téléphone n’était connecté pendant cette compilation : l’installation et la vérification de l’interface sur appareil restent à faire.

## Signature locale

Le projet est configuré pour signer `release` avec une clé d’envoi locale quand `android/keystore.properties` est présent. Cette propriété et la clé d’envoi Android locale sont ignorés par Git. La clé a été créée localement; conserve ces deux fichiers ensemble dans une sauvegarde privée et protégée. Ne les envoie pas et ne les publie pas. Play App Signing permet ensuite à Google de gérer la clé qui signe les APK distribués.

Après le déploiement de l’API, configure son URL HTTPS dans `VITE_API_BASE_URL` du `.env`, régénère le web et synchronise Android avec `npm run cap:sync`, puis construis le bundle signé :

```powershell
$env:JAVA_HOME = 'CHEMIN_VERS_UN_JDK_21'
cd android
\.\gradlew.bat bundleRelease
```

Le résultat se trouve dans `android/app/build/outputs/bundle/release/app-release.aab`. Google Play demande une nouvelle app qui cible au moins Android 16/API 36 depuis le 31 août 2026; la documentation est liée ci-dessous. Le AAB actuel contient l’URL de la fonction Edge Supabase et est signé. Avant une distribution publique, il faut encore promouvoir le frontend correct sur `rinivo.vercel.app` et installer l’APK sur un téléphone pour vérifier le parcours complet.

## Avant la première soumission

1. Garder l’API Rinivo HTTPS reliée au projet Supabase et `APP_ORIGINS` limité aux domaines de production exacts; le domaine `https://rinivo.vercel.app` a répondu correctement au contrôle CORS.
2. Ajouter et publier une politique de confidentialité accessible par URL; renseigner la sécurité des données, la classification de contenu, la cible d’âge et les informations de la fiche Play.
3. Créer l’application dans le compte Play Console du propriétaire, activer Play App Signing et envoyer le AAB signé dans une piste de test interne avant la production.
4. Vérifier les parcours sur plusieurs comptes et appareils avant d’ouvrir la distribution.

La compilation réussie ne vaut ni revue Google ni publication. Les comptes, le support, les demandes de suppression, la modération, les paiements et la conformité doivent être préparés dans le produit et la console avant l’ouverture publique.

Références officielles :

- [Signer une application Android et configurer Play App Signing](https://developer.android.com/studio/publish/app-signing)
- [Niveaux d’API requis par Google Play](https://support.google.com/googleplay/android-developer/answer/11926878?hl=fr)
