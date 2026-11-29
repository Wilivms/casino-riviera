import { describe, expect, it } from "vitest";
import { parseCardText, poker, rngFromInt, type OutboxItem } from "./helpers/engine.js";
import { testSupply } from "./helpers/shoes.js";

type St = poker.PkState;

function ruleBot(st: St, ctx: poker.PkBotContext): poker.PkAction {
  const eq = ctx.board.length === 0 ? 0.5 : 0.5;
  if (ctx.toCall === 0) return st.hand % 3 === 0 ? { a: "raise", to: ctx.minRaiseTo } : { a: "check" };
  return eq > ctx.toCall / (ctx.pot + ctx.toCall) ? { a: "call" } : { a: "fold" };
}

function hooks(opts: { llm?: boolean } = {}): poker.PkHooks {
  const supply = testSupply();
  return {
    provideShoe: supply.provideShoe,
    botDecide: (st, ctx) => (opts.llm && ctx.peer.includes("llm") ? null : ruleBot(st, ctx)),
    botFallback: (st, ctx) => ruleBot(st, ctx),
  };
}

const sitter = (peer: string, kind: "bot" | "agent" | "human", stack: number, maxHands: number | null = null) => ({
  peer,
  kind,
  name: peer,
  stack,
  maxHands,
  botId: kind === "bot" ? peer : null,
});

interface Run {
  st: St;
  now: number;
  out: OutboxItem[];
  frames: poker.PkView[];
}

function run(r: Run, h: poker.PkHooks, ms: number, stop?: (s: St) => boolean, step = 100): void {
  const end = r.now + ms;
  while (r.now < end) {
    r.now += step;
    const res = poker.pkAdvance(r.st, r.now, h);
    r.frames.push(...res.frames.map((f) => f.S));
    const d = poker.pkDrainOutbox(res.state);
    r.st = d.state;
    r.out.push(...d.items);
    if (stop?.(r.st)) return;
  }
}

function totalChips(r: Run, initial: number): void {
  const onTable = r.st.seats.reduce((a, s) => a + s.stack + s.bet, 0) + r.st.pot;
  const cashed = r.out.reduce((a, o) => a + (o.type === "cashout" ? o.cashout.amount : 0), 0);
  const rake = r.out.reduce((a, o) => a + (o.type === "round" ? o.round.rake : 0), 0);
  expect(onTable + rake + cashed).toBe(initial);
}

