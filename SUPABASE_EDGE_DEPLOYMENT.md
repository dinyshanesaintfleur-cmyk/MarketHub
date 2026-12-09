# Edge API Rinivo — état du déploiement

Le code Node/Express de compatibilité reste dans `server/`. La fonction Supabase Edge active est `supabase/functions/rinivo-api/index.ts`; elle dessert les routes `/api/...`, valide les sessions applicatives, protège les conversations et utilise le chiffrement existant. Les médias conservent leur stockage privé existant.

## État vérifié — 9 décembre 2026

- Le projet cible est `rmmpadzgkuizshobvshl` (Rinivo World Market), dans le compte Diny Shane ouvert dans Chrome.
- Le code complet de `rinivo-api` est publié dans ce projet. Le contrôle HTTP distant `GET /api/health` renvoie `200 {"ok":true,"database":"postgres"}`.
- `Verify JWT with legacy secret` est désactivé et enregistré uniquement sur `rinivo-api`. La fonction applique son propre contrôle de session et de requête.
- Le secret serveur `APP_ORIGINS` a été remplacé dans le tableau de bord le 9 décembre à 21:07. Sa valeur n’est pas visible; les vérifications HTTP confirment que `http://127.0.0.1:4175`, `http://localhost:4175`, `capacitor://localhost` et `https://localhost` sont autorisés. `http://127.0.0.1:4177` reste refusé. La liste antérieure n’étant pas récupérable, les éventuelles autres origines qui s’y trouvaient ont pu être retirées.
- Pour tester le site sans remplacer ce secret, `npm run dev:supabase` lance le serveur API local sur `127.0.0.1:4176` et le site Vite sur `127.0.0.1:4177`; Vite relaie `/api` au serveur local. Ce serveur utilise la connexion Supabase du `.env`, donc les opérations qui écrivent depuis cet aperçu toucheraient le projet réel.
- L’aperçu `http://127.0.0.1:4177` a été ouvert et contrôlé : fil chargé, accès au marché fonctionnel, recherche « Vase » filtrée à un résultat, et accès messages/profil affiche le formulaire d’authentification pour une session absente. Aucune donnée n’a été créée ou supprimée pendant ce contrôle; aucune erreur console n’a été relevée.
- Le renommage Rinivo a été propagé à trois profils explicitement nommés « MarketHub QA » et à une publication vidéo du compte de démonstration Atelier Lakay. La vérification via l’API locale renvoie zéro profil/auteur/publication « MarketHub » dans les recherches et le fil; la vidéo est affichée comme « Présentation vidéo Rinivo ».
- Le site Vite direct sur `http://127.0.0.1:4175` peut maintenant appeler l’API Edge. L’aperçu proxifié sur `4177` reste un chemin local indépendant.
- Aucun domaine public HTTPS ni déploiement frontend Vercel n’est configuré. L’origine exacte du futur hébergement devra être ajoutée à `APP_ORIGINS` avant de rendre le site public. L’ancienne adresse ChatGPT n’est pas ajoutée.
- Le `.env` et les exemples locaux pointent vers `https://rmmpadzgkuizshobvshl.supabase.co/functions/v1/rinivo-api`. Aucun secret serveur n’est intégré au frontend ni à l’APK.
- Vérifications locales du 9 décembre : `npm run build` réussi; `npm run qa:core` passe 45/45; `deno check supabase/functions/rinivo-api/index.ts` réussi. Elles ne remplacent pas les tests distants authentifiés.
- Aucun dépôt GitHub, Render, changement de schéma ou suppression de contenu distant n’a été effectué. Les quatre mises à jour de contenu ci-dessus sont limitées aux comptes QA et au compte de démonstration.

## Suite requise

Pour le développement local, utiliser `http://127.0.0.1:4175` (accès direct CORS validé) ou `npm run dev:supabase` et `http://127.0.0.1:4177` (proxy local validé). Pour le futur hébergement public, ajouter son origine HTTPS exacte à `APP_ORIGINS` sans retirer les origines requises, puis tester les appels depuis ce site. Les parcours d’écriture, messages, stockage et suppression doivent être vérifiés dans un projet/base de test avant lancement public.
