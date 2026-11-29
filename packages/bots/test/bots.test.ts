import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { bacc, bj, parseCardText, poker, rngFromInt, type DecisionRecord, type OutboxItem } from "@riviera/engine";
import {
  baccBotHooks,
  BACC_PERSONAS,
  bjBotHooks,
  BJ_PERSONAS,
  gradeDecision,
  illustrious18,
  llmPokerDecision,
  MemoryBudget,
  POKER_PERSONAS,
  rulePokerDecision,
  summarize,
} from "../src/index.js";
import { testSupply } from "./shoes.js";

const C = (...t: string[]) => t.map(parseCardText);

describe("blackjack bots", () => {
  it("play a full table of personas, and the martingale doubles after a loss", () => {
    const supply = testSupply();
    const hooks: bj.BjHooks = { ...bjBotHooks, provideShoe: supply.provideShoe };
    let st = bj.createBjTable({ tableId: "bj-bots", pace: 0, botThinkMs: [0, 0], botOnlyBetWindowMs: 0 }, "fast", rngFromInt(1), 0);
    for (const p of BJ_PERSONAS) st = bj.seatParticipant(st, { peer: p.peer, kind: "bot", name: p.name, stack: 1_000_000, maxHands: null, botId: p.id }, 0, p.seat).state;
    const out: OutboxItem[] = [];
    let now = 0;
    while (out.filter((o) => o.type === "round").length < 300) {
      now = Math.max(now + 1, st.nextAt, st.deadline ?? 0, st.botAt ?? 0);
      const r = bj.bjDrainOutbox(bj.bjAdvance(st, now, hooks, { frames: false }).state);
      st = r.state;
      out.push(...r.items);
    }
    const rounds = out.flatMap((o) => (o.type === "round" ? [o.round] : []));
    const bets = rounds.map((r) => (r.summary.seats as { peer: string; bets: number[] }[]).find((s) => s.peer === "bot:Le Martingale")?.bets[0] ?? 0);
    expect(bets.some((b) => b === 2000)).toBe(true);
    expect(Math.max(...bets)).toBeLessThanOrEqual(64_000);
    const counter = rounds.map((r) => (r.summary.seats as { peer: string; bets: number[] }[]).find((s) => s.peer === "bot:Le Compteur")?.bets[0] ?? 0);
    expect(new Set(counter).size).toBeGreaterThan(1);
    const graded = out.flatMap((o) => (o.type === "decision" ? [gradeDecision(o.decision)] : [])).filter((g) => g !== null);
    const prof = summarize(graded.filter((g) => g.peer === "bot:Le Prof"));
    const flambeur = summarize(graded.filter((g) => g.peer === "bot:Le Flambeur"));
    expect(prof.score).toBeGreaterThan(flambeur.score);
    expect(flambeur.evLossCents).toBeGreaterThan(prof.evLossCents);
  });

  it("applies Illustrious 18 deviations", () => {
    const legal = { dbl: true, split: true, sur: true };
    expect(illustrious18(C("10S", "6H"), parseCardText("KD"), 1, legal)).toBe("stand");
    expect(illustrious18(C("10S", "6H"), parseCardText("KD"), -1, legal)).toBe("sur");
    expect(illustrious18(C("10S", "2H"), parseCardText("3D"), 2.5, legal)).toBe("stand");
    expect(illustrious18(C("KS", "QH"), parseCardText("6D"), 4.2, legal)).toBe("split");
    expect(illustrious18(C("7S", "4H"), parseCardText("AD"), 1, legal)).toBe("dbl");
    expect(illustrious18(C("7S", "4H"), parseCardText("AD"), 0, legal)).toBeNull();
  });
});

describe("baccarat bots", () => {
  it("bet according to their personality", () => {
    const supply = testSupply();
    const hooks: bacc.BcHooks = { ...baccBotHooks, provideShoe: supply.provideShoe };
    let st = bacc.createBcTable({ tableId: "bc-bots", pace: 0, botThinkMs: [0, 0], botOnlyBetWindowMs: 0 }, rngFromInt(2), 0);
    for (const p of BACC_PERSONAS) st = bacc.bcSeatParticipant(st, { peer: p.peer, kind: "bot", name: p.name, stack: 1_000_000, maxHands: null, botId: p.id }, 0, p.seat).state;
    const out: OutboxItem[] = [];
    let now = 0;
    while (out.filter((o) => o.type === "round").length < 80) {
      now = Math.max(now + 1, st.nextAt, st.deadline ?? 0, st.botAt ?? 0);
      const r = bacc.bcDrainOutbox(bacc.bcAdvance(st, now, hooks, { frames: false }).state);
      st = r.state;
      out.push(...r.items);
    }
    const grades = out.flatMap((o) => (o.type === "decision" ? [gradeDecision(o.decision)!] : []));
    expect(summarize(grades.filter((g) => g.peer === "bot:Le Prof")).score).toBe(100);
    expect(summarize(grades.filter((g) => g.peer === "bot:La Superstitieuse")).evLossCents).toBeGreaterThan(0);
  });
});

