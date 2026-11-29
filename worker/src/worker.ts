import { createHash } from "node:crypto";
import { address, type Address } from "@solana/kit";
import { commitmentHex, randomServerSeed, toHex } from "@riviera/fair";
import { poker, type DecisionRecord, type GameKind, type RoundRecord, type SealedShoe } from "@riviera/engine";
import { gradeDecision, llmPokerDecision, summarize, type GradedDecision, type TokenBudget } from "@riviera/bots";
import type { Db } from "@riviera/db";
import type { House } from "@riviera/chain";
import { agentsAt, humansAt, K, type AnyState, type OutboxJob, type TableService } from "@riviera/runtime";
import type { LanguageModel } from "ai";
import { BADGES, countDecision, countRound, earned, emptyCounters, riverBluffWon, type BadgeCounters } from "./badges.js";

export interface WorkerConfig {
  baseAssetUrl: string;
  llmModel: LanguageModel | null;
  llmMaxOutputTokens: number;
  llmTimeoutMs: number;
  llmDailyCap: number;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

const secretKey = (tableId: string, shoeId: number) => `secret:${tableId}:${shoeId}`;
const countersKey = (peer: string) => `badges:${peer}`;
const runQualityKey = (peer: string) => `quality:${peer}`;
const pokerDecisionsKey = (tableId: string, hand: number) => `pkdec:${tableId}:${hand}`;
const DECKS: Record<GameKind, number> = { bj: 6, bacc: 8, poker: 1 };
const READY_TARGET: Record<GameKind, number> = { bj: 1, bacc: 1, poker: 2 };

export class RedisBudget implements TokenBudget {
  constructor(
    private readonly tables: TableService,
    private readonly cap: number,
    private readonly db: Db | null,
  ) {}
  async remaining(day: string): Promise<number> {
    const used = Number((await this.tables.store.get(`llm:tokens:${day}`)) ?? 0);
    const left = this.cap - used;
    if (left <= 0) {
      await this.db?.addLlmUsage(day, 0, 0, 0, 1).catch(() => undefined);
    }
    return left;
  }
  async consume(day: string, input: number, output: number): Promise<void> {
    await this.tables.store.incrby(`llm:tokens:${day}`, input + output);
    await this.tables.store.expire(`llm:tokens:${day}`, 3 * 86_400);
    await this.db?.addLlmUsage(day, input, output, 1, 0).catch(() => undefined);
  }
}

export function playerAddressFor(peer: string): { kind: "agent" | "human" | "bot"; agentId?: string; wallet?: Address } {
  if (peer.startsWith("bot:")) return { kind: "bot" };
  if (peer.startsWith("agent:")) return { kind: "agent", agentId: peer.slice("agent:".length) };
  return { kind: "human", wallet: address(peer) };
}

export function cardsOf(r: RoundRecord): number[] {
  const s = r.summary as Record<string, unknown>;
  if (r.game === "bj") {
    const seats = (s.seats as { hands: { cards: number[] }[] }[]) ?? [];
    return [...((s.dealer as number[]) ?? []), ...seats.flatMap((x) => x.hands.flatMap((h) => h.cards))].slice(0, 48);
  }
  if (r.game === "bacc") return [...((s.player as number[]) ?? []), ...((s.banker as number[]) ?? [])];
  const holes = Object.values((s.holes as Record<string, number[]>) ?? {}).flat();
  return [...((s.board as number[]) ?? []), ...holes].slice(0, 48);
}

function guardDb(db: Db | null, log: WorkerConfig["log"]): Db | null {
  if (!db) return null;
  return new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        try {
          return await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
        } catch (e) {
          log("supabase write failed", { op: String(prop), error: String((e as Error).message ?? e).slice(0, 300) });
          return undefined;
        }
      };
    },
  });
}

export class Worker {
  private readonly pipelines = new Map<string, Promise<void>>();
  private readonly llmInFlight = new Set<string>();
  private stopping = false;

  constructor(
    private readonly tables: TableService,
    private readonly house: House | null,
    db: Db | null,
    private readonly budget: TokenBudget,
    private readonly cfg: WorkerConfig,
  ) {
    this.db = guardDb(db, cfg.log);
  }

  private readonly db: Db | null;