describe("poker table", () => {
  it("plays bot hands with blinds, rake and money conservation", () => {
    let st = poker.createPkTable({ tableId: "pk-test" }, rngFromInt(3), 0);
    for (const b of ["bot:Le Roc", "bot:Le Requin", "bot:Le Touriste", "bot:La Calculatrice"]) st = poker.pkSit(st, sitter(b, "bot", 1_000_000), 40_000, 0).state;
    const r: Run = { st, now: 0, out: [], frames: [] };
    run(r, hooks(), 900_000);
    const rounds = r.out.filter((o) => o.type === "round");
    expect(rounds.length).toBeGreaterThan(10);
    for (const o of rounds) {
      if (o.type !== "round") continue;
      const sum = Object.values(o.round.deltas).reduce((a, b) => a + b, 0);
      expect(sum + o.round.rake).toBe(0);
      expect(o.round.rake).toBeLessThanOrEqual(600);
      if ((o.round.summary.board as number[]).length === 0) expect(o.round.rake).toBe(0);
    }
    totalChips(r, 160_000);
    for (const f of r.frames) {
      expect(f.seats).toHaveLength(6);
      expect(["idle", "pre", "flop", "turn", "river", "show"]).toContain(f.phase);
      if (f.phase !== "idle") for (const s of f.seats) if (s.st === "in") expect(s.hole?.length).toBe(2);
    }
  });

  it("hides hole cards from spectators while a human is seated, and shows them at showdown", () => {
    let st = poker.createPkTable({ tableId: "pk-h" }, rngFromInt(4), 0);
    st = poker.pkSit(st, sitter("bot:Le Roc", "bot", 1e6), 40_000, 0).state;
    st = poker.pkSit(st, sitter("human:w", "human", 50_000), 40_000, 0).state;
    const r: Run = { st, now: 0, out: [], frames: [] };
    run(r, hooks(), 60_000, (s) => s.turn >= 0 && s.seats[s.turn]!.o === "human:w");
    expect(poker.humansSeated(r.st)).toBe(true);
    for (const f of r.frames) for (const s of f.seats) expect(s.hole).toBeUndefined();
    expect(poker.holeOf(r.st, "human:w")).toHaveLength(2);
    const me = poker.seatIndexOf(r.st, "human:w");
    expect(() => poker.pkAct(r.st, "bot:Le Roc", { a: "call" }, r.now)).toThrow(/not your turn/);
    const lg = poker.legalActions(r.st, me);
    expect(() => poker.pkAct(r.st, "human:w", { a: "raise", to: lg.minRaiseTo - 100 }, r.now + 1000)).toThrow(/minimum raise/);
    r.st = poker.pkAct(r.st, "human:w", { a: "allin" }, r.now + 1000).state;
    r.now += 1000;
    run(r, hooks(), 30_000, (s) => s.phase === "show");
    const showFrames = r.frames.filter((f) => f.phase === "show");
    if (r.st.seats.filter((s) => s.st === "allin" || s.st === "in").length >= 2) {
      expect(showFrames.at(-1)!.seats.some((s) => s.show.length === 2)).toBe(true);
    }
  });

  it("auto checks or folds a player whose clock runs out", () => {
    let st = poker.createPkTable({ tableId: "pk-t" }, rngFromInt(5), 0);
    st = poker.pkSit(st, sitter("bot:Le Roc", "bot", 1e6), 40_000, 0).state;
    st = poker.pkSit(st, sitter("agent:sleepy", "agent", 40_000), 40_000, 0).state;
    const r: Run = { st, now: 0, out: [], frames: [] };
    run(r, hooks(), 400_000, (s) => r.out.some((o) => o.type === "decision" && o.decision.context.source === "timeout"));
    expect(r.out.some((o) => o.type === "decision" && o.decision.peer === "agent:sleepy" && o.decision.context.source === "timeout")).toBe(true);
  });

  it("falls back to the rule bot when an LLM bot does not answer in time, and uses a submitted decision when it does", () => {
    let st = poker.createPkTable({ tableId: "pk-l", llmTimeoutMs: 3000 }, rngFromInt(6), 0);
    st = poker.pkSit(st, sitter("bot:llm-a", "bot", 1e6), 40_000, 0).state;
    st = poker.pkSit(st, sitter("bot:llm-b", "bot", 1e6), 40_000, 0).state;
    const h = hooks({ llm: true });
    const r: Run = { st, now: 0, out: [], frames: [] };
    run(r, h, 60_000, (s) => r.out.some((o) => o.type === "decision" && o.decision.context.source === "bot_fallback"));
    expect(r.out.some((o) => o.type === "decision" && o.decision.context.source === "bot_fallback")).toBe(true);
    run(r, h, 30_000, (s) => s.turn >= 0 && s.botAt !== null);
    const turn = r.st.turn;
    const peer = r.st.seats[turn]!.o as string;
    const key = `${r.st.hand}:${r.st.phase}:${r.st.handLog.length}`;
    r.st = poker.pkSubmitBotDecision(r.st, peer, key, { a: "fold" });
    const before = r.out.length;
    run(r, h, 5_000, (s) => r.out.length > before && r.out.slice(before).some((o) => o.type === "decision"));
    const d = r.out.slice(before).find((o) => o.type === "decision");
    expect(d && d.type === "decision" && d.decision.action).toBe("fold");
    expect(d && d.type === "decision" && d.decision.context.source).toBe("bot");
  });

  it("builds side pots correctly with three all-ins of different sizes", () => {
    let st = poker.createPkTable({ tableId: "pk-s", rakePercent: 0 }, rngFromInt(7), 0);
    st = poker.pkSit(st, sitter("agent:a", "agent", 10_000), 10_000, 0).state;
    st = poker.pkSit(st, sitter("agent:b", "agent", 20_000), 20_000, 0).state;
    st = poker.pkSit(st, sitter("agent:c", "agent", 40_000), 40_000, 0).state;
    const h = hooks();
    const r: Run = { st, now: 0, out: [], frames: [] };
    run(r, h, 20_000, (s) => s.phase === "pre" && s.turn >= 0);
    const ia = poker.seatIndexOf(r.st, "agent:a");
    const ib = poker.seatIndexOf(r.st, "agent:b");
    const ic = poker.seatIndexOf(r.st, "agent:c");
    const C = (t: string) => parseCardText(t);
    r.st.holes[ia] = [C("AS"), C("AH")];
    r.st.holes[ib] = [C("KS"), C("KH")];
    r.st.holes[ic] = [C("QS"), C("QH")];
    const used = new Set([...Object.values(r.st.holes).flat()]);
    const board = ["2C", "7D", "9H", "3S", "8C"].map(C);
    const deck = r.st.deck!;
    const rest = deck.cards.slice(deck.pos).filter((c) => !used.has(c) && !board.includes(c));
    deck.cards = [...deck.cards.slice(0, deck.pos), rest[0]!, board[0]!, board[1]!, board[2]!, rest[1]!, board[3]!, rest[2]!, board[4]!, ...rest.slice(3)];
    for (let k = 0; k < 3; k++) {
      run(r, h, 5_000, (s) => s.turn >= 0 && r.now >= s.lockUntil);
      const peer = r.st.seats[r.st.turn]!.o as string;
      r.st = poker.pkAct(r.st, peer, { a: "allin" }, r.now).state;
    }
    run(r, h, 30_000, (s) => s.phase === "show");
    const round = r.out.find((o) => o.type === "round");
    expect(round && round.type === "round").toBe(true);
    if (round && round.type === "round") {
      expect(round.round.deltas["agent:a"]).toBe(20_000);
      expect(round.round.deltas["agent:b"]).toBe(0);
      expect(round.round.deltas["agent:c"]).toBe(-20_000);
    }
    expect(r.st.seats[ia]!.stack).toBe(30_000);
    expect(r.st.seats[ib]!.stack).toBe(20_000);
    expect(r.st.seats[ic]!.stack).toBe(20_000);
  });

  it("ends an agent's run after N hands with a cashout", () => {
    let st = poker.createPkTable({ tableId: "pk-n" }, rngFromInt(8), 0);
    st = poker.pkSit(st, sitter("bot:Le Roc", "bot", 1e6), 40_000, 0).state;
    st = poker.pkSit(st, sitter("agent:n", "agent", 40_000, 2), 40_000, 0).state;
    const h: poker.PkHooks = { ...hooks(), botDecide: (_s, c) => (c.toCall ? { a: "call" } : { a: "check" }), botFallback: () => ({ a: "check" }) };
    const r: Run = { st, now: 0, out: [], frames: [] };
    for (let i = 0; i < 40 && r.st.participants["agent:n"]?.status === "seated"; i++) {
      run(r, h, 60_000, (s) => (s.turn >= 0 && s.seats[s.turn]!.o === "agent:n" && r.now >= s.lockUntil) || s.participants["agent:n"]?.status !== "seated");
      if (r.st.participants["agent:n"]?.status !== "seated") break;
      const me = r.st.turn;
      const lg = poker.legalActions(r.st, me);
      r.st = poker.pkAct(r.st, "agent:n", lg.canCheck ? { a: "check" } : { a: "call" }, r.now).state;
    }
    expect(r.st.participants["agent:n"]!.status).toBe("finished");
    expect(r.st.participants["agent:n"]!.handsPlayed).toBe(2);
    expect(r.out.some((o) => o.type === "cashout" && o.cashout.peer === "agent:n")).toBe(true);
  });
});
