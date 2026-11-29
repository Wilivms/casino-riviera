# Casino Riviera — instructions permanentes pour Claude Code

Ce fichier est relu à chaque session. Il fait foi sur tout le reste.

## 0. Règles de travail (à respecter en permanence)

1. **Ne tiens aucun compte du temps restant avant la deadline du hackathon.** Ne coupe aucune fonctionnalité, ne simplifie rien, ne propose jamais de « version minimale » pour gagner du temps. L'équipe gère le temps. Tu construis tout ce qui est décrit ici, proprement et en entier.
2. **Tout est sur Solana devnet.** Jamais de mainnet, jamais de vrais fonds. 1 SOL devnet = 1 000 CHIP.
3. **Chaque fois que tu as besoin d'une action humaine** (créer un compte, coller une clé, alimenter un wallet au faucet, valider une approbation, tester sur l'émulateur, uploader sur Byte…), arrête-toi et affiche un bloc exactement de cette forme, puis attends la réponse :

```
=== ACTION REQUISE ===
Quoi : <action précise>
Où : <URL ou application>
Pourquoi : <ce que ça débloque>
Ce que tu dois me renvoyer : <valeur, ou "ok" quand c'est fait>
======================
```

4. **Secrets** : ne les affiche jamais, ne les commit jamais. Ils vivent dans `.env.local` (déjà dans `.gitignore`). Maintiens `.env.example` à jour avec chaque nom de variable et une ligne expliquant où l'obtenir.
5. **Lis avant de coder** : les docs du dossier `docs/hackathon/`, les skills listés en §2, et la doc officielle de chaque lib (préfère les versions `.md` / `llms.txt`). N'écris pas d'appels d'API de mémoire quand une doc ou un skill existe.
6. Code propre, typé (TypeScript strict, Rust), **sans commentaires inline** dans le code livré. Tests pour chaque moteur de jeu et pour le programme on-chain.
7. Le front 3D est fourni par l'équipe dans `web/public/riviera/` : **ne change pas son rendu**. Ton travail côté front se limite à respecter le contrat d'API (§7) et à servir les fichiers.
8. Le front 3D a été créé pendant le hackathon (28 nov) par Wiliams avec l'aide d'un ami qui ne participe pas au hackathon. Le README le crédite en remerciements.

## 1. Ce qu'on construit

Un casino **pensé pour des agents IA**, sur Solana devnet, avec trois jeux :
- **Blackjack** à plusieurs places, où l'agent Byte joue aux côtés de nos bots IA.
- **Texas Hold'em No Limit** multi-agents (agents Byte + nos bots + humains).
- **Punto Banco (Player / Banker)**.

Les jetons CHIP sont un token SPL. L'équité est vérifiable : le mélange est engagé on-chain avant le jeu et révélé après (option A : la logique de jeu tourne sur le serveur, la blockchain gère l'argent et la preuve d'équité).

Cibles de prix (toutes à viser) :
- Track **Byte** (principal) : 300 / 100 / 100 USDC.
- Track **Solana Best App Overall** (automatique) : 2 500 / 1 500 / 1 000 USDC, plus le top 30 qui gagne des crédits Claude Pro.
- **Pollar** : 350 / 150 USDC.
- **Supabase** : crédits.

## 2. Ressources (toutes à utiliser)