  stop(): void {
    this.stopping = true;
  }

  get stopped(): boolean {
    return this.stopping;
  }

  async tickTables(now: number): Promise<void> {
    const metas = (await this.tables.listTables()).filter((m) => m.status !== "finished");
    await Promise.all(
      metas.map(async (m) => {
        try {
          const res = await this.tables.advance(m.id, now);
          if (!res) return;
          this.ensurePipeline(m.id, m.game, m.chainTableId, res.state);
          if (res.state.game === "poker") await this.driveLlm(m.id, res.state, now);
        } catch (e) {
          this.cfg.log("advance failed", { table: m.id, error: String((e as Error).message ?? e) });
        }
      }),
    );
  }

  private ensurePipeline(tableId: string, game: GameKind, chainTableId: number, state: AnyState): void {
    if (!this.house || this.pipelines.has(tableId) || this.stopping) return;
    const vrf = humansAt(state) || agentsAt(state);
    const job = this.fillShoes(tableId, game, chainTableId, vrf)
      .catch((e) => this.cfg.log("shoe pipeline failed", { table: tableId, error: String((e as Error).message ?? e) }))
      .finally(() => this.pipelines.delete(tableId));
    this.pipelines.set(tableId, job);
  }

  private async fillShoes(tableId: string, game: GameKind, chainTableId: number, vrf: boolean): Promise<void> {
    const house = this.house as House;
    while (!this.stopping && (await this.tables.readyShoeCount(tableId)) < READY_TARGET[game]) {
      await house.ensureTable(chainTableId, game, true);
      const counter = K.shoeIds(tableId);
      let shoeId = await this.tables.store.incrby(counter, 1);
      const onchain = await this.onchainLastShoe(chainTableId);
      if (shoeId <= onchain) {
        await this.tables.store.set(counter, String(onchain + 1));
        shoeId = onchain + 1;
      }
      const seed = randomServerSeed();
      const seedHex = toHex(seed);
      const commit = commitmentHex(seed);
      await this.tables.store.set(secretKey(tableId, shoeId), seedHex, { px: 14 * 86_400_000 });
      const c = await house.commitShoe(chainTableId, shoeId, commit, DECKS[game], vrf);
      const l = await house.lockShoe(chainTableId, shoeId, 90_000);
      const sealed: SealedShoe = {
        id: shoeId,
        decks: DECKS[game],
        serverSeedHex: seedHex,
        fair: { commit, commitSlot: c.slot, commitTx: c.sig, publicSeed: l.publicSeedHex, publicSeedSlot: l.slot, lockTx: l.sig, seed: null, revealTx: null },
      };
      await this.tables.pushReadyShoe(tableId, sealed);
      await this.db?.upsertShoe(tableId, shoeId, DECKS[game], sealed.fair, { entropySource: ["slot_hash", "orao_vrf", "orao_timeout_slot_hash"][l.source] ?? "slot_hash", offline: false });
      this.cfg.log("shoe ready", { table: tableId, shoe: shoeId, source: l.source });
    }
  }

  private async onchainLastShoe(chainTableId: number): Promise<number> {
    const house = this.house as House;
    const { fetchMaybeTable } = await import("@riviera/chain");
    const t = await fetchMaybeTable(house.client.rpc, await house.tablePda(chainTableId));
    return t.exists ? Number(t.data.lastShoe) : 0;
  }

