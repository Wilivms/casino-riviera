import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { AgentService, MemoryStore, TableService, type Envelope } from "@riviera/runtime";

let now = Date.UTC(2026, 10, 29, 12, 0, 0);
const store = new MemoryStore(() => now);
const tables = new TableService(store, { baseUrl: "https://casino-riviera.vercel.app", cluster: "devnet", allowOffline: true });
const agents = new AgentService(tables, { sleep: async (ms) => { now += ms; } });
const clock = () => now;
const out: Record<string, unknown> = {};

const trim = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, val) => (k === "hist" && Array.isArray(val) ? val.slice(-3) : val)));

async function frontSnapshot(id: string): Promise<Envelope> {
  const st = (await tables.loadState(id))!;
  const frames = await tables.framesSince(id, 0);
  return tables.envelope(id, st, frames.at(-1) ?? null, now, { grader: {}, talk: [] });
}

async function play(game: "bj" | "bacc" | "poker", pick: (legal: string[]) => { action: string; params?: Record<string, unknown> }) {
  const start = await agents.start(game, game === "poker" ? { agentName: "Byte", toStart: 1, seats: 4, bots: true, hands: 1 } : { agentName: "Byte", hands: 1 }, now);
  out[`${game}.start`] = { ...start, apiKey: "<apiKey>" };
  let state = start.state;
  let firstAction: unknown = null;
  let decision: unknown = null;
  for (let i = 0; i < 80 && state.status !== "finished"; i++) {
    const legal = state.legalActions as string[];
    const choice = pick(legal);
    const res = await agents.act(start.apiKey, { ...choice, turn: state.turn }, clock);
    if (!firstAction && choice.action !== "wait") firstAction = { request: { ...choice, turn: state.turn }, response: res.body };
    if (!decision && (res.body.canAct as boolean) && choice.action === "wait") decision = res.body;
    state = res.body;
  }
  out[`${game}.act`] = firstAction;
  out[`${game}.decision`] = decision;
  out[`${game}.final`] = state;
  out[`${game}.front`] = trim(await frontSnapshot(String(start.worldId)));
  const stale = await agents.act(start.apiKey, { action: "wait", turn: 0 }, clock);
  out[`${game}.after_end`] = { status: stale.status, error: stale.body.error, resultKept: !!stale.body.result };
  return start;
}

const bj = await play("bj", (l) => (l.includes("bet") ? { action: "bet", params: { amount: 25 } } : l.includes("no_insurance") ? { action: "no_insurance" } : l.includes("stand") ? { action: "stand" } : { action: "wait" }));
const bad = await agents.start("bj", { agentName: "Byte" }, now);
out["error.bad_amount"] = (await agents.act(bad.apiKey, { action: "bet", params: { amount: 7 }, turn: 0 }, clock)).body.error;
out["error.stale_turn"] = (await agents.act(bad.apiKey, { action: "stand", turn: 9 }, clock)).body.error;
out["error.not_your_turn"] = (await agents.act(bad.apiKey, { action: "hit", turn: 0 }, clock)).body.error;
await play("bacc", (l) => (l.includes("bet") ? { action: "bet", params: { banker: 25 } } : { action: "wait" }));
await play("poker", (l) => (l.includes("check") ? { action: "check" } : l.includes("call") ? { action: "call" } : { action: "wait" }));
out["runs.lookup"] = await agents.runInfo(bj.runId);
out["tables.list"] = (await tables.listTables()).map((t) => ({ id: t.id, game: t.game, kind: t.kind, status: t.status }));
writeFileSync(resolve(import.meta.dirname, "../../../docs/api-examples.json"), JSON.stringify(out, null, 2));
console.log(`wrote ${Object.keys(out).length} examples`);
