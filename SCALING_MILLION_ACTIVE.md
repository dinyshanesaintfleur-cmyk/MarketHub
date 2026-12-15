# Rinivo — trajectoire vers un million de connexions simultanées

## Objectif retenu

Ce plan suppose **1 000 000 de personnes connectées au même moment** sur le fil, le marché ou les messages. Un million d'utilisateurs actifs dans un mois est un objectif différent et moins exigeant.

## État de départ observé

- Le web et l'application utilisent la même API Rinivo et la même base Supabase; leur trafic s'additionne.
- Le statut en ligne était écrit dans `public.users` via `POST /api/presence` toutes les 30 secondes par onglet connecté visible. Le client envoie maintenant ce signal au plus une fois par minute et accepte 150 secondes avant d'afficher « hors ligne ». Cela réduit le flux de présence de moitié, mais ne rend pas l'architecture apte à un million de connexions.
- À une minute par signal, un million de clients encore actifs généreraient environ **16 667 appels par seconde**, soit **43,2 milliards par mois** s'ils restent connectés en continu. Les 500 000 invocations mensuelles incluses par Supabase Free ne couvrent pas cette charge.
- La configuration Supabase Free observée précédemment inclut 200 connexions Realtime concurrentes. Le code actuel ne se sert pas de Realtime pour la présence : il appelle l'Edge Function puis écrit en base.
- Le fil et les requêtes principales sont plafonnés (`LIMIT`), mais le flux ne possède pas encore de pagination par curseur vérifiée sous forte charge.
- Aucun essai de charge réaliste à grande échelle n'a été effectué. Les tests fonctionnels locaux ne mesurent pas le débit d'un million de clients.

## Changements d'architecture requis

1. **Présence et messagerie en temps réel** — retirer la présence du chemin HTTP + écriture PostgreSQL par heartbeat. Évaluer une couche WebSocket distribuée et partitionnée par région. Les benchmarks Supabase publiés atteignent 250 000 connexions dans une configuration de test spécifique; cela ne garantit pas un million sur le projet courant ni une mise à l'échelle linéaire. Faire valider l'architecture et les quotas par Supabase avant de retenir cette option.
2. **API** — séparer les routes par charge, garder les instances sans état, limiter et amortir les accès DB, puis définir une stratégie de cache pour le contenu public et le marché.
3. **Base** — passer à une capacité dédiée adaptée, activer le pooler, mesurer et corriger les requêtes/index, puis ajouter des replicas pour les lectures si les mesures le justifient. Les écritures restent sur le primaire; le partitionnement ou le sharding dépendra du profil mesuré.
4. **Médias** — conserver les images et vidéos dans un stockage objet avec CDN, versions adaptées aux tailles d'écran et quotas d'egress surveillés; ne pas envoyer les médias dans les réponses API.
5. **Offre visée** — l’utilisateur demande l’offre offrant la plus grande capacité. Recommandation : demander une proposition **Supabase Enterprise** avec quota Realtime personnalisé et une revue de capacité pour le scénario d’un million; les limites Enterprise publiées commencent à 10 000+ connexions personnalisables, sans promettre à elles seules un million. Le benchmark publié atteint 250 000 dans une configuration de test déterminée. Obtenir un plan écrit et des objectifs de service avant de concevoir la production autour de cette capacité.
6. **Hébergement commercial du frontend** — Vercel Hobby est réservé à l’usage personnel non commercial selon ses conditions. Le frontend Rinivo est statique sur Vercel tandis que l’API actuelle est une fonction Edge Supabase; Vercel Enterprise n’augmente donc pas directement la capacité de cette API Supabase. Choisir Vercel Pro/Enterprise selon le besoin commercial et les limites CDN mesurées, et réserver Enterprise si Vercel héberge aussi des fonctions qui ont besoin de ses limites supérieures.
7. **Protection opérationnelle** — WAF, limites par compte/IP, files de traitement pour tâches différables, alertes sur latence, erreurs, CPU, pool de connexions, stockage et coût.

## Validation avant toute annonce de capacité

Créer un environnement de préproduction distinct avec des comptes et données synthétiques. Faire monter les charges par paliers (1 000, 10 000, 50 000, 100 000, puis plus) et mesurer au minimum taux d'erreur, p95/p99, requêtes par seconde, reconnexions, temps d'attente DB, CPU, egress et facture projetée. Ne pas lancer ces tests sur la base de production. Le palier d'un million ne sera validé qu'après un essai dédié coordonné avec les fournisseurs concernés.

## État au 15 décembre 2026

- Le site public est disponible sur `https://rinivo.vercel.app`; son API HTTPS répond depuis le projet Supabase `rmmpadzgkuizshobvshl` et indique utiliser PostgreSQL. Le précontrôle CORS accepte `https://rinivo.vercel.app`.
- L'audit Supabase en lecture seule a confirmé les 12 tables attendues, RLS actif sur toutes, aucun accès direct aux tables privées pour `anon` et `authenticated`, et le rôle `markethub_runtime` sans privilèges superuser ni contournement RLS.
- Les 62 contrôles fonctionnels locaux passent, dont messages chiffrés, publication/suppression de contenus, favoris et thème lié au compte. Ces tests locaux n'équivalent pas à une validation authentifiée sur tous les parcours de production.
- Aucun test de charge réaliste n'a été exécuté et aucun fournisseur n'a confirmé la capacité cible. **La capacité d'un million de connexions simultanées n'est donc pas validée.**

## Références techniques

- [Tarifs et quotas Supabase](https://supabase.com/pricing)
- [Limites Supabase Realtime](https://supabase.com/docs/guides/realtime/limits)
- [Benchmarks Supabase Realtime](https://supabase.com/docs/guides/realtime/benchmarks)
- [Pooler et connexions PostgreSQL Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits)
- [Plan Vercel Hobby](https://vercel.com/docs/plans/hobby)
