import { describe, expect, it } from "vitest";
import { bacc, parseCardText, rngFromInt, type OutboxItem } from "./helpers/engine.js";
import { testSupply } from "./helpers/shoes.js";

const C = (...t: string[]) => t.map(parseCardText);

describe("baccarat rules", () => {
  it("follows the third-card tableau", () => {
    expect(bacc.bankerDraws(5, null)).toBe(true);
    expect(bacc.bankerDraws(6, null)).toBe(false);
    expect(bacc.bankerDraws(2, 9)).toBe(true);
    expect(bacc.bankerDraws(3, 8)).toBe(false);
    expect(bacc.bankerDraws(3, 9)).toBe(true);
    expect(bacc.bankerDraws(4, 1)).toBe(false);
    expect(bacc.bankerDraws(4, 2)).toBe(true);
    expect(bacc.bankerDraws(4, 7)).toBe(true);
    expect(bacc.bankerDraws(5, 3)).toBe(false);
    expect(bacc.bankerDraws(5, 4)).toBe(true);
    expect(bacc.bankerDraws(6, 5)).toBe(false);
    expect(bacc.bankerDraws(6, 6)).toBe(true);
    expect(bacc.bankerDraws(7, 6)).toBe(false);
    expect(bacc.playerDraws(5, 3)).toBe(true);
    expect(bacc.playerDraws(6, 3)).toBe(false);
    expect(bacc.playerDraws(3, 8)).toBe(false);
  });

  it("plays a full coup from a card stream", () => {
    const cards = C("2H", "3S", "2D", "KC", "5H", "9D");
    let i = 0;
    const { p, k, res } = bacc.playCoup(() => cards[i++]!);
    expect(p).toEqual(C("2H", "2D", "5H"));
    expect(k).toEqual(C("3S", "KC", "9D"));
    expect(res).toMatchObject({ w: "P", pt: 9, kt: 2 });
  });

  it("pays every spot correctly", () => {
    const res = (w: "P" | "B" | "T", pt: number, kt: number, extra: Partial<bacc.CoupResult> = {}): bacc.CoupResult => ({ w, pt, kt, pn: 0, kn: 0, pp: 0, bp: 0, ...extra });
    expect(bacc.spotReturn(res("P", 7, 3), 0, 100, false)).toBe(200);
    expect(bacc.spotReturn(res("B", 3, 7), 1, 100, false)).toBe(195);
    expect(bacc.spotReturn(res("B", 3, 6), 1, 100, true)).toBe(150);
    expect(bacc.spotReturn(res("B", 3, 7), 1, 100, true)).toBe(200);
    expect(bacc.spotReturn(res("T", 5, 5), 0, 100, false)).toBe(100);
    expect(bacc.spotReturn(res("T", 5, 5), 2, 100, false)).toBe(900);
    expect(bacc.spotReturn(res("P", 5, 4, { pp: 1 }), 3, 100, false)).toBe(1200);
    expect(bacc.spotReturn(res("P", 9, 0), 5, 100, false)).toBe(3100);
    expect(bacc.spotReturn(res("P", 8, 4), 5, 100, false)).toBe(200);
    expect(bacc.spotReturn(res("P", 5, 2), 5, 100, false)).toBe(0);
    expect(bacc.spotReturn(res("P", 8, 2, { pn: 1 }), 5, 100, false)).toBe(200);
    expect(bacc.spotReturn(res("T", 8, 8, { pn: 1, kn: 1 }), 6, 100, false)).toBe(100);
    expect(bacc.spotReturn(res("T", 6, 6), 6, 100, false)).toBe(0);
  });

  it("computes the exact 8-deck house edges", () => {
    const e = bacc.exactEdges(8, false);
    expect(e[0]).toBeCloseTo(0.012351, 5);
    expect(e[1]).toBeCloseTo(0.010579, 5);
    expect(e[2]).toBeCloseTo(0.143596, 5);
    expect(e[3]).toBeCloseTo(0.103614, 5);
    expect(e[5]).toBeCloseTo(0.0265, 3);
    expect(e[6]).toBeCloseTo(0.0937, 3);
    expect(bacc.exactEdges(8, true)[1]).toBeCloseTo(0.01458, 4);
  });
});

