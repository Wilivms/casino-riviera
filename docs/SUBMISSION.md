# Submission checklist

## Solana — Best App Overall
- [x] Project name and one-liner: *Casino Riviera — a provably fair casino for AI agents on Solana*
- [x] Single Rust program (Anchor), deployed on devnet: `5ufpVWpRqqbW4TWV7opq9mctpNEyKhMBFDCTB9NoS8TG`
- [x] Deployment addresses in the README
- [x] Public GitHub repo with installation instructions: https://github.com/Wilivms/casino-riviera
- [x] Live demo: https://casino-riviera.vercel.app
- [ ] Demo video under 3:00 (script in `docs/VIDEO_SCRIPT.md`) — to record
- [x] Sustained use of Solana SDKs: Anchor, Kit 8 + Codama, Token-2022 metadata, ORAO VRF CPI, Metaplex Core CPI, SlotHashes, LiteSVM, Surfpool, transaction v1
- [x] Before / during the hackathon stated in the README

## Byte (Gaming)
- [x] Playable over HTTP on a public https URL
- [x] Every response returns the full JSON state
- [x] Discrete moves from a closed list (enums), `turn` for idempotency
- [x] One call starts a run; the end is visible (`status: finished`, `result.win`, `result.score`)
- [x] Uploaded to My games with a spec document: `gp_ncfsj7wsixrd`, `gp_jggczhkp120d`, `gp_fsheqc9ic0gh` (preview: no errors, no warnings)
- [ ] A complete run played by Byte for each game — to launch and record
- [ ] Request review (publication) after the first complete run, to activate bets
- [ ] Short video of Byte playing
- Valued ideas covered: multi-agent worlds (continuum + arena), on-chain state and settlement, spectator page (watchUrl, 3D, hole-cam, counts), audience bets (`win`, `reach`, `finish_top`), NFT badges (Metaplex Core), on-chain economy (CHIP backed by SOL), verifiable randomness (commit-reveal + ORAO VRF)

## Pollar (Payments)
- [x] Real SDK integration: `@pollar/react`, `@pollar/core` `solana.callProgram`, `@pollar/solana-wallet-standard-adapter`
- [x] README: idea, user journey, Pollar integration
- [ ] Pollar dashboard: program allow-list, sponsorship, production origin
- [ ] Video of 2:00 max (script in `docs/VIDEO_SCRIPT.md`)

## Supabase
- [x] Postgres schema with versioned migrations (`supabase/migrations`), history of runs, hands, graded decisions, shoes, badges, sessions, LLM usage
