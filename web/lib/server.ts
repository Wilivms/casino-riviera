import "server-only";
import { chainEnvFrom, createHouse, type House } from "@riviera/chain";
import { SupabaseDb, type Db } from "@riviera/db";
import { AgentService, RedisStore, TableService } from "@riviera/runtime";

export function baseUrl(): string {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

interface Services {
  tables: TableService;
  agents: AgentService;
}

let services: Services | null = null;
let housePromise: Promise<House | null> | null = null;
let dbInstance: Db | null | undefined;

export function svc(): Services {
  if (!services) {
    const store = RedisStore.fromEnv();
    const tables = new TableService(store, { baseUrl: baseUrl(), cluster: process.env.SOLANA_CLUSTER ?? "devnet", allowOffline: true });
    services = { tables, agents: new AgentService(tables) };
  }
  return services;
}

export function house(): Promise<House | null> {
  housePromise ??= createHouse(chainEnvFrom()).catch(() => null);
  return housePromise;
}

export function db(): Db | null {
  if (dbInstance === undefined) {
    try {
      dbInstance = SupabaseDb.fromEnv();
    } catch {
      dbInstance = null;
    }
  }
  return dbInstance;
}