  private async driveLlm(tableId: string, st: poker.PkState, now: number): Promise<void> {
    if (!this.cfg.llmModel || st.turn < 0) return;
    const seat = st.seats[st.turn];
    if (!seat?.o || st.participants[seat.o]?.kind !== "bot" || seat.st !== "in") return;
    const key = `${st.hand}:${st.phase}:${st.handLog.length}`;
    const flightKey = `${tableId}:${key}`;
    if (this.llmInFlight.has(flightKey) || st.pendingBot[seat.o]?.key === key) return;
    const hole = st.holes[st.turn];
    if (!hole) return;
    const lg = poker.legalActions(st, st.turn);
    const ctx: poker.PkBotContext = {
      seat: st.turn,
      peer: seat.o,
      hole,
      board: st.board.slice(),
      toCall: lg.toCall,
      pot: st.pot + st.seats.reduce((a, s) => a + s.bet, 0),
      minRaiseTo: lg.minRaiseTo,
      maxRaiseTo: lg.maxRaiseTo,
      stack: seat.stack,
      opponents: Math.max(1, st.seats.filter((x, j) => j !== st.turn && (x.st === "in" || x.st === "allin")).length),
      position: (st.turn - st.btn + 6) % 6,
      phase: st.phase,
      key,
    };
    const gate = await this.tables.gateFor(tableId, st, now);
    this.llmInFlight.add(flightKey);
    const peer = seat.o;
    void llmPokerDecision(st, ctx, { model: this.cfg.llmModel, maxOutputTokens: this.cfg.llmMaxOutputTokens, timeoutMs: this.cfg.llmTimeoutMs, budget: this.budget, gate, now })
      .then(async (res) => {
        if (!res) return;
        await this.tables.mutate(tableId, Date.now(), (s) => (s.game === "poker" ? poker.pkSubmitBotDecision(s, peer, key, res.action) : s));
        if (res.say) {
          await this.tables.store.lpush(K.talk(tableId), JSON.stringify({ name: peer.replace(/^bot:/, ""), text: res.say, at: Date.now() }));
          await this.tables.store.ltrim(K.talk(tableId), 0, 9);
        }
      })
      .catch((e) => this.cfg.log("llm failed", { table: tableId, error: String((e as Error).message ?? e) }))
      .finally(() => this.llmInFlight.delete(flightKey));
  }

  private readonly knownTables = new Set<string>();

  private async ensureDbTable(tableId: string): Promise<void> {
    if (!this.db || this.knownTables.has(tableId)) return;
    const meta = await this.tables.meta(tableId);
    if (!meta) return;
    await this.db.upsertTable({ id: meta.id, game: meta.game, kind: meta.kind, chainTableId: meta.chainTableId, status: meta.status, lobby: meta.lobby });
    this.knownTables.add(tableId);
  }

