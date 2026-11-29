import { describe, expect, it } from "vitest";
import { MemoryBudget } from "@riviera/bots";
import type { Db } from "@riviera/db";
import type { RoundRecord } from "@riviera/engine";
import { AgentService, MemoryStore, TableService } from "@riviera/runtime";
import { countRound, earned, emptyCounters } from "../src/badges.js";
import { cardsOf, playerAddressFor, Worker } from "../src/worker.js";

class FakeDb implements Db {
  hands: Record<string, unknown>[] = [];
  decisions: Record<string, unknown>[] = [];
  runs = new Map<string, Record<string, unknown>>();
  badges: Record<string, unknown>[] = [];
  shoes: Record<string, unknown>[] = [];
  async upsertTable() {}
  async upsertPlayer() {}
  async upsertRun(r: Record<string, unknown>) {
    this.runs.set(String(r.run_id), { ...(this.runs.get(String(r.run_id)) ?? {}), ...r });
  }
  async insertHand(h: RoundRecord & { houseDelta: number }) {
    this.hands.push(h as unknown as Record<string, unknown>);
  }
  async updateRun(id: string, patch: Record<string, unknown>) {
    this.runs.set(id, { ...(this.runs.get(id) ?? {}), ...patch });
  }
  async markHandSettled() {}
  async insertDecisions(_t: string, rows: object[]) {
    this.decisions.push(...(rows as Record<string, unknown>[]));
  }
  async upsertShoe(tableId: string, shoeId: number) {
    this.shoes.push({ tableId, shoeId });
  }
  async insertBadge(b: Record<string, unknown>) {
    this.badges.push(b);
  }
  async addLlmUsage() {}
  async getShoe() {
    return null;
  }
  async handsForShoe() {
    return [];
  }
  async hand() {
    return null;
  }
  async recentRuns() {
    return [];
  }
}

describe("badge rules", () => {
  it("awards natural x3 and high roller from blackjack rounds", () => {
    const r = (results: string[], bet: number): RoundRecord => ({
      game: "bj",
      tableId: "bj-1",
      round: 1,
      shoeId: 1,
      firstCard: 0,
      lastCard: 4,
      deltas: {},
      rake: 0,
      at: 0,
      summary: { seats: [{ peer: "agent:x", bets: [bet, 0, 0], hands: results.map((result) => ({ result, bet, cards: [] })) }], dealer: [] },
    });
    let c = emptyCounters();
    for (let i = 0; i < 3; i++) c = countRound(c, "agent:x", r(["bj"], 1000));
    expect(earned(c)).toContain(0);
    expect(earned(c)).not.toContain(7);
    c = countRound(c, "agent:x", r(["lose"], 50_000));
    expect(earned(c)).toContain(7);
  });

  it("maps peers to on-chain identities", () => {
    expect(playerAddressFor("bot:Le Prof").kind).toBe("bot");
    expect(playerAddressFor("agent:run_abc")).toEqual({ kind: "agent", agentId: "run_abc" });
    expect(playerAddressFor("G32cmBv8VifgSBkpjEw6fDneqf7yE2cBYDh7tH5UDHkU").kind).toBe("human");
  });

  it("extracts the dealt cards of a round", () => {
    const r: RoundRecord = { game: "bacc", tableId: "b", round: 1, shoeId: 1, firstCard: 0, lastCard: 4, deltas: {}, rake: 0, at: 0, summary: { player: [1, 2], banker: [3, 4, 5] } };
    expect(cardsOf(r)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("worker without chain", () => {
  it("advances tables, records hands and graded decisions, and finishes agent runs", async () => {
    const store = new MemoryStore();
    const tables = new TableService(store, { baseUrl: "https://riviera.test", cluster: "devnet", allowOffline: true });
    const db = new FakeDb();
    const logs: string[] = [];
    const worker = new Worker(tables, null, db, new MemoryBudget(1000), { baseAssetUrl: "https://riviera.test", llmModel: null, llmMaxOutputTokens: 120, llmTimeoutMs: 1000, llmDailyCap: 1000, log: (m) => logs.push(m) });
    await tables.ensureHouseTables(Date.now());
    const agents = new AgentService(tables, { sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) });
    const run = await agents.start("bacc", { agentName: "Byte", hands: 1 }, Date.now());
    await agents.act(run.apiKey, { action: "bet", params: { banker: 25 }, turn: 0 }, Date.now);
    const until = Date.now() + 25_000;
    while (Date.now() < until && !db.runs.get(run.runId)?.final_balance) {
      await worker.tickTables(Date.now());
      await worker.drainOutbox(200);
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(db.hands.some((h) => (h as { tableId: string }).tableId === "bacc-1")).toBe(true);
    expect(db.decisions.some((d) => d.peer === `agent:${run.runId}`)).toBe(true);
    const finished = db.runs.get(run.runId)!;
    expect(finished.status).toBe("finished");
    expect(finished.quality_score).toBe(100);
    expect(db.badges).toEqual([]);
  }, 40_000);
});
