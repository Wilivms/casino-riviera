import { createServer } from "node:http";
import { createAnthropic } from "@ai-sdk/anthropic";
import { chainEnvFrom, createHouse, type House } from "@riviera/chain";
import { SupabaseDb, type Db } from "@riviera/db";
import { RedisStore, TableService } from "@riviera/runtime";
import { RedisBudget, Worker } from "./worker.js";

const env = process.env;
const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));
const store = RedisStore.fromEnv(env);
const tables = new TableService(store, {
  baseUrl: env.PUBLIC_BASE_URL ?? "https://casino-riviera.vercel.app",
  cluster: env.SOLANA_CLUSTER ?? "devnet",
  allowOffline: true,
});
let db: Db | null = null;
try {
  db = SupabaseDb.fromEnv(env);
} catch (e) {
  log("supabase disabled", { error: String((e as Error).message) });
}
let house: House | null = null;
try {
  house = await createHouse(chainEnvFrom(env));
  log("house signer ready", { address: house.house.address });
} catch (e) {
  log("chain disabled", { error: String((e as Error).message) });
}
const cap = Number(env.LLM_DAILY_TOKEN_CAP ?? 300_000);
const model = env.ANTHROPIC_API_KEY ? createAnthropic({ apiKey: env.ANTHROPIC_API_KEY })(env.LLM_MODEL ?? "claude-haiku-5-5") : null;
const worker = new Worker(tables, house, db, new RedisBudget(tables, cap, db), {
  baseAssetUrl: env.ASSET_BASE_URL ?? `${env.PUBLIC_BASE_URL ?? "https://casino-riviera.vercel.app"}`,
  llmModel: model,
  llmMaxOutputTokens: Number(env.LLM_MAX_OUTPUT_TOKENS ?? 120),
  llmTimeoutMs: 4_500,
  llmDailyCap: cap,
  log,
});

await tables.ensureHouseTables(Date.now());
let lastTick = Date.now();
const health = createServer((req, res) => {
  const fresh = Date.now() - lastTick < 30_000;
  res.writeHead(fresh ? 200 : 503, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: fresh, lastTick }));
});
health.listen(Number(env.HEALTH_PORT ?? 8080));

process.on("SIGTERM", () => {
  log("SIGTERM received, draining");
  worker.stop();
});

async function tableLoop(): Promise<void> {
  while (!worker.stopped) {
    const started = Date.now();
    await worker.tickTables(started).catch((e) => log("tick failed", { error: String(e) }));
    lastTick = Date.now();
    await new Promise((r) => setTimeout(r, Math.max(100, 400 - (Date.now() - started))));
  }
}

async function outboxLoop(): Promise<void> {
  while (!worker.stopped) {
    const n = await worker.drainOutbox(25).catch((e) => {
      log("outbox loop failed", { error: String(e) });
      return 0;
    });
    if (n === 0) await new Promise((r) => setTimeout(r, 700));
  }
}

log("worker started");
await Promise.all([tableLoop(), outboxLoop()]);
health.close();
log("worker stopped");
process.exit(0);