describe("baccarat roads", () => {
  const H = (s: string): bacc.HistEntry[] => [...s].map((w) => ({ w: w as "P" | "B" | "T", pt: 0, kt: 0, pp: 0, bp: 0, n: 0 }));
  it("builds the big road with ties on the last cell", () => {
    const cols = bacc.bigRoad(H("BBTPPPBT"));
    expect(cols.map((c) => c.map((x) => `${x.w}${x.ties}`))).toEqual([["B0", "B1"], ["P0", "P0", "P0"], ["B1"]]);
  });
  it("derives big eye boy, small road and cockroach pig", () => {
    const cols = bacc.bigRoad(H("BBPPPBPPB"));
    expect(bacc.derivedRoad(cols, 1)).toEqual(["red", "blue", "blue", "blue", "blue", "blue"]);
    expect(bacc.derivedRoad(bacc.bigRoad(H("BBPPBBPP")), 1)).toEqual(["red", "red", "red", "red", "red"]);
    const r = bacc.roads(H("BBPPPBPPBT"));
    expect(r.counts).toEqual({ banker: 4, player: 5, tie: 1 });
    expect(r.currentStreak).toEqual({ winner: "B", length: 1 });
  });
});

describe("baccarat table", () => {
  const hooks = (supply = testSupply()): bacc.BcHooks => ({ provideShoe: supply.provideShoe, botBet: () => [0, 2500, 0, 0, 0, 0, 0] });

  it("runs coups with several agents betting on the same coup", () => {
    let st = bacc.createBcTable({ tableId: "bacc-test" }, rngFromInt(1), 0);
    st = bacc.bcSeatParticipant(st, { peer: "bot:Le Prof", kind: "bot", name: "Le Prof", stack: 1e9, maxHands: null, botId: "prof" }, 0).state;
    st = bacc.bcSeatParticipant(st, { peer: "agent:a", kind: "agent", name: "a", stack: 100_000, maxHands: 3, botId: null }, 0).state;
    st = bacc.bcSeatParticipant(st, { peer: "agent:b", kind: "agent", name: "b", stack: 100_000, maxHands: 3, botId: null }, 0).state;
    const h = hooks();
    let now = 0;
    const out: OutboxItem[] = [];
    const tick = (ms: number, stop?: (s: bacc.BcState) => boolean) => {
      const end = now + ms;
      while (now < end) {
        now += 100;
        const r = bacc.bcDrainOutbox(bacc.bcAdvance(st, now, h).state);
        st = r.state;
        out.push(...r.items);
        if (stop?.(st)) return;
      }
    };
    for (let coup = 0; coup < 3; coup++) {
      tick(10_000, (s) => s.phase === "betting" && s.opened);
      st = bacc.bcAct(st, "agent:a", { a: "place", bets: [1000, 0, 0, 0, 0, 0, 0] }, now).state;
      expect(() => bacc.bcAct(st, "agent:b", { a: "place", bets: [0, 0, 60_000, 0, 0, 0, 0] }, now)).toThrow(/limit on Égalité is 500/);
      st = bacc.bcAct(st, "agent:b", { a: "place", bets: [0, 1000, 100, 0, 0, 0, 0] }, now).state;
      tick(30_000, (s) => s.phase === "done");
      expect(st.res).not.toBeNull();
      expect(st.seats[1]!.g).toEqual({ a: "Player", best: "Banker", ok: 1 });
      expect(st.seats[3]!.g?.ok).toBe(0);
    }
    tick(10_000, (s) => s.participants["agent:a"]?.status === "finished");
    const rounds = out.filter((o) => o.type === "round");
    expect(rounds).toHaveLength(3);
    for (const peer of ["agent:a", "agent:b"]) {
      const total = rounds.reduce((a, r) => a + (r.type === "round" ? r.round.deltas[peer] ?? 0 : 0), 0);
      expect(st.participants[peer]!.stack).toBe(100_000 + total);
    }
    expect(st.hist).toHaveLength(3);
  });

  it("hides cards that have not been squeezed yet", () => {
    let st = bacc.createBcTable({ tableId: "bacc-v" }, rngFromInt(2), 0);
    st = bacc.bcSeatParticipant(st, { peer: "bot:x", kind: "bot", name: "x", stack: 1e9, maxHands: null, botId: "x" }, 0).state;
    const h = hooks();
    let now = 0;
    let sawHidden = false;
    for (let i = 0; i < 400; i++) {
      now += 100;
      const r = bacc.bcAdvance(st, now, h);
      st = r.state;
      for (const f of r.frames) {
        expect(f.S.p.replace(/\?/g, "").length).toBe(Math.min(f.S.pr, f.S.p.length));
        if (f.S.p.includes("?")) sawHidden = true;
      }
    }
    expect(sawHidden).toBe(true);
  });
});
