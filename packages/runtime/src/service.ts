import type { Frame, FairInfo, GameKind, OutboxItem, SealedShoe, Shoe } from "@riviera/engine";
import type { LlmGate } from "@riviera/bots";
import {
  actGame,
  advanceGame,
  agentsAt,
  createGameState,
  drainGame,
  humansAt,
  leaveGame,
  makeSupply,
  OFFLINE_NOTE,
  refillBots,
  seatGame,
  viewGame,
  type AnyAction,
  type AnyState,
  type AnyView,
  type CreateOptions,
  type NewParticipant,
  type StepOut,
  type TableMeta,
} from "./games.js";
import { withLock, type Store } from "./store.js";

export const K = {
  tables: "tables",
  meta: (id: string) => `t:${id}:meta`,
  state: (id: string) => `t:${id}:state`,
  frames: (id: string) => `t:${id}:frames`,
  seq: (id: string) => `t:${id}:seq`,
  lock: (id: string) => `t:${id}:lock`,
  shoes: (id: string) => `t:${id}:shoes`,
  offlineSince: (id: string) => `t:${id}:wanted`,
  spectators: (id: string) => `t:${id}:spect`,
  talk: (id: string) => `t:${id}:talk`,
  shoeIds: (id: string) => `t:${id}:shoeid`,
  fairLog: (id: string) => `t:${id}:fair`,
  outbox: "outbox",
  chainTableCounter: "chain:tableid",
};

export const FRAME_KEEP = 120;
export const OFFLINE_AFTER_MS = 8_000;
export const SPECTATOR_TTL_MS = 45_000;

export interface Envelope {
  seq: number;
  game: GameKind;
  S: AnyView;
  a: Frame<AnyView>["a"];
  names: Record<string, string>;
  humans: number;
  me?: { peer: string; chips: number; hole?: string };
  fair: FairEnvelope;
  extra?: Record<string, unknown>;
}

export interface FairEnvelope {
  commit: string | null;
  slot: number | null;
  seed: string | null;
  commitTx: string | null;
  revealTx: string | null;
  commitUrl: string | null;
  revealUrl: string | null;
  verifyUrl: string | null;
  note: string;
  shoeId: number | null;
  publicSeed: string | null;
  lockTx: string | null;
}

export interface OutboxJob {
  tableId: string;
  game: GameKind;
  chainTableId: number;
  item: OutboxItem;
  at: number;
}

export interface ServiceOptions {
  baseUrl: string;
  cluster: string;
  allowOffline: boolean;
}

const explorer = (sig: string | null, cluster: string): string | null =>
  sig ? `https://explorer.solana.com/tx/${encodeURIComponent(sig)}?cluster=${cluster}` : null;

export class TableService {
  constructor(
    readonly store: Store,
    readonly opts: ServiceOptions,
  ) {}

