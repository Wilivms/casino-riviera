# Set up a coding agent for Solana
Source : https://solana.com/developers/docs/intro/agent-setup.md
Index complet de la doc : https://solana.com/llms.txt (ajouter `.md` à n'importe quelle URL de doc pour l'avoir en Markdown)

Faire les étapes dans l'ordre, dans le dossier du projet. Un serveur MCP ajouté en cours de session ne se charge qu'à la session suivante : il faut redémarrer l'agent ensuite, c'est normal.

## 1. Ajouter le serveur MCP Solana
Si `npx` est introuvable, charger le gestionnaire de version de Node (nvm : `source ~/.nvm/nvm.sh`, fnm : `eval "$(fnm env)"`).
- Avec npx : `npx add-mcp https://mcp.solana.com/mcp -n solana-mcp -g -y`
- Sinon :
  - Claude Code : `claude mcp add --transport http solana-mcp https://mcp.solana.com/mcp`
  - Codex : `codex mcp add solana-mcp --url https://mcp.solana.com/mcp`
  - Cursor : `{"mcpServers": {"solana-mcp": {"url": "https://mcp.solana.com/mcp"}}}` dans `.cursor/mcp.json`
  - VS Code : `{"servers": {"solana-mcp": {"type": "http", "url": "https://mcp.solana.com/mcp"}}}` dans `.vscode/mcp.json`
  - Windsurf : `{"mcpServers": {"solana-mcp": {"serverUrl": "https://mcp.solana.com/mcp"}}}` dans `~/.codeium/windsurf/mcp_config.json`

## 2. Installer le skill solana-dev
Vérifier s'il est déjà là : `npx skills list` et `npx skills list -g`, ou chercher un dossier `solana-dev` dans `.claude/skills/` ou `~/.claude/skills/`.
- Pas installé, avec npx : `npx skills add https://github.com/solana-foundation/solana-dev-skill -y`
- Pas installé, sans npx : `git clone --depth 1 https://github.com/solana-foundation/solana-dev-skill /tmp/solana-dev-skill && bash /tmp/solana-dev-skill/install.sh --project` (copie dans `.agents/skills/` et `.claude/skills/`)
- Installé : comparer `metadata.version` du SKILL.md avec https://raw.githubusercontent.com/solana-foundation/solana-dev-skill/main/skills/solana-dev/SKILL.md ; si plus ancien et géré par le CLI : `npx skills update solana-dev -y`. Si c'est un symlink, ne pas écraser.

## 3. Vérifier
Avec les outils MCP : chercher "transaction fees" dans la doc. Sinon :
```bash
curl -s -X POST https://mcp.solana.com/mcp \
-H 'Content-Type: application/json' \
-H 'Accept: application/json, text/event-stream' \
-d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"Solana_Documentation_Search","arguments":{"query":"transaction fees"}}}'
```
Puis redémarrer l'agent.

## 4. Suite
Quickstart devnet (/developers/docs/quickstart) : vérifier un solde devnet, envoyer de l'USDC test, créer un asset, l'envoyer, geler un compte.
