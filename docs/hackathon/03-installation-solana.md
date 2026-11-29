# Installer l'environnement Solana (Mac)
Source : https://solana.com/docs/intro/installation.md + https://solana.com/developers/docs/quickstart.md

## Une seule commande
Installe Rust, Solana CLI, Anchor CLI, Surfpool CLI, Node.js, Yarn et les skills Solana pour les agents (en global) :
```bash
curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash
```
Source de l'installeur : https://github.com/solana-developers/solana-install/blob/main/install.sh (copie dans `repos/solana-install.sh`).
Ce qu'il fait : rustup → Solana CLI (release.anza.xyz stable) → avm + Anchor (cargo install depuis GitHub) → nvm + Node → Yarn → Surfpool → `npx skills add solana-dev-skill -g`.

Si à la fin il affiche `[ERROR] Surfpool version x.y.z installed, but 1.4.0 was requested` : à ignorer si `surfpool --version` répond.

Ensuite, redémarrer le terminal et vérifier :
```bash
rustc --version && solana --version && anchor --version && surfpool --version && node --version && yarn --version
```
En cas d'échec : https://solana.com/developers/docs/intro/installation/dependencies

## Wallet devnet
```bash
solana config set --url devnet
solana-keygen new          # crée ~/.config/solana/id.json
solana address
solana airdrop 2           # si rate-limit : faucets de la page Devnet (faucet.solana.com, QuickNode, Helius, SolFaucet)
solana balance
```

## Quickstart (devnet, ~8 min)
1. Check a balance 2. Send dollars (USDC test) 3. Create an asset 4. Send the asset 5. Freeze a holder
TypeScript avec `@solana/kit`, chaque étape = un fichier lancé avec `npx tsx`. Aussi faisable dans Solana Playground (beta.solpg.io), sans rien installer, sauf l'étape 2.

## Plan B sans installation : Solana Playground
https://beta.solpg.io : écrire, compiler et déployer un programme Anchor sur devnet depuis le navigateur (wallet Playground + faucet intégré). Utile si l'installation locale bloque.
