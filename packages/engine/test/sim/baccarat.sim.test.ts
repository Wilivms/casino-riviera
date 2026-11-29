import { describe, expect, it } from "vitest";
import { bacc, rngFromInt } from "../helpers/engine.js";
import { testSupply } from "../helpers/shoes.js";

const FULL = process.env.SIM === "full";

describe("baccarat house edge through the table engine", () => {
  it("matches the exact 8-deck edges on every spot", () => {
    const coups = FULL ? 2_000_000 : 60_000;
    const supply = testSupply();
    const hooks: bacc.BcHooks = { provideShoe: supply.provideShoe, botBet: () => [100, 100, 100, 100, 100, 100, 100] };
    let st = bacc.createBcTable({ tableId: "bacc-sim", minBet: 100, botOnlyBetWindowMs: 0, botThinkMs: [0, 0], pace: 0 }, rngFromInt(3), 0);
    st = bacc.bcSeatParticipant(st, { peer: "bot:all", kind: "bot", name: "all", stack: 1e15, maxHands: null, botId: "all" }, 0).state;
    const won = new Array<number>(7).fill(0);
    const sq = new Array<number>(7).fill(0);
    let n = 0;
    let now = 0;
    while (n < coups) {
      now = Math.max(now + 1, st.nextAt, st.deadline ?? 0, st.botAt ?? 0);
      const r = bacc.bcDrainOutbox(bacc.bcAdvance(st, now, hooks, { frames: false }).state);
      st = r.state;
      for (const item of r.items) {
        if (item.type !== "round") continue;
        const res = item.round.summary.result as bacc.CoupResult;
        for (let k = 0; k < 7; k++) {
          const x = bacc.spotReturn(res, k, 1, false) - 1;
          won[k]! += x;
          sq[k]! += x * x;
        }
        n += 1;
      }
    }
    for (let k = 0; k < 7; k++) {
      const mean = won[k]! / n;
      const se = Math.sqrt((sq[k]! / n - mean * mean) / n);
      const expected = -bacc.EDGES[k]!;
      console.log(`[sim] bacc ${bacc.SPOTS[k]}: ${n} coups, edge ${(-mean * 100).toFixed(3)}% (exact ${(-expected * 100).toFixed(3)}%, se ${(se * 100).toFixed(3)}%)`);
      expect(Math.abs(mean - expected)).toBeLessThan(4 * se + 0.0005);
    }
  }, 1_800_000);
});
