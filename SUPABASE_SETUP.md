# Transfert Rinivo vers Supabase — compte Diny Shane

## Projet confirmé

Le tableau de bord Supabase ouvert sur l’ordinateur affiche l’organisation `dinyshanesaintfleur-cmyk` et le projet **Rinivo**, référence `rmmpadzgkuizshobvshl`. C’est la cible demandée par l’utilisateur. Le `.env` local vise également cette référence.

Le schéma et les données de Rinivo sont déjà présents dans ce projet. Le contrôle du 4 décembre 2026 a confirmé les 11 tables, RLS, le rôle privé `markethub_runtime`, et les migrations `20261202140000`, `20261202150000`, `20261204134542` et `20261204162529`. Il a aussi compté 13 utilisateurs, 6 produits, 6 publications, 4 stories, 2 conversations, 2 messages, 6 commentaires et 8 réactions. **Ne lance pas les scripts d’installation sur cette base existante : cela pourrait rejouer le schéma ou perturber l’historique.**

## Scripts SQL fournis

- `SUPABASE_TRANSFER_SETUP.sql` : installation complète uniquement pour un nouveau projet vide.
- `SUPABASE_TRANSFER_PATCH_EXISTING.sql` : patch additif pour une ancienne base Rinivo structurée qui n’aurait pas encore le rôle runtime et la colonne de présence.
- Pour le projet Diny Shane confirmé ci-dessus, les quatre migrations correspondantes sont déjà appliquées; aucun SQL de transfert supplémentaire n’a été nécessaire.

Pour contrôler l’historique sur le projet confirmé :

```powershell
npx supabase migration list --remote=rmmpadzgkuizshobvshl
```

Le projet local est déjà configuré vers cette référence. Pour contrôler la connexion privée/TLS et les privilèges :

```powershell
npm run qa:supabase:readonly
```

## Médias et application

Les données de produits, publications, conversations et comptes sont dans PostgreSQL. Les fichiers médias ne sont pas encore dans Supabase Storage : 10 fichiers locaux (environ 3,98 Mo) ont été trouvés, dont 3 publications avec des chemins `/uploads/...`; le bucket Storage Rinivo n’existe pas encore.

Le SQL ne contient pas le code du site. Le frontend est dans `src/` et le backend actuel dans `server/` (Node/Express). Supabase n’exécute pas directement Vite ou Express; le portage des routes Express vers Edge Functions et la publication du frontend HTTPS restent à faire. Le code ne doit pas être considéré comme entièrement déployé tant qu’une URL API publique n’est pas configurée.

Ne colle pas `.env`, URI PostgreSQL, clé `service_role` ou secrets dans le SQL Editor, le frontend, l’APK, GitHub ou le chat. Les médias doivent être uploadés par une voie authentifiée; ne rends pas l’écriture Storage anonyme.

L’archive source `Rinivo-source-Supabase-20261204.zip` exclut `.env`, base locale, médias et secrets.

Voir aussi la carte des routes, clés et déploiement dans `SUPABASE_API_TRANSFER.md`.