  async listTables(): Promise<TableMeta[]> {
    const ids = await this.store.smembers(K.tables);
    const metas = await Promise.all(ids.map((id) => this.meta(id)));
    return metas.filter((m): m is TableMeta => m !== null).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  async meta(id: string): Promise<TableMeta | null> {
    const raw = await this.store.get(K.meta(id));
    return raw ? (JSON.parse(raw) as TableMeta) : null;
  }

  async saveMeta(meta: TableMeta): Promise<void> {
    await this.store.set(K.meta(meta.id), JSON.stringify(meta));
    await this.store.sadd(K.tables, meta.id);
  }

  async loadState(id: string): Promise<AnyState | null> {
    const raw = await this.store.get(K.state(id));
    return raw ? (JSON.parse(raw) as AnyState) : null;
  }

  async createTable(meta: TableMeta, now: number, opts: CreateOptions = {}): Promise<AnyState> {
    const state = createGameState(meta, now, opts);
    await this.saveMeta(meta);
    await this.store.set(K.state(meta.id), JSON.stringify(state));
    await this.store.set(K.seq(meta.id), String(state.seq));
    return state;
  }

  async ensureHouseTables(now: number): Promise<void> {
    const defs: TableMeta[] = [
      { id: "bj-1", game: "bj", kind: "house", chainTableId: 1, createdAt: 1, status: "running", lobby: null, bjMode: "fast" },
      { id: "bacc-1", game: "bacc", kind: "house", chainTableId: 2, createdAt: 2, status: "running", lobby: null },
      { id: "pk-1", game: "poker", kind: "house", chainTableId: 3, createdAt: 3, status: "running", lobby: null },
    ];
    for (const d of defs) {
      if (!(await this.meta(d.id))) await this.createTable(d, now, { bjMode: d.bjMode });
    }
  }

  async nextChainTableId(): Promise<number> {
    return 1000 + (await this.store.incrby(K.chainTableCounter, 1));
  }

  async spectatorCount(id: string, now: number): Promise<number> {
    await this.store.zremrangebyscore(K.spectators(id), 0, now - SPECTATOR_TTL_MS);
    return this.store.zcard(K.spectators(id));
  }

  async touchSpectator(id: string, conn: string, now: number): Promise<void> {
    await this.store.zadd(K.spectators(id), now, conn);
  }

  async dropSpectator(id: string, conn: string): Promise<void> {
    await this.store.zrem(K.spectators(id), conn);
  }

  async gateFor(id: string, state: AnyState, now: number): Promise<LlmGate> {
    return { humansSeated: humansAt(state), byteRunActive: agentsAt(state), spectators: await this.spectatorCount(id, now) };
  }

  private async readyShoes(id: string): Promise<SealedShoe[]> {
    return (await this.store.lrange(K.shoes(id), 0, 3)).map((s) => JSON.parse(s) as SealedShoe);
  }

  async pushReadyShoe(id: string, shoe: SealedShoe): Promise<void> {
    await this.store.rpush(K.shoes(id), JSON.stringify(shoe));
  }

  async readyShoeCount(id: string): Promise<number> {
    return this.store.llen(K.shoes(id));
  }

  private shoeWanted(state: AnyState): boolean {
    if (state.game === "poker") return state.phase === "idle" && state.cdAt !== null;
    return state.shoeWanted;
  }

  private async commitStep(id: string, meta: TableMeta, before: AnyState, out: StepOut, consumed: number, offline: SealedShoe[]): Promise<{ state: AnyState; frames: Frame<AnyView>[] }> {
    const drained = drainGame(out.state);
    let state = drained.state;
    if (meta.kind === "house") state = refillBots(state, Date.now());
    const frames = out.frames;
    const ops: Promise<unknown>[] = [this.store.set(K.state(id), JSON.stringify(state)), this.store.set(K.seq(id), String(state.seq))];
    if (frames.length) {
      ops.push(this.store.lpush(K.frames(id), ...frames.map((f) => JSON.stringify(f))).then(() => this.store.ltrim(K.frames(id), 0, FRAME_KEEP - 1)));
    }
    if (consumed > 0) ops.push(this.store.lpop(K.shoes(id), consumed));
    if (drained.items.length) {
      const jobs = drained.items.map((item): OutboxJob => ({ tableId: id, game: meta.game, chainTableId: meta.chainTableId, item, at: Date.now() }));
      ops.push(this.store.rpush(K.outbox, ...jobs.map((j) => JSON.stringify(j))));
      for (const item of drained.items) {
        if (item.type === "shoe_opened" || item.type === "shoe_closed") {
          const shoeId = item.type === "shoe_opened" ? item.shoeId : item.shoe.shoeId;
          const fair = item.type === "shoe_opened" ? item.fair : item.shoe.fair;
          ops.push(this.store.set(`${K.fairLog(id)}:${shoeId}`, JSON.stringify({ shoeId, fair, offline: !fair.commitTx, at: Date.now() }), { px: 30 * 86_400_000 }));
        }
      }
    }
    if (!this.shoeWanted(state) && this.shoeWanted(before)) ops.push(this.store.del(K.offlineSince(id)));
    await Promise.all(ops);
    return { state, frames };
  }

  private async offlineAllowed(id: string, state: AnyState, now: number): Promise<boolean> {
    if (!this.opts.allowOffline) return false;
    if (!this.shoeWanted(state)) return false;
    const since = await this.store.get(K.offlineSince(id));
    if (since === null) {
      await this.store.set(K.offlineSince(id), String(now));
      return false;
    }
    return now - Number(since) >= OFFLINE_AFTER_MS;
  }

  private nextOfflineIdFactory(id: string): () => number {
    let base = 0;
    return () => {
      base += 1;
      return 900_000_000 + (Date.now() % 1_000_000) * 100 + base + id.length;
    };
  }

  async advance(id: string, now: number): Promise<{ state: AnyState; frames: Frame<AnyView>[] } | null> {
    return withLock(this.store, K.lock(id), 5_000, async () => {
      const meta = await this.meta(id);
      const state = await this.loadState(id);
      if (!meta || !state) return null;
      return this.advanceLocked(id, meta, state, now);
    });
  }

  private async advanceLocked(id: string, meta: TableMeta, state: AnyState, now: number): Promise<{ state: AnyState; frames: Frame<AnyView>[] }> {
    const ready = await this.readyShoes(id);
    const sup = makeSupply(ready, await this.offlineAllowed(id, state, now), this.nextOfflineIdFactory(id));
    const gate = await this.gateFor(id, state, now);
    const out = advanceGame(state, now, sup.supply, gate);
    return this.commitStep(id, meta, state, out, sup.consumed(), sup.offlineUsed());
  }

  async mutate(id: string, now: number, fn: (state: AnyState, meta: TableMeta) => StepOut | AnyState): Promise<{ state: AnyState; frames: Frame<AnyView>[] }> {
    return withLock(this.store, K.lock(id), 5_000, async () => {
      const meta = await this.meta(id);
      const state = await this.loadState(id);
      if (!meta || !state) throw new Error(`table ${id} does not exist`);
      const first = await this.advanceLocked(id, meta, state, now);
      const res = fn(first.state, meta);
      const step: StepOut = "frames" in res && "state" in res ? (res as StepOut) : { state: res as AnyState, frames: [] };
      const second = await this.commitStep(id, meta, first.state, step, 0, []);
      const third = await this.advanceLocked(id, meta, second.state, now);
      return { state: third.state, frames: [...first.frames, ...second.frames, ...third.frames] };
    });
  }

  act(id: string, peer: string, action: AnyAction, now: number) {
    return this.mutate(id, now, (st) => actGame(st, peer, action, now));
  }

  seat(id: string, p: NewParticipant, buyIn: number, now: number, preferredSeat?: number) {
    return this.mutate(id, now, (st) => seatGame(st, p, now, buyIn, preferredSeat));
  }

  leave(id: string, peer: string, now: number, reason: string) {
    return this.mutate(id, now, (st) => leaveGame(st, peer, now, reason));
  }

  async framesSince(id: string, since: number): Promise<Frame<AnyView>[]> {
    const raw = await this.store.lrange(K.frames(id), 0, FRAME_KEEP - 1);
    return raw.map((r) => JSON.parse(r) as Frame<AnyView>).filter((f) => f.seq > since).sort((a, b) => a.seq - b.seq);
  }

  async latestSeq(id: string): Promise<number> {
    return Number((await this.store.get(K.seq(id))) ?? 0);
  }

  async popOutbox(max: number): Promise<OutboxJob[]> {
    return (await this.store.lpop(K.outbox, max)).map((s) => JSON.parse(s) as OutboxJob);
  }

  async requeue(jobs: OutboxJob[]): Promise<void> {
    if (jobs.length) await this.store.lpush(K.outbox, ...jobs.reverse().map((j) => JSON.stringify(j)));
  }

  currentFair(state: AnyState): FairInfo | null {
    if (state.game === "poker") return state.deck?.fair ?? null;
    return (state.shoe as Shoe | null)?.fair ?? null;
  }

  currentShoeId(state: AnyState): number | null {
    if (state.game === "poker") return state.deck?.id ?? null;
    return state.shoe?.id ?? null;
  }

  fairEnvelope(id: string, state: AnyState): FairEnvelope {
    const fair = this.currentFair(state);
    const shoeId = this.currentShoeId(state);
    const cluster = this.opts.cluster;
    const unit = state.game === "poker" ? "hand" : "shoe";
    if (!fair) {
      return { commit: null, slot: null, seed: null, commitTx: null, revealTx: null, commitUrl: null, revealUrl: null, verifyUrl: null, note: "Waiting for the next committed shuffle", shoeId: null, publicSeed: null, lockTx: null };
    }
    const offline = !fair.commitTx;
    return {
      commit: fair.commit,
      slot: fair.commitSlot,
      seed: fair.seed,
      commitTx: fair.commitTx,
      revealTx: fair.revealTx,
      commitUrl: explorer(fair.commitTx, cluster),
      revealUrl: explorer(fair.revealTx, cluster),
      verifyUrl: `${this.opts.baseUrl}/verify?table=${encodeURIComponent(id)}&shoe=${shoeId}`,
      note: offline
        ? OFFLINE_NOTE
        : `${unit === "hand" ? "Hand" : "Shoe"} #${shoeId} committed at slot ${fair.commitSlot}, public seed ${fair.publicSeedSlot ? `from slot ${fair.publicSeedSlot}` : "pending"}, server seed revealed at the end of the ${unit}`,
      shoeId,
      publicSeed: fair.publicSeed,
      lockTx: fair.lockTx,
    };
  }

  names(state: AnyState): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of Object.values(state.participants)) out[p.peer] = p.name;
    return out;
  }

  envelope(id: string, state: AnyState, frame: Frame<AnyView> | null, now: number, extra?: Record<string, unknown>): Envelope {
    const S = frame ? frame.S : viewGame(state, now);
    return {
      seq: frame ? frame.seq : state.seq,
      game: state.game,
      S,
      a: frame ? frame.a : null,
      names: this.names(state),
      humans: Object.values(state.participants).filter((p) => p.kind === "human" && p.status === "seated").length,
      fair: this.fairEnvelope(id, state),
      ...(extra ? { extra } : {}),
    };
  }
}
