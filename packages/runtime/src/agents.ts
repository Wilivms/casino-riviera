import { createHash, randomBytes } from "node:crypto";
import { bj, GameError, poker, type GameKind } from "@riviera/engine";
import { agentTableView, BACC_BET_CHOICES, BJ_BET_CHOICES } from "./agentview.js";
import { fillArenaBots, type AnyAction, type AnyState, type ArenaLobby, type TableMeta } from "./games.js";
import { K, type OutboxJob, type TableService } from "./service.js";

export const DEFAULT_HANDS = 20;
export const MAX_HANDS = 60;
export const AGENT_BANKROLL = 100_000;
export const WAIT_MS = 7_000;

export interface RunRecord {
  runId: string;
  game: GameKind;
  tableId: string;
  peer: string;
  callsign: string;
  startBalance: number;
  hands: number;
  turn: number;
  lastAction: { turn: number; action: string; key: string } | null;
  status: "waiting" | "playing" | "finished";
  endReason: string | null;
  finalBalance: number | null;
  createdAt: number;
  finishedAt: number | null;
}

export interface StartBody {
  agentName?: string;
  callsign?: string;
  world?: string;
  hands?: number | string;
  mode?: string;
  sb?: number | string;
  bb?: number | string;
  startStack?: number | string;
  seats?: number | string;
  toStart?: number | string;
  bots?: boolean | string;
}

export class AgentError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const runKey = (runId: string) => `run:${runId}`;
const apiKeyKey = (apiKey: string) => `apikey:${sha(apiKey)}`;
const finalKey = (runId: string) => `run:${runId}:final`;
const worldRuns = (tableId: string) => `world:${tableId}:runs`;
const RUN_TTL_MS = 30 * 86_400_000;

const int = (v: unknown, def: number, min: number, max: number): number => {
  const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : def;
};
const bool = (v: unknown, def: boolean): boolean => (v === true || v === "true" ? true : v === false || v === "false" ? false : def);

export interface AgentServiceOptions {
  sleep?: (ms: number) => Promise<void>;
}