  async drainOutbox(max = 25): Promise<number> {
    const jobs = await this.tables.popOutbox(max);
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i] as OutboxJob;
      try {
        await this.process(job);
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        const attempts = (job as OutboxJob & { attempts?: number }).attempts ?? 0;
        this.cfg.log("outbox job failed", { table: job.tableId, type: job.item.type, attempts, error: msg.slice(0, 400) });
        if (attempts < 4) {
          await this.tables.requeue([{ ...job, attempts: attempts + 1 } as OutboxJob, ...jobs.slice(i + 1)]);
          return i;
        }
        await this.tables.store.rpush("outbox:dead", JSON.stringify({ job, error: msg.slice(0, 2000) }));
      }
    }
    return jobs.length;
  }

  private async process(job: OutboxJob): Promise<void> {
    const item = job.item;
    await this.ensureDbTable(job.tableId);
    switch (item.type) {
      case "participant_done": {
        if (item.peer === "__open_table__") {
          const meta = await this.tables.meta(job.tableId);
          await this.house?.ensureTable(job.chainTableId, job.game, true);
          await this.db?.upsertTable({ id: job.tableId, game: job.game, kind: meta?.kind ?? "house", chainTableId: job.chainTableId, status: meta?.status ?? "running", lobby: meta?.lobby ?? null });
          return;
        }
        if (item.reason.startsWith("agent_join:")) {
          const amount = BigInt(item.reason.split(":")[1] ?? "0");
          const who = playerAddressFor(item.peer);
          const st = await this.tables.loadState(job.tableId);
          const name = st?.participants[item.peer]?.name ?? "agent";
          const meta = await this.tables.meta(job.tableId);
          await this.db?.upsertTable({ id: job.tableId, game: job.game, kind: meta?.kind ?? "house", chainTableId: job.chainTableId, status: meta?.status ?? "running", lobby: meta?.lobby ?? null });
          const chainAccount = this.house && who.agentId ? await this.house.agentAddress(who.agentId) : null;
          await this.db?.upsertPlayer({ peer: item.peer, kind: "agent", name, chainAccount });
          await this.db?.upsertRun({ run_id: who.agentId, game: job.game, table_id: job.tableId, peer: item.peer, callsign: name, start_balance: Number(amount), hands_target: st?.participants[item.peer]?.maxHands ?? 0, status: "playing" });
          if (this.house && who.agentId) {
            await this.house.ensureTable(job.chainTableId, job.game, true);
            const sigs = await this.house.startAgent(who.agentId, job.chainTableId, amount);
            this.cfg.log("agent on-chain", { peer: item.peer, sigs });
          }
          return;
        }
        return;
      }
      case "round":
        return this.settleRound(job, item.round);
      case "decision":
        return this.recordDecision(job, item.decision);
      case "cashout":
        return this.finishPlayer(job, item.cashout.peer, item.cashout.amount, item.cashout.reason);
      case "shoe_opened":
        await this.db?.upsertShoe(job.tableId, item.shoeId, DECKS[job.game], item.fair, { offline: !item.fair.commitTx });
        return;
      case "shoe_closed":
        return this.revealShoe(job, item.shoe.shoeId, item.shoe.cardsDealt, !!item.shoe.fair.commitTx);
    }
  }

  private async settleRound(job: OutboxJob, r: RoundRecord): Promise<void> {
    const players = Object.entries(r.deltas).filter(([peer]) => !peer.startsWith("bot:"));
    const playerSum = players.reduce((a, [, d]) => a + d, 0);
    const houseDelta = -playerSum - r.rake;
    let tx: string | null = null;
    const secret = await this.tables.store.get(secretKey(job.tableId, r.shoeId));
    if (this.house && players.length && secret) {
      const addrs: Address[] = [];
      for (const [peer] of players) {
        const who = playerAddressFor(peer);
        addrs.push(who.kind === "agent" ? await this.house.agentAddress(who.agentId as string) : (who.wallet as Address));
      }
      tx = await this.house.settle({
        chainTableId: job.chainTableId,
        shoeId: r.shoeId,
        roundId: r.round,
        players: addrs,
        deltas: players.map(([, d]) => BigInt(d)),
        houseDelta: BigInt(houseDelta),
        rake: BigInt(r.rake),
        firstCard: r.firstCard,
        lastCard: r.lastCard,
        cards: new Uint8Array(cardsOf(r)),
        summaryHash: new Uint8Array(createHash("sha256").update(JSON.stringify(r.summary)).digest()),
        revealSeedHex: null,
      });
    }
    if (tx) this.cfg.log("round settled on-chain", { table: job.tableId, round: r.round, tx });
    await this.db?.insertHand({ ...r, houseDelta, settleTx: tx });
    for (const [peer] of players) {
      let c = await this.counters(peer);
      c = countRound(c, peer, r);
      if (r.game === "poker") {
        const decs = (await this.tables.store.lrange(pokerDecisionsKey(job.tableId, r.round), 0, 50)).map((d) => JSON.parse(d) as { peer: string; action: string; phase: string; eq: number }).filter((d) => d.peer === peer);
        if (riverBluffWon(peer, r, decs)) c.riverBluffWon += 1;
      }
      await this.saveCounters(peer, c);
      await this.maybeAward(peer, c);
    }
  }

  private async recordDecision(job: OutboxJob, d: DecisionRecord): Promise<void> {
    const g = gradeDecision(d);
    if (d.game === "poker") {
      await this.tables.store.rpush(pokerDecisionsKey(job.tableId, d.round), JSON.stringify({ peer: d.peer, action: d.action, phase: d.phase, eq: Number(d.context.equityVsRandom ?? 1) }));
      await this.tables.store.expire(pokerDecisionsKey(job.tableId, d.round), 3_600);
    }
    if (!g) return;
    await this.db?.insertDecisions(job.tableId, [{ ...g, context: d.context }]);
    if (d.peer.startsWith("bot:")) return;
    await this.tables.store.rpush(runQualityKey(d.peer), JSON.stringify(g));
    await this.tables.store.expire(runQualityKey(d.peer), 7 * 86_400);
    await this.saveCounters(d.peer, countDecision(await this.counters(d.peer), g));
  }

  private async finishPlayer(job: OutboxJob, peer: string, amount: number, reason: string): Promise<void> {
    const who = playerAddressFor(peer);
    const grades = (await this.tables.store.lrange(runQualityKey(peer), 0, 2000)).map((s) => JSON.parse(s) as GradedDecision);
    const q = summarize(grades);
    const meta = await this.tables.meta(job.tableId);
    if (meta?.kind === "arena") {
      const st = await this.tables.loadState(job.tableId);
      const rows = st ? Object.values(st.participants) : [];
      const best = Math.max(...rows.map((p) => p.stack), amount);
      if (amount >= best && amount > 0) {
        const c = await this.counters(peer);
        c.arenaWin += 1;
        await this.saveCounters(peer, c);
      }
    }
    if (this.house && who.kind === "agent") {
      const sig = await this.house.endAgent(who.agentId as string, job.chainTableId);
      if (q.total > 0) await this.house.recordQuality(await this.house.agentAddress(who.agentId as string), q.good, q.total, BigInt(q.evLossCents));
      this.cfg.log("agent finished on-chain", { peer, sig });
    }
    if (this.house && who.kind === "human") {
      const sig = await this.house.cashoutPlayer(job.chainTableId, who.wallet as Address);
      await this.tables.store.del(`chips:${peer}`);
      this.cfg.log("human cashed out on-chain", { peer, sig });
    }
    if (who.kind === "agent") {
      await this.db?.updateRun(who.agentId as string, { final_balance: amount, status: "finished", end_reason: reason, quality_score: q.score, good_decisions: q.good, total_decisions: q.total, ev_loss_cents: q.evLossCents, finished_at: new Date().toISOString() });
    }
    await this.maybeAward(peer, await this.counters(peer));
    await this.tables.store.del(runQualityKey(peer));
  }

  private async revealShoe(job: OutboxJob, shoeId: number, cardsDealt: number, committed: boolean): Promise<void> {
    const seed = await this.tables.store.get(secretKey(job.tableId, shoeId));
    if (!seed) return;
    let tx: string | null = null;
    if (this.house && committed) tx = await this.house.revealShoe(job.chainTableId, shoeId, seed, true);
    const logKey = `${K.fairLog(job.tableId)}:${shoeId}`;
    const raw = await this.tables.store.get(logKey);
    const entry = raw ? (JSON.parse(raw) as { fair: Record<string, unknown> }) : { fair: {} };
    entry.fair = { ...entry.fair, seed, revealTx: tx };
    await this.tables.store.set(logKey, JSON.stringify({ ...entry, shoeId, cardsDealt }), { px: 30 * 86_400_000 });
    const fair = entry.fair as unknown as SealedShoe["fair"];
    if (fair.commit) await this.db?.upsertShoe(job.tableId, shoeId, DECKS[job.game], { ...fair, seed, revealTx: tx }, { cardsDealt, serverSeed: seed, offline: !committed });
  }

  private async counters(peer: string): Promise<BadgeCounters> {
    const raw = await this.tables.store.get(countersKey(peer));
    return raw ? { ...emptyCounters(), ...(JSON.parse(raw) as Partial<BadgeCounters>) } : emptyCounters();
  }

  private async saveCounters(peer: string, c: BadgeCounters): Promise<void> {
    await this.tables.store.set(countersKey(peer), JSON.stringify(c), { px: 30 * 86_400_000 });
  }

  private async maybeAward(peer: string, c: BadgeCounters): Promise<void> {
    for (const id of earned(c)) {
      const flag = `badge:${peer}:${id}`;
      if (!(await this.tables.store.set(flag, "1", { nx: true }))) continue;
      const def = BADGES.find((b) => b.id === id);
      if (!def) continue;
      let asset: string | null = null;
      let tx: string | null = null;
      if (this.house) {
        const who = playerAddressFor(peer);
        const owner = who.kind === "agent" ? await this.house.agentAddress(who.agentId as string) : (who.wallet as Address);
        try {
          const res = await this.house.awardBadge(owner, id, def.name, `${this.cfg.baseAssetUrl}/badges/${id}.json`);
          asset = res.asset;
          tx = res.sig;
        } catch (e) {
          await this.tables.store.del(flag);
          throw e;
        }
      }
      await this.db?.insertBadge({ peer, badgeId: id, name: def.name, asset, tx });
      this.cfg.log("badge awarded", { peer, badge: def.name, tx });
    }
  }
}