describe("poker bots", () => {
  const ctxFor = (st: poker.PkState): poker.PkBotContext => ({
    seat: 0,
    peer: "bot:Le Requin",
    hole: [parseCardText("AS"), parseCardText("AH")],
    board: [],
    toCall: 200,
    pot: 300,
    minRaiseTo: 400,
    maxRaiseTo: 40_000,
    stack: 39_800,
    opponents: 1,
    position: 1,
    phase: "pre",
    key: `${st.hand}:pre:0`,
  });

  it("rule bots return legal-looking actions and are deterministic", () => {
    const st = poker.createPkTable({ tableId: "pk-b" }, rngFromInt(3), 0);
    const a = rulePokerDecision(st, ctxFor(st));
    expect(a).toEqual(rulePokerDecision(st, ctxFor(st)));
    expect(["raise", "allin", "call"]).toContain(a.a);
  });

  const usage = { inputTokens: { total: 180, noCache: 180, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 25, text: 25, reasoning: undefined } };
  const model = (text: string) =>
    new MockLanguageModelV4({
      doGenerate: async () => ({ content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] }),
    });

  it("only calls the LLM when someone is watching or playing, and respects the daily cap", async () => {
    const st = poker.createPkTable({ tableId: "pk-l" }, rngFromInt(4), 0);
    const budget = new MemoryBudget(300);
    const base = { model: model('{"action":"raise","raiseTo":12,"say":"I raise."}'), maxOutputTokens: 120, timeoutMs: 4500, budget, now: Date.UTC(2026, 10, 29) };
    expect(await llmPokerDecision(st, ctxFor(st), { ...base, gate: { humansSeated: false, byteRunActive: false, spectators: 0 } })).toBeNull();
    const r = await llmPokerDecision(st, ctxFor(st), { ...base, gate: { humansSeated: false, byteRunActive: true, spectators: 0 } });
    expect(r).toEqual({ action: { a: "raise", to: 1200 }, say: "I raise.", inputTokens: 180, outputTokens: 25 });
    expect(await budget.remaining("2026-11-29")).toBe(95);
    await llmPokerDecision(st, ctxFor(st), { ...base, gate: { humansSeated: true, byteRunActive: false, spectators: 0 } });
    expect(await llmPokerDecision(st, ctxFor(st), { ...base, gate: { humansSeated: true, byteRunActive: false, spectators: 3 } })).toBeNull();
  });

  it("falls back to null on malformed output and ignores non-LLM personas", async () => {
    const st = poker.createPkTable({ tableId: "pk-m" }, rngFromInt(5), 0);
    const gate = { humansSeated: true, byteRunActive: false, spectators: 0 };
    const budget = new MemoryBudget(10_000);
    expect(await llmPokerDecision(st, ctxFor(st), { model: model("not json"), maxOutputTokens: 120, timeoutMs: 4500, budget, gate, now: 0 })).toBeNull();
    const roc = { ...ctxFor(st), peer: POKER_PERSONAS[0]!.peer };
    expect(await llmPokerDecision(st, roc, { model: model('{"action":"fold"}'), maxOutputTokens: 120, timeoutMs: 4500, budget, gate, now: 0 })).toBeNull();
  });
});

describe("grader", () => {
  const d = (game: DecisionRecord["game"], phase: string, action: string, context: Record<string, unknown>): DecisionRecord => ({ game, round: 1, peer: "agent:x", phase, action, context, at: 0 });
  it("grades blackjack by EV loss in CHIP", () => {
    const bad = gradeDecision(d("bj", "play", "stand", { cards: C("10S", "6H"), upcard: parseCardText("10D"), bet: 1000, mode: "fast", handsAtSeat: 1 }))!;
    expect(bad.ok).toBe(false);
    expect(bad.best).toBe("sur");
    expect(bad.evLossCents).toBeGreaterThan(30);
    const good = gradeDecision(d("bj", "play", "split", { cards: C("8S", "8H"), upcard: parseCardText("6D"), bet: 1000, mode: "fast", handsAtSeat: 1 }))!;
    expect(good.ok).toBe(true);
    expect(gradeDecision(d("bj", "ins", "ins", { cards: C("10S", "6H"), upcard: parseCardText("AD"), bet: 1000, tc: 0 }))!.ok).toBe(false);
    expect(gradeDecision(d("bj", "ins", "ins", { cards: C("10S", "6H"), upcard: parseCardText("AD"), bet: 1000, tc: 5 }))!.ok).toBe(true);
  });
  it("grades poker against equity and pot odds", () => {
    expect(gradeDecision(d("poker", "flop", "fold", { toCall: 100, pot: 1000, equityVsRandom: 0.4 }))!.ok).toBe(false);
    expect(gradeDecision(d("poker", "flop", "call", { toCall: 1000, pot: 500, equityVsRandom: 0.1 }))!.ok).toBe(false);
    expect(gradeDecision(d("poker", "flop", "call", { toCall: 100, pot: 1000, equityVsRandom: 0.3 }))!.ok).toBe(true);
  });
  it("grades baccarat side bets as EV losses", () => {
    expect(gradeDecision(d("bacc", "bet", "bets", { bets: [0, 1000, 0, 0, 0, 0, 0], nc: 0 }))!.ok).toBe(true);
    const tie = gradeDecision(d("bacc", "bet", "bets", { bets: [0, 0, 1000, 0, 0, 0, 0], nc: 0 }))!;
    expect(tie.ok).toBe(false);
    expect(tie.evLossCents).toBeGreaterThan(100);
  });
});