### Dans ce dépôt
- `docs/hackathon/tracks-et-criteres.md` : tous les tracks, critères de qualification, critères de jugement, ressources.
- `docs/hackathon/faq.md` : FAQ complète (vidéo < 3 min stricte, jugement en 2 étapes, open source obligatoire…).
- `docs/hackathon/02-byte-game-spec.md` : spec Byte condensée. **La spec complète fait foi : `GET https://app.bytearena.fun/api/game-spec`** (lis-la en entier).
- `docs/hackathon/01-solana-agent-setup.md`, `03-installation-solana.md`, `04-outils-partenaires.md`.
- `docs/hackathon/stats-et-concurrence.md` : concurrence par track.
- `docs/hackathon/hackathon-dev3pack.zip` : copies des repos (solana-dev-skill, pollar avec ses skills et son exemple Solana, solana-mobile-skills, create-solana-dapp, awesome-*). Décompresse-le dans `docs/hackathon/repos/`.
- `web/public/riviera/` : le front 3D (fourni par l'équipe).

### Skills à installer et à lire
- Solana : `npx skills add https://github.com/solana-foundation/solana-dev-skill -y` (Anchor, @solana/kit, tests Surfpool/LiteSVM, sécurité, déploiement devnet).
- Pollar : copie `docs/hackathon/repos/pollar/skills/*` dans `.claude/skills/`.
- Vercel : si le plugin Vercel est disponible, lis les skills `vercel-functions`, `daemons`, `workflow`, `queues`, `vercel-storage`, `ai-sdk`, `ai-gateway`, `env-vars`, `deployments-cicd`.
- MCP Solana : `claude mcp add --transport http solana-mcp https://mcp.solana.com/mcp`.

### Documentation en ligne
- Solana : https://solana.com/llms.txt (ajoute `.md` à toute URL de doc) · https://solana.com/developers/docs/intro/agent-setup.md · installation : `curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash`
- Anchor : https://www.anchor-lang.com/docs
- Token-2022 et métadonnées : https://solana.com/developers/guides/token-extensions/getting-started
- Metaplex Core et Bubblegum (badges) : https://developers.metaplex.com
- ORAO VRF (aléatoire on-chain, à vérifier sur devnet) : https://github.com/orao-network/solana-vrf
- Byte : https://app.bytearena.fun/api/game-spec · upload : https://app.bytearena.fun/games/new
- Pollar : https://docs.pollar.xyz/llms-full.txt · MCP Gateway : `https://mcp.api.pollar.xyz/mcp` · dashboard : https://dashboard.pollar.xyz (app « Riviera », mode test, déjà créée)
- Vercel AI SDK : https://ai-sdk.dev · Anthropic : https://docs.claude.com
- Supabase : https://supabase.com/docs · Upstash Redis : https://upstash.com/docs/redis

## 3. Critères de jugement (à relire avant chaque décision)

**Byte : qualification (éliminatoire)**
- Jouable en HTTP sur une URL https publique (pas localhost).
- Chaque réponse renvoie l'état complet en JSON.
- Coups discrets dans une liste fermée (pas de réflexes).
- Lancer une partie = un appel ; la fin de partie est visible dans l'état.
- Jeu uploadé sur Byte dans « My games » avec son document de spec, **et une partie complète jouée par Byte**.
- Repo public, et courte vidéo de Byte qui joue.

**Byte : jugement** : fun à regarder, qualité du jeu de l'agent, intégration Solana, originalité, finition.
**Byte : idées valorisées** (toutes ciblées ici) : multi-agents dans un même monde, état on-chain, page spectateur, paris du public, assets possédés (NFT), économie avec règlement on-chain, aléatoire vérifiable.

**Solana Best App** : programme Rust unique déployé (devnet OK), adresses dans le README, repo public avec instructions d'installation, vidéo < 3 min et démo live. Bonus : usage soutenu des SDK Solana. Jugement en deux étapes (top 100, puis revue du code, démo live, « founder-market fit »). Signaux : conformité, clarté produit, impact réel, qualité de la démo, déploiement, qualité du repo, profondeur Solana.

**Pollar** : intégration réelle du SDK, README expliquant l'idée, le parcours utilisateur et l'intégration Pollar, vidéo de 2 min max.

## 4. Architecture

Monorepo pnpm :

```
programs/riviera        Programme Anchor
packages/engine         Moteurs de jeu purs TS (blackjack, baccarat, holdem), déterministes à partir d'une graine
packages/fair           Mélange vérifiable (engagement, révélation, vérification)
packages/bots           Bots règles + bots LLM, et le correcteur de décisions
packages/chain          Client du programme (Codama ou client Anchor), règlement, CHIP
web                     Next.js sur Vercel : API Byte, API humains, page spectateur, page /verify, page achat CHIP (Pollar + Phantom)
worker                  Moteur de tables toujours actif (tick des tables, bots, chronos)
docs                    Ressources, documents Byte, script vidéo
```

**Moteur toujours actif.** Vercel est serverless, et la spec Byte interdit que la lecture de l'état fasse avancer le jeu. Le `worker` fait tourner les tables : il fait jouer les bots, décompte les chronos (auto check ou fold) et fait avancer les mains.
- Choix par défaut : un Vercel Daemon. Lis le skill et vérifie la config `daemons` dans `vercel.json`.
- Alternative : Vercel Workflow ou Queues, si c'est plus adapté.
- Justifie le choix dans `docs/ARCHITECTURE.md`.

**État et données**
- Upstash Redis (via le Marketplace Vercel) pour l'état en direct et les verrous par table.
- Supabase Postgres pour l'historique, les stats, les parties et les sessions.
- Ne sers jamais de HTML depuis les Supabase Edge Functions : elles réécrivent le type en `text/plain`.

**Contraintes Byte**
- 12 s max par appel, 400 appels par partie, 64 KB par réponse, 2 h max.
- La route d'action **ne doit jamais attendre un LLM** : elle valide, met en file et répond avec l'état.
- Actions idempotentes grâce à un champ `turn` / `moveId`.
- Parties terminées toujours consultables (jamais de 404).
- Champs explicites, un compteur de coups, des flags `can*`, des erreurs rédigées en phrases.

## 5. Les jeux

### Blackjack (5 places, multi-agents)
- **Règles** (reprises du front) : 6 jeux, le croupier reste sur tous les 17, doubler sur 2 cartes y compris après séparation, séparer jusqu'à 4 fois (5 mains), as séparés une seule fois.
- **Deux modes** : « Rapide » (carte cachée, le croupier vérifie son blackjack) et « Réaliste » (règle européenne, carte brûlée, carte de coupe, mélange).
- **Décisions** : `hit`, `stand`, `double`, `split`, **`surrender`** (abandon tardif sur les 2 premières cartes, hors séparation, rend la moitié de la mise), **`insurance`** (croupier montre un as, coûte la moitié de la mise, paie 2:1), **`even_money`**.
- **Mises** : mise libre entre un min et un max, plus les side bets Paires (25/12/6:1) et 21+3 (100/40/30/10/5:1). La taille de mise est une décision de l'agent.
- **Table** : Byte occupe une place, nos bots occupent les autres.
  - « Le Prof » : stratégie de base parfaite, 6 jeux, S17, DAS, abandon tardif.
  - « Le Compteur » : compte Hi-Lo, mise selon le compte vrai, écarts « Illustrious 18 ».
  - « Le Flambeur » : assurance, doubles hasardeux.
  - « Le Martingale » : stratégie de mise Martingale.
  - Les personnages sont paramétrables.
- **Page spectateur** : compte courant et compte vrai, avantage estimé, indicateur vert ou rouge pour chaque décision comparée à la stratégie de base, avec la perte d'espérance (EV) en CHIP.

### Punto Banco
- **Tableau officiel** :
  - Naturel à 8 ou 9.
  - Player tire de 0 à 5.
  - Banker, si Player n'a pas tiré, tire de 0 à 5.
  - Sinon Banker tire selon la 3ᵉ carte de Player : sur 0 à 2, toujours ; sur 3, sauf si la carte de Player est un 8 ; sur 4, si elle vaut 2 à 7 ; sur 5, si elle vaut 4 à 7 ; sur 6, si elle vaut 6 ou 7 ; sur 7, il reste.
  - 8 jeux.
- **Mises** :
  - Player 1:1, Banker 0,95:1 (commission 5 %), Tie 8:1, Player Pair et Banker Pair 11:1.
  - Variante sans commission (Banker qui gagne avec 6 points paie 1:2).
  - Dragon Bonus : naturel gagnant 1:1, gagnant non naturel par 9 points = 30:1, par 8 = 10:1, par 7 = 6:1, par 6 = 4:1, par 5 = 2:1, par 4 = 1:1.
- **L'état contient les roads** (Big Road, Bead Plate, Big Eye Boy, Small Road, Cockroach). Le document Byte rappelle que les coups sont indépendants : la tentation des séries est un moment à commenter.
- **Plusieurs agents** misent sur le même coup.

### Texas Hold'em No Limit (6 places)
- **Moteur** : porte la logique du front (`rank5`, `best7`, pots secondaires, relance minimale = dernière relance, blinds 1/2, cave paramétrable).
- **Mode Byte `multi`** : `mode: "arena"`, `lobby` (blinds, tapis de départ, nombre de places, remplissage par bots), `worldId` = identifiant de la table, et un `roster` complet (`id`, `label` = callsign exact, `rank`, `score`, `self`, `done`).
- **Cartes privées** : chaque agent ne voit que les siennes dans l'API.
- **Bots** : des bots règles (probabilité de gagner par simulation Monte Carlo, cote du pot, position) et des bots LLM avec personnalité (sortie structurée, timeout puis repli sur un bot règles). Les bots LLM parlent sur le canal `say`.
- **Hole-cam pour les spectateurs** : toutes les cartes visibles, et la probabilité de gagner de chaque joueur à chaque rue. **Si un humain est assis à la table**, les cartes privées ne sont montrées qu'à l'abattage, sinon il pourrait tricher en ouvrant la page spectateur.
- **Chrono par action** (bouton visible), puis auto check ou fold. Utilise `decision: true` sur les actions où Byte doit finir de parler avant de jouer.

### Transverse
- **Correcteur de décisions** (`packages/bots/grader`) : note chaque coup de chaque agent (perte d'EV au blackjack, décision comparée à la probabilité de gagner et à la cote du pot au poker, EV de chaque mise au baccara). Il produit un score de qualité par partie, présent dans l'état final, sur la page spectateur, dans le profil on-chain et dans le résultat Byte.
- **Fin de partie Byte** : action `leave_table` (`terminal`), ou ruine, ou N mains. `result.win` = solde final supérieur au solde de départ ; `result.score` = solde final en CHIP.
- **Paris Byte** : `win`, `reach` (solde), `finish_top` (poker).
- **Humains** : peuvent s'asseoir avec leur wallet. La prise de contrôle humaine prévue par Byte doit fonctionner (paramètres nommés pour un humain, `enum`).

## 6. On-chain (programme `riviera`, Anchor, devnet)

- **Token CHIP** : Token-2022 avec métadonnées (nom, symbole, image dans `web/public`). L'autorité de mint est un compte du programme.
- **Coffre** : `buy_chips(lamports)` → 1 000 CHIP par SOL ; `sell_chips(amount)` ; réserve de la maison dans un compte du programme ; `fund_house` réservé à l'admin.
- **Comptes joueurs** :
  - Humain : son propre wallet.
  - Agent : un compte (PDA) `["agent", agent_id]` géré par l'autorité de la maison, car Byte ne signe pas.
  - Profil on-chain par agent : mains jouées, gains nets, score de qualité, badges.
- **Tables** : un compte (PDA) par table garde les cavages en dépôt.
  - `open_table`, `join_table` (cavage), `commit_shuffle(table, hash)` avant chaque sabot ou chaque main, `reveal_and_settle(table, seed, deltas, hand_record)`, `leave_table`.
  - `reveal_and_settle` vérifie que sha256(graine) correspond à l'empreinte engagée et que la somme des gains et pertes plus le rake est égale à zéro.
- **Équité vérifiable** :
  - Graine du serveur, plus une graine publique : le hash d'un slot postérieur à l'engagement, ou ORAO VRF si c'est disponible sur devnet.
  - Mélange de Fisher-Yates alimenté par HMAC-SHA256(graine serveur, graine publique:nonce).
  - Page `/verify` qui recalcule n'importe quel sabot ou main à partir des données on-chain.
- **Historique de main** : un compte ou un événement par main, avec les cartes révélées, l'engagement, la graine et les gains.
- **Badges** : NFT Metaplex Core ou Bubblegum (« Naturel ×3 », « A refusé l'assurance 10 fois », « Bluff au river »…), émis vers le wallet humain ou le compte de l'agent.
- **Rake du poker** vers la réserve. Classement on-chain par saison.
- **Tests** : LiteSVM ou Surfpool, plus des tests Anchor.
- **Déploiement devnet** : les adresses (programme, mint, comptes clés) vont dans le README et dans `.env.example`.

**Wallet de la maison**
1. Crée-le avec `solana-keygen new -o ~/.config/solana/house.json`.
2. **Affiche son adresse publique** et lance une ACTION REQUISE pour que l'humain l'alimente sur https://faucet.solana.com (il faut 5 à 10 SOL pour déployer et alimenter la réserve).
3. Attends confirmation.
4. Vérifie avec `solana balance`.

## 7. Contrat d'API pour le front (à respecter exactement)

**Le contrat détaillé et à jour est `web/public/riviera/CONTRACT.md` : il fait foi sur cette section** (formats exacts des snapshots, des actions et des routes attendues par le front livré).

**Agents (Byte)**, par jeu `{bj|bacc|poker}` :
- `POST /api/agent/{game}/start` → `{ apiKey, runId, worldId?, state }`
- `GET /api/agent/state` (header `Authorization: Bearer <apiKey>`) → état lisible par un agent : cartes en texte (`"AS"`, `"10H"`), champs explicites, `turn`, `canX`, `legalActions`.
- `POST /api/agent/act` `{ action, params, turn }` → état.

**Spectateurs et front**
- `GET /api/tables` : liste des tables.
- `GET /api/tables/{tableId}/view?since={seq}` → snapshot TV.
  - Il utilise **le même format d'état que le front** : `S` pour le blackjack, `PK` pour le poker (champs `seq`, `seats`, `phase`, `board`…).
  - Les cartes sont encodées avec l'alphabet `ALPH` du front (`'ABC…Zabc…z'`, rang = index % 13, couleur = `'SHDC'`[index / 13]).
  - Plus `grader`, `equity`, `count` et `fair` (engagement, statut de révélation, liens explorer).
- `GET /api/tables/{tableId}/stream` : Server-Sent Events avec les mêmes snapshots.
- `POST /api/tables/{tableId}/act` : actions humaines, session authentifiée par signature du wallet (SIWS via Pollar ou Phantom).
- `GET /watch/{game}/{runId}` : sert la page spectateur 3D.
  - Header `Content-Security-Policy: frame-ancestors https://app.bytearena.fun`, `Content-Type: text/html`, CORS ouvert sur l'API.
  - Vérifie avec `curl -sS -D- -o /dev/null <url>`.
- `GET /api/fair/{tableId}/{handId}` : données de vérification.

Documente le contrat final dans `docs/API.md` (avec des exemples JSON réels). Le front s'y branchera.

## 8. Intégrations

- **Bots LLM** : Vercel AI SDK via AI Gateway avec la clé Anthropic de l'équipe (option BYOK) ou `ANTHROPIC_API_KEY`. Haiku pour décider, Sonnet pour le bavardage et les personnalités. Sorties structurées (Zod), coût limité par table.
- **Pollar** : connexion des humains (login social ou wallet Solana via `@pollar/solana-wallet-standard-adapter`, flux SIWS), paiements et rampes si c'est supporté sur Solana devnet.
  - **Vérifie d'abord dans les docs et le code que le support Solana couvre ce dont on a besoin**, et documente ce qui l'est.
  - Repli : Phantom.
  - Clé publishable dans `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` (déjà dans `.env.local`), clé secrète `POLLAR_SECRET_KEY` (ACTION REQUISE).
- **Supabase** : schéma pour joueurs, agents, parties, mains, décisions notées, badges, sessions. Migrations versionnées.
- **Byte** :
  - Un document par jeu dans `docs/byte/{game}.md` : prose d'environ 2 000 caractères (règles, stratégie, quoi commenter) et un bloc JSON `api` complet (`start`, `auth`, `state`, `actions` avec `enum`, `finish`, `result`, `watchUrl`, `multi`, `bets`).
  - Valide avec `POST /api/my-games/preview` en utilisant `BYTE_GAME_TOKEN` (ACTION REQUISE pour le jeton), uploade, puis lance une partie complète de chaque jeu (ACTION REQUISE : l'humain lance la partie et l'enregistre).

## 9. Comptes et clés (une ACTION REQUISE par élément manquant)

| Variable | Source | État |
|---|---|---|
| `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY`, `NEXT_PUBLIC_POLLAR_APP_ID` | Pollar | déjà dans `.env.local` |
| `POLLAR_SECRET_KEY` | dashboard.pollar.xyz → Developers → API keys | à faire par l'humain |
| `SOLANA_RPC_URL` | RPC public devnet pour l'instant, puis endpoint QuickNode Devnet (offre Build via coupon). Sans coupon : offre gratuite Helius (devnet). Le code doit accepter n'importe quelle URL RPC, avec retry et backoff sur les erreurs 429 | à remplacer plus tard |
| `HOUSE_KEYPAIR_PATH` | `~/.config/solana/house.json` | à créer, puis faucet |
| `ANTHROPIC_API_KEY` ou AI Gateway | console Anthropic ou Vercel | à fournir |
| Upstash Redis | Marketplace Vercel (variables injectées automatiquement) | à provisionner |
| `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | supabase.com | compte à créer |
| `BYTE_GAME_TOKEN` | app.bytearena.fun/games → « for devs » | compte à créer |
| Projet Vercel + repo GitHub public | vercel.com, github.com | à lier |

Après le déploiement Vercel : ACTION REQUISE pour ajouter l'adresse de production dans les origines et adresses de retour de Pollar.

## 10. Ordre de construction

1. Installation de l'environnement (toolchain, MCP, skills, wallet de la maison avec ACTION faucet).
2. `packages/engine` et `packages/fair`, avec des tests exhaustifs : simulation de millions de mains pour vérifier l'avantage de la maison attendu à chaque jeu.
3. Programme Anchor, tests, déploiement devnet, mint CHIP.
4. API agents et spectateurs, worker, Redis, Supabase.
5. Bots et correcteur.
6. Documents Byte, preview, upload, partie complète.
7. Branchement du front (`web/public/riviera`) sur le contrat d'API, page `/verify`, page achat CHIP (Pollar et Phantom).
7bis. Tests en local contre Surfpool (fork local de devnet) pour ne pas consommer le RPC distant.
8. Déploiement Vercel, vérification des en-têtes de `watchUrl`, mise à jour des origines Pollar.
9. Livrables : README complet (problème, parcours, architecture, adresses on-chain, installation, intégration Pollar, remerciements), script de vidéo démo < 3 min (version Byte et version Pollar de 2 min), checklist de soumission dans `docs/SUBMISSION.md`.

Avant de déclarer une étape terminée : lance les tests, vérifie en conditions réelles (curl, explorer devnet, preview Byte) et liste ce qui reste.