export class AgentService {
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly tables: TableService,
    opts: AgentServiceOptions = {},
  ) {
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private get store() {
    return this.tables.store;
  }

  async saveRun(run: RunRecord): Promise<void> {
    await this.store.set(runKey(run.runId), JSON.stringify(run), { px: RUN_TTL_MS });
  }

  async getRun(runId: string): Promise<RunRecord | null> {
    const raw = await this.store.get(runKey(runId));
    return raw ? (JSON.parse(raw) as RunRecord) : null;
  }

  async runForKey(apiKey: string | null): Promise<RunRecord> {
    if (!apiKey) throw new AgentError(401, "missing Authorization: Bearer <apiKey> header; call start first");
    const runId = await this.store.get(apiKeyKey(apiKey));
    const run = runId ? await this.getRun(runId) : null;
    if (!run) throw new AgentError(401, "unknown apiKey: start a new run");
    return run;
  }

  private async enqueue(job: Omit<OutboxJob, "at">): Promise<void> {
    await this.store.rpush(K.outbox, JSON.stringify({ ...job, at: Date.now() }));
  }

  private async pickWorld(game: GameKind, world: string | undefined, body: StartBody, now: number): Promise<TableMeta> {
    if (world && world.trim()) {
      const meta = await this.tables.meta(world.trim());
      if (!meta) throw new AgentError(404, `world ${world} does not exist; leave world empty to open a new one`);
      if (meta.game !== game) throw new AgentError(400, `world ${world} is a ${meta.game} table, not ${game}`);
      if (meta.status === "finished") throw new AgentError(409, `world ${world} is over; leave world empty to open a new one`);
      if (meta.kind === "arena" && meta.status !== "waiting") throw new AgentError(409, `arena ${world} has already started; open a new one`);
      return meta;
    }
    if (game !== "poker") {
      await this.tables.ensureHouseTables(now);
      const all = (await this.tables.listTables()).filter((t) => t.game === game && t.status !== "finished");
      for (const t of all) {
        const st = await this.tables.loadState(t.id);
        const agents = st ? Object.values(st.participants).filter((p) => p.kind !== "bot" && (p.status === "seated" || p.status === "waiting")).length : 5;
        if (agents < 4) return t;
      }
      const meta: TableMeta = { id: `${game}-${(await this.tables.nextChainTableId()).toString(36)}`, game, kind: "house", chainTableId: await this.tables.nextChainTableId(), createdAt: now, status: "running", lobby: null, bjMode: body.mode === "real" ? "real" : "fast" };
      await this.tables.createTable(meta, now, { bjMode: meta.bjMode });
      await this.enqueue({ tableId: meta.id, game, chainTableId: meta.chainTableId, item: { type: "participant_done", peer: "__open_table__", reason: "open_table", at: now } });
      return meta;
    }
    const lobby: ArenaLobby = {
      bb: int(body.bb, 2, 1, 50) * 100,
      sb: 0,
      startStack: int(body.startStack, 400, 40, 5000) * 100,
      seats: int(body.seats, 6, 2, 6),
      toStart: int(body.toStart, 1, 1, 6),
      bots: bool(body.bots, true),
      hands: int(body.hands, DEFAULT_HANDS, 1, MAX_HANDS),
    };
    lobby.sb = Math.max(100, Math.floor(lobby.bb / 2 / 100) * 100);
    lobby.toStart = Math.min(lobby.toStart, lobby.seats);
    const chainTableId = await this.tables.nextChainTableId();
    const meta: TableMeta = { id: `pk-${chainTableId.toString(36)}`, game: "poker", kind: "arena", chainTableId, createdAt: now, status: "waiting", lobby };
    await this.tables.createTable(meta, now, { lobby, fillBots: false });
    await this.enqueue({ tableId: meta.id, game: "poker", chainTableId, item: { type: "participant_done", peer: "__open_table__", reason: "open_table", at: now } });
    return meta;
  }

  async start(game: GameKind, body: StartBody, now: number): Promise<{ apiKey: string; runId: string; worldId: string; state: Record<string, unknown> }> {
    const callsign = String(body.callsign ?? body.agentName ?? "Byte").slice(0, 40).trim() || "Byte";
    const meta = await this.pickWorld(game, body.world, body, now);
    const runId = `run_${randomBytes(9).toString("base64url")}`;
    const apiKey = randomBytes(24).toString("base64url");
    const peer = `agent:${runId}`;
    const hands = meta.lobby ? meta.lobby.hands : int(body.hands, DEFAULT_HANDS, 1, MAX_HANDS);
    const bankroll = meta.lobby ? meta.lobby.startStack : AGENT_BANKROLL;
    try {
      await this.tables.seat(meta.id, { peer, kind: "agent", name: callsign, stack: bankroll, maxHands: hands, botId: null }, bankroll, now);
    } catch (e) {
      throw new AgentError(409, e instanceof Error ? e.message : String(e));
    }
    const run: RunRecord = {
      runId,
      game,
      tableId: meta.id,
      peer,
      callsign,
      startBalance: bankroll,
      hands,
      turn: 0,
      lastAction: null,
      status: meta.status === "waiting" ? "waiting" : "playing",
      endReason: null,
      finalBalance: null,
      createdAt: now,
      finishedAt: null,
    };
    await this.saveRun(run);
    await this.store.set(apiKeyKey(apiKey), runId, { px: RUN_TTL_MS });
    await this.store.sadd(worldRuns(meta.id), runId);
    await this.enqueue({ tableId: meta.id, game, chainTableId: meta.chainTableId, item: { type: "participant_done", peer, reason: `agent_join:${bankroll}`, at: now } });
    if (meta.kind === "arena" && meta.lobby) await this.maybeStartArena(meta, now);
    return { apiKey, runId, worldId: meta.id, state: await this.state(run, now) };
  }

  private async maybeStartArena(meta: TableMeta, now: number): Promise<void> {
    if (!meta.lobby || meta.status !== "waiting") return;
    const st = await this.tables.loadState(meta.id);
    if (!st || st.game !== "poker") return;
    const agents = Object.values(st.participants).filter((p) => p.kind === "agent" && p.status === "seated").length;
    if (agents < meta.lobby.toStart) return;
    const lobby = meta.lobby;
    if (lobby.bots) await this.tables.mutate(meta.id, now, (s) => fillArenaBots(s as poker.PkState, lobby, now));
    await this.tables.saveMeta({ ...meta, status: "running" });
    for (const id of await this.store.smembers(worldRuns(meta.id))) {
      const r = await this.getRun(id);
      if (r && r.status === "waiting") await this.saveRun({ ...r, status: "playing" });
    }
  }

  private async refresh(run: RunRecord, state: AnyState, now: number): Promise<RunRecord> {
    const p = state.participants[run.peer];
    if (run.status === "finished") return run;
    const meta = await this.tables.meta(run.tableId);
    let status: RunRecord["status"] = meta?.status === "waiting" ? "waiting" : "playing";
    let next = run;
    if (!p || p.status === "finished" || p.status === "left") {
      status = "finished";
      const final = p ? p.stack + (state.game === "poker" ? 0 : 0) : 0;
      next = { ...run, status, endReason: p?.endReason ?? "left", finalBalance: final, finishedAt: now };
      await this.saveRun(next);
      await this.finishWorldIfDone(run.tableId, now);
      return next;
    }
    if (status !== run.status) {
      next = { ...run, status };
      await this.saveRun(next);
    }
    return next;
  }

  private async finishWorldIfDone(tableId: string, now: number): Promise<void> {
    const meta = await this.tables.meta(tableId);
    if (!meta || meta.kind !== "arena" || meta.status === "finished") return;
    const runs = await Promise.all((await this.store.smembers(worldRuns(tableId))).map((id) => this.getRun(id)));
    if (runs.every((r) => !r || r.status === "finished")) {
      await this.tables.saveMeta({ ...meta, status: "finished" });
      void now;
    }
  }

  private balanceOf(run: RunRecord, state: AnyState): number {
    if (run.finalBalance !== null) return run.finalBalance;
    const p = state.participants[run.peer];
    if (!p) return 0;
    if (state.game === "poker") {
      const i = poker.seatIndexOf(state, run.peer);
      const s = i >= 0 ? state.seats[i] : undefined;
      return p.stack + (s ? s.stack + s.bet : 0);
    }
    const inPlay = state.seats.filter((s) => s.o === run.peer).reduce((a, s) => a + (state.phase === "done" ? 0 : s.stk), 0);
    return p.stack + inPlay;
  }

  private async roster(run: RunRecord, state: AnyState): Promise<Record<string, unknown>[]> {
    const runs = (await Promise.all((await this.store.smembers(worldRuns(run.tableId))).map((id) => this.getRun(id)))).filter((r): r is RunRecord => !!r);
    const rows = runs.map((r) => ({ id: r.peer, name: r.callsign, score: Math.round(this.balanceOf(r, state)) / 100, self: r.runId === run.runId, done: r.status === "finished", kind: "agent" }));
    for (const p of Object.values(state.participants)) {
      if (p.kind === "agent" || (p.status !== "seated" && p.status !== "waiting")) continue;
      let stack = p.stack;
      if (state.game === "poker") {
        const i = poker.seatIndexOf(state, p.peer);
        stack = i >= 0 ? state.seats[i]!.stack + state.seats[i]!.bet : 0;
      }
      rows.push({ id: p.peer, name: p.name, score: Math.round(stack) / 100, self: false, done: false, kind: p.kind });
    }
    rows.sort((a, b) => b.score - a.score);
    return rows.map((r, i) => ({ ...r, rank: i + 1 }));
  }

  async state(run: RunRecord, now: number): Promise<Record<string, unknown>> {
    if (run.status === "finished") {
      const final = await this.store.get(finalKey(run.runId));
      if (final) return JSON.parse(final) as Record<string, unknown>;
    }
    const st = await this.tables.loadState(run.tableId);
    if (!st) throw new AgentError(410, "this table no longer exists");
    const current = await this.refresh(run, st, now);
    const meta = await this.tables.meta(run.tableId);
    const view = agentTableView(st, run.peer, now);
    const balance = this.balanceOf(current, st);
    const p = st.participants[run.peer];
    const done = current.status === "finished";
    const fair = this.tables.fairEnvelope(run.tableId, st);
    const talk = (await this.store.lrange(K.talk(run.tableId), 0, 4)).map((t) => JSON.parse(t) as { name: string; text: string });
    const out: Record<string, unknown> = {
      game: run.game,
      runId: run.runId,
      worldId: run.tableId,
      callsign: run.callsign,
      status: done ? "finished" : current.status,
      endReason: current.endReason,
      turn: current.turn,
      handsPlayed: p?.handsPlayed ?? current.hands,
      handsTarget: current.hands,
      balance: Math.round(balance) / 100,
      startBalance: current.startBalance / 100,
      profit: Math.round(balance - current.startBalance) / 100,
      canAct: !done && view.yourTurn,
      legalActions: done ? [] : view.legalActions,
      message: done ? `Run over (${current.endReason}). Final balance ${Math.round(balance) / 100} CHIP.` : view.message,
      phase: view.phase,
      table: view.table,
      arena: meta?.kind === "arena" ? { phase: meta.status === "waiting" ? "waiting" : meta.status, seats: meta.lobby?.seats, toStart: meta.lobby?.toStart } : null,
      roster: await this.roster(current, st),
      tableTalk: talk,
      fair: { shoeId: fair.shoeId, commitment: fair.commit, committedOnChain: !!fair.commitTx, verifyUrl: fair.verifyUrl },
      watchUrl: `${this.tables.opts.baseUrl}/watch/${run.game}/${run.runId}`,
    };
    if (done) {
      out.result = { win: balance > current.startBalance, score: Math.round(balance) / 100, profit: Math.round(balance - current.startBalance) / 100, endReason: current.endReason };
      await this.store.set(finalKey(run.runId), JSON.stringify(out), { px: RUN_TTL_MS });
    }
    return out;
  }

  private toEngine(run: RunRecord, st: AnyState, action: string, params: Record<string, unknown>): AnyAction | "wait" | "leave" {
    if (action === "wait") return "wait";
    if (action === "leave_table") return "leave";
    if (run.game === "bj") {
      const map: Record<string, bj.BjAction["a"]> = { hit: "hit", stand: "stand", double: "dbl", split: "split", surrender: "sur", insurance: "ins", no_insurance: "noins", even_money: "even" };
      if (action === "bet") {
        const amt = Number(params.amount);
        if (!BJ_BET_CHOICES.includes(amt)) throw new AgentError(400, `amount must be one of ${BJ_BET_CHOICES.join(", ")}`);
        const side = (v: unknown) => (v === undefined || v === "" || v === null ? 0 : Math.max(0, Math.round(Number(v))) * 100);
        return { a: "place", main: amt * 100, pairs: side(params.pairs), t213: side(params.twenty_one_plus_three) };
      }
      const a = map[action];
      if (!a) throw new AgentError(400, `unknown action ${action}`);
      return { a } as bj.BjAction;
    }
    if (run.game === "bacc") {
      if (action !== "bet") throw new AgentError(400, `unknown action ${action}`);
      const keys = ["player", "banker", "tie", "player_pair", "banker_pair", "dragon_player", "dragon_banker"];
      const bets = keys.map((k) => {
        const v = params[k];
        if (v === undefined || v === "" || v === null) return 0;
        const n = Number(v);
        if (!BACC_BET_CHOICES.includes(n)) throw new AgentError(400, `${k} must be one of ${BACC_BET_CHOICES.join(", ")}`);
        return n * 100;
      });
      return { a: "place", bets: bets as [number, number, number, number, number, number, number] };
    }
    switch (action) {
      case "fold":
      case "check":
      case "call":
        return { a: action };
      case "all_in":
        return { a: "allin" };
      case "raise": {
        const to = Number(params.to);
        if (!Number.isFinite(to) || to <= 0) throw new AgentError(400, "raise needs to: the total amount of your bet on this street, in CHIP");
        return { a: "raise", to: Math.round(to * 100) };
      }
      default:
        void st;
        throw new AgentError(400, `unknown action ${action}`);
    }
  }

  private needsMe(st: AnyState, run: RunRecord, now: number): boolean {
    return agentTableView(st, run.peer, now).yourTurn;
  }

  async act(apiKey: string | null, body: { action?: string; params?: Record<string, unknown>; turn?: unknown; [k: string]: unknown }, nowFn: () => number): Promise<{ status: number; body: Record<string, unknown> }> {
    let run = await this.runForKey(apiKey);
    const action = String(body.action ?? "");
    const params: Record<string, unknown> = { ...(body.params ?? {}), ...Object.fromEntries(Object.entries(body).filter(([k]) => !["action", "params", "turn"].includes(k))) };
    const turnRaw = body.turn ?? params.turn;
    const turn = turnRaw === undefined || turnRaw === "" || turnRaw === null ? null : Number(turnRaw);
    const key = JSON.stringify({ action, params });
    if (run.status === "finished") return { status: 200, body: { ...(await this.state(run, nowFn())), error: "this run is over; the final state is shown" } };
    if (turn !== null && Number.isFinite(turn) && action !== "wait") {
      if (turn === run.turn - 1 && run.lastAction?.key === key) {
        return { status: 200, body: { ...(await this.state(run, nowFn())), note: "this action was already applied; here is the current state" } };
      }
      if (turn !== run.turn) {
        return { status: 409, body: { ...(await this.state(run, nowFn())), error: `stale turn ${turn}: the current turn is ${run.turn}; read the state and act again` } };
      }
    }
    const st0 = await this.tables.loadState(run.tableId);
    if (!st0) throw new AgentError(410, "this table no longer exists");
    let engineAction: AnyAction | "wait" | "leave";
    try {
      engineAction = this.toEngine(run, st0, action, params);
    } catch (e) {
      return { status: 400, body: { ...(await this.state(run, nowFn())), error: e instanceof Error ? e.message : String(e) } };
    }
    if (engineAction === "wait") {
      const end = nowFn() + WAIT_MS;
      for (;;) {
        const res = await this.tables.advance(run.tableId, nowFn());
        const fresh = await this.getRun(run.runId);
        if (fresh) run = fresh;
        if (!res) break;
        const p = res.state.participants[run.peer];
        if (!p || p.status === "finished" || p.status === "left" || this.needsMe(res.state, run, nowFn()) || nowFn() >= end) break;
        await this.sleep(300);
      }
      return { status: 200, body: await this.state(run, nowFn()) };
    }
    try {
      if (engineAction === "leave") {
        await this.tables.leave(run.tableId, run.peer, nowFn(), "leave_table");
        const end = nowFn() + 8_000;
        for (;;) {
          const res = await this.tables.advance(run.tableId, nowFn());
          const p = res?.state.participants[run.peer];
          if (!p || p.status === "finished" || p.status === "left" || nowFn() >= end) break;
          await this.sleep(300);
        }
      } else {
        await this.tables.act(run.tableId, run.peer, engineAction, nowFn());
      }
    } catch (e) {
      const msg = e instanceof GameError || e instanceof Error ? e.message : String(e);
      return { status: 400, body: { ...(await this.state(run, nowFn())), error: msg } };
    }
    const latest = (await this.getRun(run.runId)) ?? run;
    const next = { ...latest, turn: latest.turn + 1, lastAction: { turn: latest.turn, action, key } };
    await this.saveRun(next);
    return { status: 200, body: await this.state(next, nowFn()) };
  }

  async runInfo(runId: string): Promise<{ tableId: string; game: GameKind; seat: number } | null> {
    const run = await this.getRun(runId);
    if (!run) return null;
    const st = await this.tables.loadState(run.tableId);
    const seat = st ? (st.game === "poker" ? poker.seatIndexOf(st, run.peer) : (st.participants[run.peer]?.seat ?? -1)) : -1;
    return { tableId: run.tableId, game: run.game, seat };
  }
}
