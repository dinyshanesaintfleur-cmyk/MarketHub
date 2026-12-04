# Préparer Markethub pour Google Play

## État de compilation — 1 décembre 2026

- Capacitor a compilé le site Vite et synchronisé les assets Android.
- La cible Android est déjà `compileSdk 36` et `targetSdk 36`.
- Gradle a généré un AAB release signé avec une clé d’envoi locale; `jarsigner` confirme que la signature est valide.
- `VITE_API_BASE_URL` n’est pas renseignée dans `.env`. Le bundle doit être recompilé après le déploiement de l’API HTTPS Markethub, sinon l’application Play ne pourra pas contacter le serveur.
- La version Android est `1.0.6` (`versionCode 7`). Incrémenter le code de version à chaque mise à jour Play.
- Le JDK 21 utilisé pour cette compilation est dans le dossier temporaire Windows; la compilation a laissé la configuration Java système inchangée.

## Signature locale

Le projet est configuré pour signer `release` avec une clé d’envoi locale quand `android/keystore.properties` est présent. Cette propriété et le fichier `android/app/markethub-upload.jks` sont ignorés par Git. La clé a été créée localement; conserve ces deux fichiers ensemble dans une sauvegarde privée et protégée. Ne les envoie pas et ne les publie pas. Play App Signing permet ensuite à Google de gérer la clé qui signe les APK distribués.

Après le déploiement de l’API, configure son URL HTTPS dans `VITE_API_BASE_URL` du `.env`, régénère le web et synchronise Android avec `npm run cap:sync`, puis construis le bundle signé :

```powershell
$env:JAVA_HOME = 'CHEMIN_VERS_UN_JDK_21'
cd android
\.\gradlew.bat bundleRelease
```

Le résultat se trouve dans `android/app/build/outputs/bundle/release/app-release.aab`. Google Play demande une nouvelle app qui cible au moins Android 16/API 36 depuis le 31 août 2026; la documentation est liée ci-dessous. Le AAB actuel est signé, mais il contient encore une URL API vide et ne doit pas être envoyé en test public avant une nouvelle compilation avec le backend opérationnel.

## Avant la première soumission

1. Déployer une API Markethub stable en HTTPS, connectée à Supabase, puis définir `VITE_API_BASE_URL` et `APP_ORIGINS` avec les domaines de production exacts.
2. Ajouter et publier une politique de confidentialité accessible par URL; renseigner la sécurité des données, la classification de contenu, la cible d’âge et les informations de la fiche Play.
3. Créer l’application dans le compte Play Console du propriétaire, activer Play App Signing et envoyer le AAB signé dans une piste de test interne avant la production.
4. Vérifier les parcours sur plusieurs comptes et appareils avant d’ouvrir la distribution.

La compilation réussie ne vaut ni revue Google ni publication. Les comptes, le support, les demandes de suppression, la modération, les paiements et la conformité doivent être préparés dans le produit et la console avant l’ouverture publique.

Références officielles :

- [Signer une application Android et configurer Play App Signing](https://developer.android.com/studio/publish/app-signing)
- [Niveaux d’API requis par Google Play](https://support.google.com/googleplay/android-developer/answer/11926878?hl=fr)
