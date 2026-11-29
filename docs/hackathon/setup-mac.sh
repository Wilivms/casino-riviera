#!/usr/bin/env bash
set -e

PROJECT_DIR="${1:-$HOME/Desktop/byte-game}"
mkdir -p "$PROJECT_DIR"
cd "$PROJECT_DIR"

echo "== 1/5 Toolchain Solana (Rust, Solana CLI, Anchor, Surfpool, Node, Yarn) =="
if ! command -v anchor >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash
  export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
fi

[ -s "$HOME/.nvm/nvm.sh" ] && source "$HOME/.nvm/nvm.sh"

echo "== 2/5 Serveur MCP Solana =="
npx -y add-mcp https://mcp.solana.com/mcp -n solana-mcp -g -y || claude mcp add --transport http solana-mcp https://mcp.solana.com/mcp || true
mkdir -p .cursor
[ -f .cursor/mcp.json ] || echo '{"mcpServers": {"solana-mcp": {"url": "https://mcp.solana.com/mcp"}}}' > .cursor/mcp.json

echo "== 3/5 Skills agents (Solana + Pollar) =="
npx -y skills add https://github.com/solana-foundation/solana-dev-skill -y || {
  git clone --depth 1 https://github.com/solana-foundation/solana-dev-skill /tmp/solana-dev-skill
  bash /tmp/solana-dev-skill/install.sh --project
}
rm -rf /tmp/pollar && git clone --depth 1 https://github.com/pollar-xyz/pollar /tmp/pollar
mkdir -p .claude/skills
cp -R /tmp/pollar/skills/* .claude/skills/

echo "== 4/5 Wallet devnet =="
solana config set --url devnet
[ -f "$HOME/.config/solana/id.json" ] || solana-keygen new --no-bip39-passphrase -s
solana address
solana airdrop 2 || echo "Airdrop refusé : utilise faucet.solana.com avec l'adresse ci-dessus"
solana balance

echo "== 5/5 Vérification =="
rustc --version; solana --version; anchor --version; node --version
curl -s -X POST https://mcp.solana.com/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"Solana_Documentation_Search","arguments":{"query":"transaction fees"}}}' | head -c 300; echo

echo "OK. Redémarre Claude Code / Cursor pour charger le MCP Solana."
