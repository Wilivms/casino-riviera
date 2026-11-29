import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { GradedDecision } from "@riviera/bots";
import type { FairInfo, GameKind, RoundRecord } from "@riviera/engine";

export interface Db {
  upsertTable(t: { id: string; game: GameKind; kind: string; chainTableId: number; chainAddress?: string | null; status: string; lobby?: unknown }): Promise<void>;
  upsertPlayer(p: { peer: string; kind: string; name: string; wallet?: string | null; chainAccount?: string | null }): Promise<void>;
  upsertRun(r: Record<string, unknown>): Promise<void>;
  updateRun(runId: string, patch: Record<string, unknown>): Promise<void>;
  insertHand(h: RoundRecord & { houseDelta: number; settleTx?: string | null }): Promise<void>;
  markHandSettled(tableId: string, round: number, tx: string): Promise<void>;
  insertDecisions(tableId: string, rows: (GradedDecision & { context: Record<string, unknown> })[]): Promise<void>;
  upsertShoe(tableId: string, shoeId: number, decks: number, fair: FairInfo, extra?: { entropySource?: string; offline?: boolean; cardsDealt?: number; serverSeed?: string | null }): Promise<void>;
  insertBadge(b: { peer: string; badgeId: number; name: string; asset?: string | null; tx?: string | null }): Promise<void>;
  addLlmUsage(day: string, input: number, output: number, calls: number, skipped: number): Promise<void>;
  getShoe(tableId: string, shoeId: number): Promise<Record<string, unknown> | null>;
  handsForShoe(tableId: string, shoeId: number): Promise<Record<string, unknown>[]>;
  hand(tableId: string, round: number): Promise<Record<string, unknown> | null>;
  recentRuns(limit: number): Promise<Record<string, unknown>[]>;
}

async function must<T>(p: PromiseLike<{ error: { message: string } | null; data?: T }>): Promise<T | undefined> {
  const { error, data } = await p;
  if (error) throw new Error(`supabase: ${error.message}`);
  return data;
}

export class SupabaseDb implements Db {
  constructor(private readonly sb: SupabaseClient) {}

  static fromEnv(env: Record<string, string | undefined> = process.env): SupabaseDb {
    const url = env.SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
    return new SupabaseDb(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
  }

  async upsertTable(t: { id: string; game: GameKind; kind: string; chainTableId: number; chainAddress?: string | null; status: string; lobby?: unknown }): Promise<void> {
    await must(this.sb.from("game_tables").upsert({ id: t.id, game: t.game, kind: t.kind, chain_table_id: t.chainTableId, chain_address: t.chainAddress ?? null, status: t.status, lobby: t.lobby ?? null }));
  }
  async upsertPlayer(p: { peer: string; kind: string; name: string; wallet?: string | null; chainAccount?: string | null }): Promise<void> {
    await must(this.sb.from("players").upsert({ peer: p.peer, kind: p.kind, name: p.name, wallet: p.wallet ?? null, chain_account: p.chainAccount ?? null, updated_at: new Date().toISOString() }));
  }
  async upsertRun(r: Record<string, unknown>): Promise<void> {
    await must(this.sb.from("runs").upsert(r));
  }
  async updateRun(runId: string, patch: Record<string, unknown>): Promise<void> {
    await must(this.sb.from("runs").update(patch).eq("run_id", runId));
  }
  async insertHand(h: RoundRecord & { houseDelta: number; settleTx?: string | null }): Promise<void> {
    await must(
      this.sb.from("hands").upsert(
        {
          table_id: h.tableId,
          game: h.game,
          round: h.round,
          shoe_id: h.shoeId,
          first_card: h.firstCard,
          last_card: h.lastCard,
          deltas: h.deltas,
          rake: h.rake,
          house_delta: h.houseDelta,
          summary: h.summary,
          settle_tx: h.settleTx ?? null,
        },
        { onConflict: "table_id,round" },
      ),
    );
  }
  async markHandSettled(tableId: string, round: number, tx: string): Promise<void> {
    await must(this.sb.from("hands").update({ settle_tx: tx, settled_at: new Date().toISOString() }).eq("table_id", tableId).eq("round", round));
  }
  async insertDecisions(tableId: string, rows: (GradedDecision & { context: Record<string, unknown> })[]): Promise<void> {
    if (!rows.length) return;
    await must(
      this.sb.from("decisions").insert(
        rows.map((g) => ({ table_id: tableId, game: g.game, round: g.round, peer: g.peer, phase: g.phase, action: g.action, best: g.best, ok: g.ok, ev_loss_cents: g.evLossCents, note: g.note, context: g.context })),
      ),
    );
  }
  async upsertShoe(tableId: string, shoeId: number, decks: number, fair: FairInfo, extra: { entropySource?: string; offline?: boolean; cardsDealt?: number; serverSeed?: string | null } = {}): Promise<void> {
    const row: Record<string, unknown> = {
      table_id: tableId,
      shoe_id: shoeId,
      decks,
      commitment: fair.commit,
      commit_slot: fair.commitSlot,
      commit_tx: fair.commitTx,
      public_seed: fair.publicSeed,
      public_seed_slot: fair.publicSeedSlot,
      lock_tx: fair.lockTx,
      reveal_tx: fair.revealTx,
      offline: extra.offline ?? !fair.commitTx,
    };
    if (extra.entropySource) row.entropy_source = extra.entropySource;
    if (extra.cardsDealt !== undefined) row.cards_dealt = extra.cardsDealt;
    if (extra.serverSeed) {
      row.server_seed = extra.serverSeed;
      row.revealed_at = new Date().toISOString();
    }
    await must(this.sb.from("shoes").upsert(row, { onConflict: "table_id,shoe_id" }));
  }
  async insertBadge(b: { peer: string; badgeId: number; name: string; asset?: string | null; tx?: string | null }): Promise<void> {
    await must(this.sb.from("badges").upsert({ peer: b.peer, badge_id: b.badgeId, name: b.name, asset: b.asset ?? null, tx: b.tx ?? null }));
  }
  async addLlmUsage(day: string, input: number, output: number, calls: number, skipped: number): Promise<void> {
    await must(this.sb.rpc("add_llm_usage", { p_day: day, p_input: input, p_output: output, p_calls: calls, p_skipped: skipped }));
  }
  async getShoe(tableId: string, shoeId: number): Promise<Record<string, unknown> | null> {
    const data = await must(this.sb.from("shoes").select("*").eq("table_id", tableId).eq("shoe_id", shoeId).maybeSingle());
    return (data as Record<string, unknown> | null) ?? null;
  }
  async handsForShoe(tableId: string, shoeId: number): Promise<Record<string, unknown>[]> {
    const data = await must(this.sb.from("hands").select("*").eq("table_id", tableId).eq("shoe_id", shoeId).order("round"));
    return (data as Record<string, unknown>[]) ?? [];
  }
  async hand(tableId: string, round: number): Promise<Record<string, unknown> | null> {
    const data = await must(this.sb.from("hands").select("*").eq("table_id", tableId).eq("round", round).maybeSingle());
    return (data as Record<string, unknown> | null) ?? null;
  }
  async recentRuns(limit: number): Promise<Record<string, unknown>[]> {
    const data = await must(this.sb.from("runs").select("*").order("created_at", { ascending: false }).limit(limit));
    return (data as Record<string, unknown>[]) ?? [];
  }
}
