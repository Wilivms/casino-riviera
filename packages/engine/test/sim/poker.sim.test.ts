import { shuffleShoe } from "@riviera/fair";
import { describe, expect, it } from "vitest";
import { poker, rngFromInt } from "../helpers/engine.js";
import { seedFor, testSupply } from "../helpers/shoes.js";

const FULL = process.env.SIM === "full";
const SEVEN_CARD = [0.174119, 0.438225, 0.235163, 0.048299, 0.046194, 0.030255, 0.025961, 0.001681, 0.000311];

describe("poker", () => {
  it("deals 7-card hands from the fair shuffle with the theoretical category frequencies", () => {
    const n = FULL ? 2_000_000 : 100_000;
    const counts = new Array<number>(9).fill(0);
    const seed = seedFor("pk-sim", 1);
    for (let i = 0; i < n; i++) {
      const deck = shuffleShoe({ serverSeed: seed, publicSeed: "cd".repeat(32), nonce: i, decks: 1 });
      counts[poker.categoryOf(poker.evaluate(deck.slice(0, 7)))]! += 1;
    }
    counts.forEach((c, k) => {
      const p = SEVEN_CARD[k]!;
      const se = Math.sqrt((p * (1 - p)) / n);
      console.log(`[sim] poker ${poker.CATEGORY_NAMES[k]}: ${((c / n) * 100).toFixed(3)}% (theory ${(p * 100).toFixed(3)}%)`);
      expect(Math.abs(c / n - p)).toBeLessThan(5 * se + 1e-5);
    });
  }, 1_800_000);

  it("keeps every hand zero-sum with the rake going to the house", () => {
    const hands = FULL ? 20_000 : 800;
    const supply = testSupply();
    const decide = (_st: poker.PkState, c: poker.PkBotContext): poker.PkAction => {
      const pot = c.pot + c.toCall;
      if (c.toCall === 0) return c.hole[0] % 13 === c.hole[1] % 13 ? { a: "raise", to: c.minRaiseTo } : { a: "check" };
      return c.toCall <= pot / 3 ? { a: "call" } : { a: "fold" };
    };
    const h: poker.PkHooks = { provideShoe: supply.provideShoe, botDecide: decide, botFallback: decide };
    let st = poker.createPkTable({ tableId: "pk-sim", pace: 0, botThinkMs: [0, 0], equityIters: 50 }, rngFromInt(1), 0);
    for (let i = 0; i < 6; i++) st = poker.pkSit(st, { peer: `bot:${i}`, kind: "bot", name: `b${i}`, stack: 1e12, maxHands: null, botId: "sim" }, 10_000_000, 0).state;
    let now = 0;
    let done = 0;
    let rake = 0;
    let flopped = 0;
    while (done < hands) {
      now = Math.max(now + 1, st.nextAt, st.botAt ?? 0, st.cdAt ?? 0);
      const r = poker.pkDrainOutbox(poker.pkAdvance(st, now, h, { frames: false }).state);
      st = r.state;
      for (const o of r.items) {
        if (o.type !== "round") continue;
        const sum = Object.values(o.round.deltas).reduce((a, b) => a + b, 0);
        expect(sum + o.round.rake).toBe(0);
        rake += o.round.rake;
        if ((o.round.summary.board as number[]).length) flopped += 1;
        else expect(o.round.rake).toBe(0);
        done += 1;
      }
    }
    const chips = st.seats.reduce((a, s) => a + s.stack + s.bet, 0) + st.pot;
    expect(chips + rake).toBe(6 * 10_000_000);
    console.log(`[sim] poker table: ${done} hands, ${flopped} saw a flop, rake ${rake / 100} CHIP`);
    expect(rake).toBeGreaterThan(0);
  }, 1_800_000);
});
