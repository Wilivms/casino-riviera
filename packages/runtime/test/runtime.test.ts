import { describe, expect, it } from "vitest";
import { AgentService, MemoryStore, TableService, type Envelope } from "../src/index.js";

function setup() {
  let now = 1_700_000_000_000;
  const clock = () => now;
  const store = new MemoryStore(clock);
  const tables = new TableService(store, { baseUrl: "https://riviera.test", cluster: "devnet", allowOffline: true });
  const agents = new AgentService(tables, { sleep: async (ms) => { now += ms; } });
  return { store, tables, agents, clock, tick: (ms: number) => { now += ms; }, get now() { return now; } };
}

async function runFor(env: ReturnType<typeof setup>, id: string, ms: number, step = 250): Promise<void> {
  const end = env.now + ms;
  while (env.now < end) {
    env.tick(step);
    await env.tables.advance(id, env.now);
  }
}

describe("table service", () => {
  it("creates the house tables and serves front snapshots, falling back to an uncommitted shoe when no worker is running", async () => {
    const env = setup();
    await env.tables.ensureHouseTables(env.now);
    const list = await env.tables.listTables();
    expect(list.map((t) => [t.id, t.game])).toEqual([["bj-1", "bj"], ["bacc-1", "bacc"], ["pk-1", "poker"]]);
    await runFor(env, "bj-1", 40_000);
    const frames = await env.tables.framesSince("bj-1", 0);
    expect(frames.length).toBeGreaterThan(10);
    const st = (await env.tables.loadState("bj-1"))!;
    const env1: Envelope = env.tables.envelope("bj-1", st, frames.at(-1)!, env.now);
    expect(env1.game).toBe("bj");
    expect(env1.names["bot:Le Prof"]).toBe("Le Prof");
    expect(env1.fair.note).toMatch(/not committed on-chain/);
    expect(env1.fair.commit).toMatch(/^[0-9a-f]{64}$/);
    const jobs = await env.tables.popOutbox(500);
    expect(jobs.some((j) => j.item.type === "round")).toBe(true);
    expect(jobs.some((j) => j.item.type === "shoe_opened")).toBe(true);
  });

  it("uses a committed shoe from the worker queue when one is ready", async () => {
    const env = setup();
    await env.tables.ensureHouseTables(env.now);
    await env.tables.pushReadyShoe("bacc-1", {
      id: 7,
      decks: 8,
      serverSeedHex: "11".repeat(32),
      fair: { commit: "aa".repeat(32), commitSlot: 100, commitTx: "sig-commit", publicSeed: "bb".repeat(32), publicSeedSlot: 101, lockTx: "sig-lock", seed: null, revealTx: null },
    });
    await runFor(env, "bacc-1", 15_000);
    const st = (await env.tables.loadState("bacc-1"))!;
    const fair = env.tables.fairEnvelope("bacc-1", st);
    expect(fair.shoeId).toBe(7);
    expect(fair.commitUrl).toBe("https://explorer.solana.com/tx/sig-commit?cluster=devnet");
    expect(fair.verifyUrl).toBe("https://riviera.test/verify?table=bacc-1&shoe=7");
    expect(await env.tables.readyShoeCount("bacc-1")).toBe(0);
  });
});

