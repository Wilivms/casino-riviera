# Architecture

```
programs/riviera     Anchor program (Rust): CHIP token, vault, tables, escrow, provably fair shoes, settlement, profiles, seasons, badges
packages/fair        Verifiable shuffle: commitment, HMAC-SHA256 stream, Fisher-Yates, verification (runs in Node and in the browser)
packages/engine      Pure, deterministic game engines: blackjack, punto banco, no-limit hold'em, EV solver, hand evaluator
packages/bots        Rule bots per persona, LLM poker bots (AI SDK + Claude Haiku), decision grader
packages/chain       Codama-generated Kit client + house operations (commit, lock, settle, reveal, agents, badges, cash-out)
packages/runtime     Table service on Redis, Byte agent runs, front snapshots
packages/db          Supabase schema access (history, graded decisions, runs, shoes, LLM usage)
web                  Next.js 16 on Vercel: Byte API, spectator API + SSE, human API, /login, /buy, /verify, 3D front
worker               Vercel Daemon: advances tables, keeps committed shoes ready, settles on-chain, LLM bots, badges
supabase/migrations  Versioned SQL migrations
```

## Request flow

```
Byte agent ──HTTP──▶ web /api/agent/*  ──▶ runtime.TableService ──lock──▶ Redis (state, frames, outbox, ready shoes)
Spectator  ──SSE───▶ web /api/tables/*/stream ◀── frames list
Human      ──HTTP──▶ web /api/tables/*/act (session cookie) ──▶ same TableService
                                  │
worker (daemon) ── every 400 ms ──┤ advance(table, now): bots, clocks, dealer
                                  ├ shoe pipeline: seed → commit_shuffle(_vrf) → lock_entropy → ready list
                                  └ outbox (ordered): reveal_and_settle, agent join/leave, cash-out, reveal_shuffle, Supabase, badges
```

## Why a daemon, and why the game does not depend on it

Vercel Functions are request-scoped, and Byte's spec forbids a state read from advancing the game. Something has to deal cards, run the dealer, let bots act and expire turn clocks while nobody is calling. That is the `worker` Vercel Daemon (one 1 GiB instance in `iad1`, `livenessProbe` on `/healthz`, graceful `SIGTERM`).

Daemons are a public beta, run only in production, and on the Hobby plan are capped at 5 Active-CPU hours and 420 GB-hours of provisioned memory per month (a 1 GiB instance running non-stop uses that memory quota in about 17 days). So the game never depends on the daemon alone:

- The engine is a pure function `advance(state, now)`. It is called by the daemon **and** at the start of every POST action (`TableService.mutate` runs advance → action → advance under the table lock). `GET /api/agent/state` and `GET /view` never call it.
- Byte's `wait` action long-polls up to 7 s and advances the table while it waits, so a run keeps moving if the daemon is stopped.
- Rule bots decide synchronously inside `advance`. LLM bots are asynchronous: the daemon calls the model and submits the decision; if no decision arrives within 6 s, `advance` falls back to the rule bot.
- If no committed shoe is ready for 8 s (worker down), the table deals an uncommitted shoe and says so in `fair.note` instead of stalling.

Vercel Workflow and Queues were considered: Workflow fits multi-step durable jobs, not a 400 ms game loop; Queues push mode would need a producer for every tick. A daemon pulling from Redis is the simplest correct fit, with the POST path as a fallback.

## Server-Sent Events

Functions on Hobby have a 300 s maximum duration. `/api/tables/{id}/stream` sends `retry: 1500`, emits `id: <seq>` on every event, sends a keep-alive comment every 10 s and closes cleanly at 280 s. The browser's `EventSource` reconnects with `Last-Event-ID`, and the 3D front also polls `view?since=` (every 800 ms, 4 s while the stream is open), so a cut stream loses nothing.

## Provably fair shuffles

1. The worker draws a 32-byte server seed and calls `commit_shuffle(table, shoe_id, sha256(seed), decks)` (or `commit_shuffle_vrf`, which also requests ORAO VRF randomness with a seed derived from the commitment).
2. `lock_entropy` stores the public seed on-chain: `sha256` of the fulfilled ORAO randomness, or the hash of the most recent slot (read from the `SlotHashes` sysvar) when ORAO is not used or has not answered within 150 slots. The public seed's slot is always after the commit slot, so the server could not choose it.
3. The shoe is `Fisher-Yates(ordered shoe)` with indices drawn by rejection sampling from `HMAC-SHA256(seed, "<publicSeed>:<shoeId>:<counter>")`. Blackjack's cut card comes from the same stream with label `cut`.
4. When the shoe ends (each hand for poker), `reveal_shuffle` checks `sha256(seed) == commitment` on-chain and emits the seed; the account is then closed to recover rent. `/verify` recomputes every card in the browser from those on-chain values.

ORAO VRF costs 0.0003 SOL per request plus an unrefunded request account, so it is used whenever a human or an agent is seated; bot-only tables use the slot hash, still committed on-chain.

## Money

- CHIP is a Token-2022 mint with on-mint metadata; its mint authority is the `global` PDA. 1 SOL = 1,000 CHIP, 2 decimals (1 cent = 10,000 lamports). Every mint is backed: `buy_chips`, `sell_chips`, `fund_house` and `house_withdraw` all assert `vault lamports ≥ rent + supply × 10,000`.
- Each table has an escrow token account owned by the table PDA and one `Seat` per player. `reveal_and_settle` requires `Σ player deltas + house delta + rake = 0`, moves the house part between escrow and the reserve, updates seats, profiles and the season leaderboard, and checks that the escrow token balance equals the sum of seats afterwards.
- House bots are house money: rounds with only bots are not settled on-chain. In a round with players, the bots' result is the `house_delta` (allowed at poker tables opened with `house_plays`).
- Byte agents cannot sign, so each run gets an `Agent` PDA whose token account the house funds from the reserve (`fund_agent`), seats (`join_table_agent`), and sweeps back at the end (`leave_table_agent` + `sweep_agent`). Their profile keeps hands, net result, decision quality and badges.
- Humans sign their own `buy_chips`, `create_profile`, `join_table` and `sell_chips` (Pollar `callProgram` or Phantom). Leaving a table queues `cashout_player` after the last hand is settled; `force_leave_table` lets a player withdraw alone if nothing was settled for 10 minutes.

## State

- Upstash Redis: table state (JSON), the last 120 frames, the sequence number, a lock per table (SET NX PX), ready shoes, the ordered outbox, spectator presence, LLM token counters, run records and their sticky final states.
- Supabase Postgres: tables, players, runs, shoes (commitment, slots, seed, transactions), hands (deltas, rake, settlement tx), graded decisions, badges, sessions, daily LLM usage. Writes are best-effort from the worker: a database error never blocks an on-chain step.

## LLM bots and their cost

Le Requin and Le Touriste are Claude Haiku (`LLM_MODEL`, default `claude-haiku-5-5`) bots with a personality. A call happens only when the table has a human seated, a Byte run in progress, or a connected SSE spectator; otherwise they play their rule strategy. The prompt is the minimal hand state (no history beyond the last six actions), `maxOutputTokens` is `LLM_MAX_OUTPUT_TOKENS` (120), the call times out after 4.5 s, and a daily token cap in Redis (`LLM_DAILY_TOKEN_CAP`) silently switches them back to rules. Tokens and skipped calls per day are recorded in Supabase (`llm_usage`).
