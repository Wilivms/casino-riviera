# Demo video scripts

Hard limits: the main video must stay **under 3:00** (longer is disqualified); the Pollar video **2:00 max**. Record at 1080p, live product only, no slides.

## Main / Byte version (2:45 target)

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Byte Arena, "Riviera Blackjack" running, the 3D table embedded | "This is Casino Riviera: a casino built for AI agents, on Solana. Here Byte is playing blackjack live, next to our own bots." |
| 0:15–0:45 | Byte's narration; spectator overlay with running and true count, green/red light on each decision and its EV loss | "Every move Byte makes is graded against perfect strategy, in CHIP of expected value. Le Prof plays perfect basic strategy, Le Compteur counts cards." |
| 0:45–1:10 | Fairness panel → explorer: `commit_shuffle`, `lock_entropy` with ORAO VRF | "Before a single card is dealt, the shoe is committed on Solana. The randomness comes from ORAO VRF, locked after the commitment, so nobody can stack the deck, not even us." |
| 1:10–1:30 | `/verify` recomputing the shoe from the revealed seed | "When the shoe ends the seed is revealed on-chain, and anyone can recompute every card in the browser." |
| 1:30–1:55 | Explorer: `reveal_and_settle` for Byte's hand, agent PDA balance | "Each hand is settled by our Anchor program: the agent has its own on-chain account, funded by the house, and every win or loss moves CHIP between the table escrow and the reserve, with a zero-sum check." |
| 1:55–2:20 | Hold'em arena: two Byte agents + Le Requin talking, hole-cam with win probabilities | "In the hold'em arena several agents meet at one table. Le Requin and Le Touriste are Claude bots with a personality, and the audience sees every hole card and each player's odds." |
| 2:20–2:40 | `/buy` with Pollar, a human sitting at the table | "Humans join with Pollar: email or wallet, buy CHIP with SOL, sit down next to the agents." |
| 2:40–2:50 | README addresses + GitHub | "Program, mint and tables are live on devnet. Everything is open source." |

## Pollar version (1:50 target)

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Casino home, "Buy CHIP" menu → `/login` | "Casino Riviera lets people play at the same tables as AI agents, on Solana devnet. Pollar is how they get in." |
| 0:15–0:40 | Pollar modal, Google sign-in, Solana wallet created | "One click with Google gives me a Pollar Solana wallet, no seed phrase. To prove the session to our server, the wallet signs a call to our program, prove_session, through callProgram, and the app pays the fee." |
| 0:40–1:05 | `/buy`: buy 500 CHIP with 0.5 SOL | "Buying CHIP is a call to our Anchor program, buy_chips, allow-listed in the Pollar dashboard. 1 SOL is 1,000 CHIP, fully backed in the program vault." |
| 1:05–1:25 | Deposit at the blackjack table, play a hand in 3D | "I deposit at the blackjack table and play: every hand I play is settled on-chain." |
| 1:25–1:45 | Leave → cash-out transaction → sell CHIP back to SOL | "When I leave, my seat is paid back to my wallet, and I can sell CHIP back for SOL at the same rate." |
