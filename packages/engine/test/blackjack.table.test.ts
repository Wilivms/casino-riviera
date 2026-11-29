import { describe, expect, it } from "vitest";
import { ALPH, bj, GameError, openShoe, orderedShoeCards, parseCardText, rngFromInt, type Frame, type OutboxItem } from "./helpers/engine.js";
import { testSupply } from "./helpers/shoes.js";

type St = bj.BjState;

function hooks(supply = testSupply(), opts: { botMain?: number } = {}): bj.BjHooks {
  return {
    provideShoe: supply.provideShoe,
    botBet: () => [opts.botMain ?? 2500, 0, 0],
    botPlay: (st, _peer, seat, hand) => {
      const s = st.seats[seat]!;
      const h = s.h[hand]!;
      return bj.basicStrategy(h.c, st.dealer[0]!, bj.legalOf(s, h));
    },
    botInsurance: () => "noins",
  };
}

function table(mode: bj.BjMode = "fast", now = 0): St {
  return bj.createBjTable({ tableId: "bj-test" }, mode, rngFromInt(42), now);
}

function seat(st: St, peer: string, kind: "bot" | "agent" | "human", stack: number, now: number, maxHands: number | null = null): St {
  return bj.seatParticipant(st, { peer, kind, name: peer, stack, maxHands, botId: kind === "bot" ? peer : null }, now).state;
}

interface Run {
  st: St;
  now: number;
  frames: Frame<bj.BjView>[];
  outbox: OutboxItem[];
}

function run(r: Run, h: bj.BjHooks, untilMs: number, stop?: (st: St) => boolean, step = 100): Run {
  const end = r.now + untilMs;
  while (r.now < end) {
    r.now += step;
    const out = bj.bjAdvance(r.st, r.now, h);
    r.frames.push(...out.frames);
    const drained = bj.bjDrainOutbox(out.state);
    r.outbox.push(...drained.items);
    r.st = drained.state;
    if (stop?.(r.st)) break;
  }
  return r;
}

function act(r: Run, peer: string, a: bj.BjAction): void {
  const out = bj.bjAct(r.st, peer, a, r.now);
  r.frames.push(...out.frames);
  r.st = out.state;
}

function rigShoe(st: St, front: string[]): St {
  const supply = testSupply();
  const shoe = openShoe(supply.provideShoe(st.config.tableId, 6)!, st.config.cutRange);
  const head = front.map(parseCardText);
  const rest = orderedShoeCards(6);
  for (const c of head) rest.splice(rest.indexOf(c), 1);
  shoe.cards = [...head, ...rest];
  shoe.pos = 0;
  return { ...st, shoe };
}

function conservation(r: Run): void {
  const deltas: Record<string, number> = {};
  for (const item of r.outbox) {
    if (item.type === "round") for (const [p, d] of Object.entries(item.round.deltas)) deltas[p] = (deltas[p] ?? 0) + d;
  }
  for (const p of Object.values(r.st.participants)) {
    const inPlay = r.st.seats.filter((s) => s.o === p.peer).reduce((a, s) => a + (r.st.phase === "done" ? 0 : s.stk), 0);
    expect(p.stack + inPlay).toBe(p.startStack + (deltas[p.peer] ?? 0));
  }
}

