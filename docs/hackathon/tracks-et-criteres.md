# Tracks, prix, critères et ressources (copie de /prizes)

Hackathon : 27–29 nov 2026. Clôture des soumissions : dimanche 29 nov (~08h Paris d'après le compte à rebours).
Tout projet concourt d'office dans le track Solana ; les tracks partenaires sont opt-in si l'outil est vraiment utilisé.
Pas de track local France (local tracks : Bolivie, Venezuela, Afrique du Sud, Pérou, Inde, Chili, Brésil, Argentine, Turquie, Costa Rica, Nigeria, Kenya, Équateur, Ghana, Éthiopie — 500 USDC chacun).

---
## Solana — Best App Overall ($5,000)
2500 / 1500 / 1000 USDC. Projet open source sur Solana : paiements, DeFi, mobile ou autre.
**Qualification**
- Nom du projet + courte description
- Programme Solana unique écrit en Rust (Quasar / Anchor / Pinocchio / Rust vanilla), déployé au minimum sur devnet
- Adresses de déploiement (devnet ou mainnet) dans le README
- Repo GitHub public (README + instructions d'installation)
- Vidéo démo (< 3 min) + lien de démo live
**Bonus** : code montrant un usage soutenu des libs et SDK Solana (tout langage)

### Best DeFi App on Solana — 250 USDC
Idées : paiements/stablecoins (Solana Pay, SPL : checkout, paie, transferts, abonnements) ; outils de trading (routage, rééquilibrage, stratégies auto, dashboards) ; prêt/emprunt/rendement ; RWA (factures tokenisées, épargne) ; composabilité entre protocoles.

### Best Agentic App on Solana — 250 USDC
L'IA et Solana doivent chacun faire un vrai travail. Idées : agents autonomes avec wallet (trading, payer des API, trésorerie, limites de dépense) ; interfaces en langage naturel → transactions avec confirmation ; outils de sécurité qui expliquent une transaction ; paiements machine (micropaiements) ; IA vérifiable (provenance on-chain).

**Ressources Solana** : solana.com/developers · solana.com/request-for-startups · solana.com/docs/intro/installation · faucet.solana.com · solana.com/developers/templates · solana.com/fr/skills · trynoah.ai · solana.ai

---
## Firecrawl — 3 mois Growth (~1 197 $/membre)
Qualification : intégrer Firecrawl et/ou Firecrawl Alexandria au produit.
Idées : scraping, agents de recherche, surveillance de pages, URL/PDF → données structurées, RAG avec contexte web live.
Ressources : docs.firecrawl.dev/introduction · alexandria.firecrawl.dev

## ElevenLabs — 3 mois Scale (~897 $/membre)
Intégrations éligibles : TTS (32 langues), transcription, musique, effets sonores, doublage, création de voix, agents.
Ressources : Hacker Guide (Google Doc) · tutoriel claim crédits (YouTube S143_JtCtV8) · elevenlabs.io/docs/eleven-agents/quickstart · showcase.elevenlabs.io · elevenlabs.io/docs/api-reference/introduction · Discord discord.com/invite/VnBvbbcdEC

## Pollar (Payments) — 350 / 150 USDC
Couche de paiement : wallet, rails de paiement locaux, règlement en stablecoin sur Stellar et Solana.
Intégrations : Pollar SDK (@pollar/core, @pollar/react, @pollar/react-native : login social, frais sponsorisés, envoi/réception stablecoin, rampes locales) ; Pollar MCP Gateway (mcp.api.pollar.xyz/mcp : créer l'app, les clés API, activer Solana et les tokens).
Idées : checkout marchand ; onboarding depuis un moyen de paiement local ; agent IA avec wallet ; partage de note, tontine, billets, tombola.
**Qualification** : nom + description ; repo GitHub public ; README (idée, parcours utilisateur, intégration Pollar) ; vidéo démo 2 min max.
Ressources : docs.pollar.xyz · github.com/pollar-xyz/pollar · docs.pollar.xyz/docs/sdk-reference/mcp-gateway · dashboard.pollar.xyz · support Telegram

## Byte (Gaming) — 300 / 100 / 100 USDC
Byte = streamer IA (avatar 3D) qui joue en live et commente. Tu décris le jeu dans un document, Byte y joue.
Idées : jeux pensés pour agents (stratégie, roguelike, cartes/dés, trading, ressources, puzzles, déduction sociale) ; multi-agents ; jeux on-chain sur Solana (devnet OK) ; écran spectateur (watchUrl) ; prédictions du public ; état et règles dans des programmes Solana ; assets NFT ; économies in-game ; aléatoire vérifiable.
**Qualification**
- Jouable en HTTP via une URL https publique (pas localhost)
- Chaque réponse renvoie l'état complet en JSON
- Coups discrets dans une liste fermée (pas de souris / réflexes)
- Lancer une partie = un appel API ; la fin de partie est visible dans l'état
- Soumis sur Byte dans "My games" avec un document de spec, et une partie complète jouée par Byte
- Repo public + courte vidéo de Byte qui joue
**Jugement** : fun à regarder, qualité du jeu de l'agent, intégration Solana, originalité, finition.
**Bonus** : jeu qui intègre Byte ET jouable en standalone sur Solana Mobile Seeker (candidature aux deux prix).
Ressources : app.bytearena.fun/api/game-spec · app.bytearena.fun/games/new · app.bytearena.fun

## Solana Mobile — Best Seeker Mobile App (Seeker ~500 $/membre, top 3)
App Android native qui n'a de sens que sur téléphone (caméra, NFC, localisation, push, tap to pay).
**Qualification** : partir d'un template officiel (`npx solana-mobile@latest create`, templates.solanamobile.com) ; Android natif (Expo, React Native ou Kotlin) — pas de web app/PWA/Bubblewrap/webshell ; flux wallet fonctionnel via Mobile Wallet Adapter ou Seeker Connect (les juges installent l'APK) ; repo public + APK + vidéo du flux wallet ; déployé sur devnet ou mainnet.
**Bonus** : SKR, Seeker Genesis Token, prêt pour le dApp Store ; jeu Byte jouable sur Seeker.
**Rejeté** : web apps, wallet qui ne marche pas, intégrations revendiquées mais absentes du code.
Ressources : docs.solanamobile.com · templates.solanamobile.com · github.com/solana-mobile/solana-mobile-skills · quickstarts React Native/Expo et Kotlin · Mobile Wallet Adapter · Seeker Connect · guide de publication dApp Store

## Supabase — crédits ~100 $/membre
Ressources : supabase.com/docs

---
## Devnet faucets (page Devnet)
Solana faucet officiel (connexion GitHub) · QuickNode · Helius · SolFaucet

## Mentors
Kevin Bravo (Venezuela) : agents IA et MCP, RAG, intégrations API, full-stack, déploiement — EN/ES.
Mentor IA 24/7 : SoleneGPT (solenegpt.bonfires.ai)
