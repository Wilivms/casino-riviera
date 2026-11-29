import { describe, expect, it } from "vitest";
import { bj, rngFromInt } from "../helpers/engine.js";
import { testSupply } from "../helpers/shoes.js";

const FULL = process.env.SIM === "full";

function simulate(mode: bj.BjMode, rounds: number): { edge: number; se: number; hands: number } {
  const supply = testSupply();
  const hooks: bj.BjHooks = {
    provideShoe: supply.provideShoe,
    botBet: () => [100, 0, 0],
    botPlay: (st, _p, seat, hand) => {
      const s = st.seats[seat]!;
      const h = s.h[hand]!;
      return bj.basicStrategy(h.c, st.dealer[0]!, bj.legalOf(s, h));
    },
    botInsurance: () => "noins",
  };
  let st = bj.createBjTable(
    { tableId: `sim-${mode}`, minBet: 100, botOnlyBetWindowMs: 0, botThinkMs: [0, 0], pace: 0 },
    mode,
    rngFromInt(7),
    0,
  );
  for (let i = 0; i < 5; i++) {
    st = bj.seatParticipant(st, { peer: `bot:${i}`, kind: "bot", name: `b${i}`, stack: 1e12, maxHands: null, botId: "basic" }, 0).state;
  }
  let now = 0;
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  let hands = 0;
  while (n < rounds) {
    now = Math.max(now + 1, st.nextAt, st.deadline ?? 0, st.botAt ?? 0);
    const out = bj.bjAdvance(st, now, hooks, { frames: false });
    const d = bj.bjDrainOutbox(out.state);
    st = d.state;
    for (const item of d.items) {
      if (item.type !== "round") continue;
      const total = Object.values(item.round.deltas).reduce((a, b) => a + b, 0) / 100;
      sum += total;
      sumSq += total * total;
      hands += Object.keys(item.round.deltas).length;
      n += 1;
    }
  }
  const mean = sum / n;
  const variance = sumSq / n - mean * mean;
  return { edge: -sum / hands, se: Math.sqrt(variance / n) / 5, hands };
}

describe("blackjack house edge (basic strategy, 6 decks, flat bets)", () => {
  for (const mode of ["fast", "real"] as const) {
    it(`${mode} mode matches the EV calculator`, () => {
      const rounds = FULL ? 1_000_000 : 30_000;
      const { edge, se, hands } = simulate(mode, rounds);
      const expected = -bj.roundExpectation(mode);
      const tolerance = 3 * se + 0.001;
      console.log(`[sim] bj ${mode}: ${hands} hands, edge ${(edge * 100).toFixed(3)}% (calc ${(expected * 100).toFixed(3)}%, ±${(tolerance * 100).toFixed(3)}%)`);
      expect(Math.abs(edge - expected)).toBeLessThan(tolerance);
    }, 1_800_000);
  }
});