describe("blackjack table", () => {
  it("runs bot-only rounds, conserves money and emits valid front snapshots", () => {
    let st = table();
    for (const b of ["bot:Le Prof", "bot:Le Flambeur", "bot:Le Compteur"]) st = seat(st, b, "bot", 1_000_000, 0);
    const r = run({ st, now: 0, frames: [], outbox: [] }, hooks(), 600_000);
    expect(r.st.round).toBeGreaterThan(10);
    const rounds = r.outbox.filter((o) => o.type === "round");
    expect(rounds.length).toBe(r.st.phase === "done" ? r.st.round : r.st.round - 1);
    conservation(r);
    let lastSeq = 0;
    for (const f of r.frames) {
      expect(f.seq).toBeGreaterThan(lastSeq);
      lastSeq = f.seq;
      expect(f.S.seats).toHaveLength(5);
      expect(["betting", "deal", "ins", "play", "dealer", "settle", "done", "shuffle"]).toContain(f.S.phase);
      for (const ch of f.S.dl) expect(ALPH.includes(ch) || ch === "?").toBe(true);
      expect(f.S.tl).toBeLessThanOrEqual(99);
      expect(f.S.cd).toBeLessThanOrEqual(30);
    }
    const shoeOpened = r.outbox.filter((o) => o.type === "shoe_opened");
    expect(shoeOpened.length).toBeGreaterThanOrEqual(1);
  });

  it("is deterministic for the same inputs", () => {
    const go = () => {
      let st = table();
      st = seat(st, "bot:Le Prof", "bot", 100_000, 0);
      st = seat(st, "agent:x", "agent", 100_000, 0);
      const r: Run = { st, now: 0, frames: [], outbox: [] };
      run(r, hooks(), 2_000);
      act(r, "agent:x", { a: "place", main: 1000, pairs: 100, t213: 100 });
      run(r, hooks(), 60_000);
      return JSON.stringify(r.frames);
    };
    expect(go()).toBe(go());
  });

  it("lets an agent bet, play and finish after N hands", () => {
    let st = table();
    st = seat(st, "bot:Le Prof", "bot", 1_000_000, 0);
    st = seat(st, "agent:byte", "agent", 50_000, 0, 2);
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    expect(r.st.participants["agent:byte"]!.seat).toBe(1);
    for (let hand = 0; hand < 2; hand++) {
      run(r, hooks(), 20_000, (s) => s.phase === "betting" && s.seats[1]!.o === "agent:byte");
      expect(() => act(r, "agent:byte", { a: "place", main: 1_000_000, pairs: 0, t213: 0 })).toThrow(GameError);
      act(r, "agent:byte", { a: "place", main: 1000, pairs: 0, t213: 0 });
      run(r, hooks(), 30_000, (s) => (s.phase === "play" && s.turn?.[0] === 1) || s.phase === "done");
      if (r.st.phase === "play") {
        expect(() => act(r, "bot:Le Prof", { a: "stand" })).toThrow(/not your turn/);
        act(r, "agent:byte", { a: "stand" });
      }
      run(r, hooks(), 30_000, (s) => s.phase === "done");
    }
    run(r, hooks(), 10_000, (s) => s.participants["agent:byte"]?.status === "finished");
    const p = r.st.participants["agent:byte"]!;
    expect(p.status).toBe("finished");
    expect(p.endReason).toBe("hands_done");
    expect(p.handsPlayed).toBe(2);
    const cash = r.outbox.find((o) => o.type === "cashout");
    expect(cash && cash.type === "cashout" && cash.cashout.amount).toBe(p.stack);
    conservation(r);
  });

  it("auto-stands an agent that times out and kicks it after idle rounds", () => {
    let st = table();
    st = seat(st, "agent:slow", "agent", 50_000, 0);
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    act(r, "agent:slow", { a: "place", main: 500, pairs: 0, t213: 0 });
    run(r, hooks(), 20_000, (s) => s.phase === "play");
    if (r.st.phase === "play") {
      run(r, hooks(), 130_000, (s) => s.phase === "done");
      expect(r.outbox.some((o) => o.type === "decision" && o.decision.action === "timeout_stand")).toBe(true);
    }
    run(r, hooks(), 1_000_000, (s) => s.participants["agent:slow"]?.status === "finished");
    expect(r.st.participants["agent:slow"]!.endReason).toBe("idle");
  });

  it("offers insurance on an ace, pays it 2:1 when the dealer has blackjack (fast mode peeks)", () => {
    let st = table();
    st = seat(st, "agent:i", "agent", 50_000, 0);
    st = rigShoe(st, ["10H", "AS", "9D", "KC"]);
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    act(r, "agent:i", { a: "place", main: 1000, pairs: 0, t213: 0 });
    run(r, hooks(), 20_000, (s) => s.phase === "ins");
    expect(r.st.phase).toBe("ins");
    expect(r.frames.at(-1)!.S.dl).toBe(`${ALPH[parseCardText("AS")]}?`);
    expect(() => act(r, "agent:i", { a: "even" })).toThrow(/even money/);
    act(r, "agent:i", { a: "ins" });
    run(r, hooks(), 20_000, (s) => s.phase === "done");
    const seat1 = r.st.seats[1]!;
    expect(seat1.ins).toBe(500);
    expect(seat1.h[0]!.r).toBe("lose");
    expect(seat1.paid).toBe(1500);
    expect(r.st.participants["agent:i"]!.stack).toBe(50_000);
  });

  it("splits eights into two hands with double after split", () => {
    let st = table();
    st = seat(st, "agent:s", "agent", 50_000, 0);
    st = rigShoe(st, ["8H", "6S", "8D", "10C", "3C", "2H", "9S", "10D"]);
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    act(r, "agent:s", { a: "place", main: 1000, pairs: 0, t213: 0 });
    run(r, hooks(), 20_000, (s) => s.phase === "play" && s.turn !== null && s.seats[1]!.h[0]!.c.length === 2);
    act(r, "agent:s", { a: "split" });
    run(r, hooks(), 5_000, (s) => s.seats[1]!.h[0]!.c.length === 2);
    expect(r.st.seats[1]!.h).toHaveLength(2);
    act(r, "agent:s", { a: "dbl" });
    run(r, hooks(), 5_000, (s) => s.turn?.[1] === 1 && s.seats[1]!.h[1]!.c.length === 2);
    act(r, "agent:s", { a: "stand" });
    run(r, hooks(), 20_000, (s) => s.phase === "done");
    const h = r.st.seats[1]!.h;
    expect(h[0]!.dbl).toBe(1);
    expect(h[0]!.bet).toBe(2000);
    expect(r.st.seats[1]!.stk).toBe(3000);
    expect(h.every((x) => x.r !== "")).toBe(true);
  });

  it("plays the European no-hole-card rule in real mode: burn, no peek, surrender lost to blackjack", () => {
    let st = table("real");
    st = seat(st, "agent:r", "agent", 50_000, 0);
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    run(r, hooks(), 10_000, (s) => s.phase === "betting");
    expect(r.frames.some((f) => f.a?.k === "burn")).toBe(true);
    const shoe = r.st.shoe!;
    const head = ["10H", "10S", "6D", "AC"].map(parseCardText);
    const rest = shoe.cards.slice(shoe.pos);
    for (const c of head) rest.splice(rest.indexOf(c), 1);
    r.st = { ...r.st, shoe: { ...shoe, cards: [...shoe.cards.slice(0, shoe.pos), ...head, ...rest] } };
    act(r, "agent:r", { a: "place", main: 1000, pairs: 0, t213: 0 });
    run(r, hooks(), 20_000, (s) => s.phase === "play");
    expect(r.st.dealer).toHaveLength(1);
    expect(r.frames.at(-1)!.S.dl.includes("?")).toBe(false);
    act(r, "agent:r", { a: "sur" });
    run(r, hooks(), 20_000, (s) => s.phase === "done");
    expect(r.st.dealer).toHaveLength(2);
    expect(r.st.seats[1]!.h[0]!.r).toBe("sur");
    expect(r.st.seats[1]!.paid).toBe(0);
  });

  it("rejects actions with readable errors", () => {
    let st = table();
    st = seat(st, "agent:e", "agent", 1000, 0);
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    expect(() => act(r, "nobody", { a: "deal" })).toThrow(/not seated/);
    expect(() => act(r, "agent:e", { a: "hit" })).toThrow(/not time to play/);
    expect(() => act(r, "agent:e", { a: "place", main: 5000, pairs: 0, t213: 0 })).toThrow(/cost 50 CHIP and you have 10/);
    expect(() => act(r, "agent:e", { a: "place", main: 50, pairs: 0, t213: 0 })).toThrow(/whole number/);
    expect(() => act(r, "agent:e", { a: "bet", s: 1, k: 1, amt: 100 })).toThrow(/main bet before a side bet/);
    expect(() => act(r, "agent:e", { a: "bet", s: 1, k: 0, amt: 300 })).toThrow(/chip value/);
  });

  it("lets a joining agent take a bot's seat at the next round when the table is full", () => {
    let st = table();
    for (const b of ["bot:A", "bot:B", "bot:C", "bot:D", "bot:E"]) st = seat(st, b, "bot", 1_000_000, 0);
    st = seat(st, "agent:late", "agent", 10_000, 0);
    const p = st.participants["agent:late"]!;
    expect(p.status).toBe("waiting");
    const r: Run = { st, now: 0, frames: [], outbox: [] };
    run(r, hooks(), 120_000, (s) => s.participants["agent:late"]?.status === "seated");
    expect(r.st.participants["agent:late"]!.status).toBe("seated");
    expect(Object.keys(r.st.participants).filter((k) => k.startsWith("bot:"))).toHaveLength(4);
  });
});
