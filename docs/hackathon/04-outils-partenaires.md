# Outils partenaires et briques utiles

## Pollar (track Payments)
Copie complète du repo dans `repos/pollar/` (docs, exemples, skills pour agents).
- Packages : `@pollar/core`, `@pollar/react`, `@pollar/react-native` (npm)
- Exemple Solana prêt à lire : `repos/pollar/examples/solana-web/`
- Skills agent : `repos/pollar/skills/pollar-wallet-auth/` (SKILL.md, react.md, transactions.md, ramps.md) → à copier dans `.claude/skills/` du projet
- MCP Gateway : `https://mcp.api.pollar.xyz/mcp` (crée l'app, les clés API, active Solana et les tokens)
- Dashboard : https://dashboard.pollar.xyz · Docs LLM : https://docs.pollar.xyz/llms-full.txt
- Note : la page d'accueil des docs présente encore Pollar surtout comme SDK Stellar ; le support Solana passe par `solana-wallet-standard-adapter` (voir `repos/pollar/packages/`).

## Firecrawl
- CLI + skills agents : `npx -y firecrawl-cli@latest init --all --browser`
- Clé (optionnelle) : https://www.firecrawl.dev/app/api-keys → `export FIRECRAWL_API_KEY="fc-..."`
- MCP sans clé : `claude mcp add --transport http firecrawl https://mcp.firecrawl.dev/v2/mcp`
- Node :
```js
import { Firecrawl } from 'firecrawl';
const firecrawl = new Firecrawl({ apiKey: process.env.FIRECRAWL_API_KEY });
const doc = await firecrawl.scrape('https://firecrawl.dev', { formats: ['markdown'] });
const results = await firecrawl.search('firecrawl', { limit: 3, scrapeOptions: { formats: ['markdown'] } });
```
- Perk : 20k crédits gratuits avec email étudiant. Alexandria : https://alexandria.firecrawl.dev

## ElevenLabs
- Setup : `npx -y @elevenlabs/cli@latest onboard init` (ouvre le navigateur, met la clé dans `.env.local`)
- Skill agents : `npx skills add elevenlabs/skills --skill agents`
- Widget agent vocal :
```html
<elevenlabs-convai agent-id="agent-id"></elevenlabs-convai>
<script src="https://unpkg.com/@elevenlabs/convai-widget-embed" async type="text/javascript"></script>
```
- Crédits hackathon : Discord https://discord.com/invite/VnBvbbcdEC → #coupon-codes → Start Redemption → événement 'dev3pack' (seulement si accepté avant le 23 nov 17h UTC)

## x402 / pay.sh (paiements pour API et agents)
- x402 : protocole pour faire payer l'accès à une API sans compte ni abonnement, adapté aux agents IA. Docs : x402.gitbook.io/x402 · Faremeter (github.com/faremeter/faremeter) · PayAI (docs.payai.network/x402/servers/introduction) · Privy recipes · template `community/x402-template`
- pay.sh : `brew install pay` → `pay setup` → `pay curl <service-url> -d '{...}'` ; règlement en USDC/USDT sur Solana (~400 ms, à partir de ~0,001 $/appel). Côté fournisseur : pay-kit ou `pay server`.

## Templates Solana officiels (github.com/solana-foundation/templates)
| Template | Stack | Chemin |
|---|---|---|
| nextjs | Next.js, Tailwind, @solana/kit | kit/nextjs |
| nextjs-anchor | + programme vault Anchor | kit/nextjs-anchor |
| react-vite | React + Vite, @solana/react-hooks | kit/react-vite |
| react-vite-anchor | + programme vault Anchor | kit/react-vite-anchor |
| Phantom Embedded JS / Next.js / React Native | wallets embarqués Phantom | community/phantom-embedded-* |
| Supabase Auth | auth wallet via Supabase | community/supabase-auth |
| x402 Next.js | paiements x402 | community/x402-template |
Scaffold rapide : `npx create-solana-dapp@latest` (copie du repo dans `repos/create-solana-dapp/`).

## Solana Mobile (si jamais)
`npx solana-mobile@latest create` · templates.solanamobile.com · skills : `repos/solana-mobile-skills/`

## Skill Solana pour agents
`repos/solana-dev-skill/` (v2.8.0) : Anchor/Pinocchio, @solana/kit, tests Surfpool/LiteSVM, sécurité, déploiement devnet.