describe("agent runs", () => {
  it("plays a blackjack run end to end with turn checks, waits and a sticky final state", async () => {
    const env = setup();
    const started = await env.agents.start("bj", { agentName: "Byte", hands: 2 }, env.now);
    expect(started.worldId).toBe("bj-1");
    expect(started.state.legalActions).toEqual(expect.arrayContaining(["bet", "wait"]));
    const key = started.apiKey;
    const bad = await env.agents.act(key, { action: "bet", params: { amount: 7 }, turn: 0 }, env.clock);
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/amount must be one of/);
    const ok = await env.agents.act(key, { action: "bet", params: { amount: 25 }, turn: 0 }, env.clock);
    expect(ok.status).toBe(200);
    expect(ok.body.turn).toBe(1);
    const replay = await env.agents.act(key, { action: "bet", params: { amount: 25 }, turn: 0 }, env.clock);
    expect(replay.body.note).toMatch(/already applied/);
    const stale = await env.agents.act(key, { action: "stand", turn: 5 }, env.clock);
    expect(stale.status).toBe(409);
    let state = ok.body;
    for (let i = 0; i < 80 && state.status !== "finished"; i++) {
      const legal = state.legalActions as string[];
      const turn = state.turn as number;
      let action = "wait";
      let params: Record<string, unknown> = {};
      if (legal.includes("bet")) [action, params] = ["bet", { amount: 25 }];
      else if (legal.includes("no_insurance")) action = "no_insurance";
      else if (legal.includes("stand")) action = "stand";
      const res = await env.agents.act(key, { action, params, turn }, env.clock);
      state = res.body;
    }
    expect(state.status).toBe("finished");
    expect(state.endReason).toBe("hands_done");
    expect(state.result).toMatchObject({ win: expect.any(Boolean), score: expect.any(Number) });
    const again = await env.agents.state((await env.agents.runForKey(key)), env.now);
    expect(again).toEqual(state);
    const jobs = await env.tables.popOutbox(2000);
    expect(jobs.some((j) => j.item.type === "participant_done" && j.item.reason.startsWith("agent_join"))).toBe(true);
    expect(jobs.some((j) => j.item.type === "cashout" && j.item.cashout.peer === `agent:${started.runId}`)).toBe(true);
    const info = await env.agents.runInfo(started.runId);
    expect(info).toMatchObject({ tableId: "bj-1", game: "bj" });
  });

  it("opens a poker arena that waits for its agents, then fills with bots and ranks the roster", async () => {
    const env = setup();
    const a = await env.agents.start("poker", { agentName: "Alpha", toStart: 2, seats: 4, bots: true, hands: 1 }, env.now);
    expect(a.state.arena).toMatchObject({ phase: "waiting", toStart: 2 });
    expect(a.state.status).toBe("waiting");
    const b = await env.agents.start("poker", { agentName: "Bravo", world: a.worldId }, env.now);
    expect(b.worldId).toBe(a.worldId);
    const st = (await env.tables.loadState(a.worldId))!;
    expect(Object.keys(st.participants).filter((p) => p.startsWith("bot:"))).toHaveLength(2);
    const view = await env.agents.state((await env.agents.runForKey(a.apiKey)), env.now);
    const roster = view.roster as { name: string; rank: number; self: boolean; done: boolean }[];
    expect(roster.map((r) => r.name)).toEqual(expect.arrayContaining(["Alpha", "Bravo", "Le Roc", "Le Requin"]));
    expect(roster.find((r) => r.self)?.name).toBe("Alpha");
    const late = await env.agents.start("poker", { agentName: "Late", world: a.worldId }, env.now).catch((e: Error) => e.message);
    expect(late).toMatch(/already started/);
    const keys = [a.apiKey, b.apiKey];
    const states = await Promise.all(keys.map(async (k) => env.agents.state(await env.agents.runForKey(k), env.now)));
    for (let i = 0; i < 120 && states.some((s) => s.status !== "finished"); i++) {
      const j = i % 2;
      const s = states[j]!;
      if (s.status === "finished") continue;
      const legal = s.legalActions as string[];
      const action = legal.includes("check") ? "check" : legal.includes("call") ? "call" : "wait";
      states[j] = (await env.agents.act(keys[j]!, { action, turn: s.turn }, env.clock)).body;
    }
    for (const s of states) {
      expect(s.status).toBe("finished");
      const me = (s.roster as { self: boolean; done: boolean; rank: number }[]).find((r) => r.self)!;
      expect(me.done).toBe(true);
      expect(me.rank).toBeGreaterThan(0);
    }
  });

  it("rejects unknown keys with a sentence", async () => {
    const env = setup();
    await expect(env.agents.runForKey("nope")).rejects.toThrow(/unknown apiKey/);
    await expect(env.agents.runForKey(null)).rejects.toThrow(/Bearer/);
  });
});
