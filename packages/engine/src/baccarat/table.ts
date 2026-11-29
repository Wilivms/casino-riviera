import { baccaratValue, cardsChars, type Card } from "../cards.js";
import type { Cents } from "../money.js";
import { Rng, type RngState } from "../rng.js";
import { drawCard, openShoe, remaining, type Shoe } from "../shoe.js";
import {
  fail,
  MAX_STEPS_PER_ADVANCE,
  type AnimEvent,
  type Frame,
  type OutboxItem,
  type Participant,
  type ParticipantKind,
  type ShoeSupply,
} from "../table.js";
import type { HistEntry } from "./roads.js";
import { bankerDraws, exactEdges, points, resolveCoup, SPOTS, spotReturn, type CoupResult } from "./rules.js";

export const BACC_SEATS = 5;
export const BACC_CHIP_VALUES = [1, 5, 25, 100, 500, 1000] as const;
export const BACC_SPOT_MAX_CHIPS = [5000, 5000, 500, 200, 200, 200, 200] as const;
export const EDGES = exactEdges(8, false);
export const EDGES_NO_COMMISSION = exactEdges(8, true);

export type BcPhase = "betting" | "deal" | "done";
export type Bets7 = [Cents, Cents, Cents, Cents, Cents, Cents, Cents];

export interface BcGrade {
  a: string;
  best: string;
  ok: 0 | 1;
}

export interface BcSeatState {
  o: string | null;
  by: string | null;
  b: Bets7;
  stk: Cents;
  paid: Cents;
  rdy: 0 | 1;
  g: BcGrade | null;
}

export interface BcConfig {
  tableId: string;
  decks: number;
  minBet: Cents;
  spotMax: Bets7;
  reshuffleBelow: number;
  timeouts: Record<Exclude<ParticipantKind, "bot">, { bet: number }>;
  botOnlyBetWindowMs: number;
  botThinkMs: [number, number];
  maxIdleRounds: number;
  pace: number;
}

export interface BcState {
  game: "bacc";
  config: BcConfig;
  seq: number;
  round: number;
  phase: BcPhase;
  nc: 0 | 1;
  seats: BcSeatState[];
  p: Card[];
  k: Card[];
  pr: number;
  kr: number;
  res: CoupResult | null;
  deadline: number | null;
  nextAt: number;
  botAt: number | null;
  shoe: Shoe | null;
  shoeWanted: boolean;
  opened: boolean;
  hist: HistEntry[];
  q: Record<string, [number, number]>;
  roundFirstCard: number;
  participants: Record<string, Participant>;
  rng: RngState;
  lastTick: number;
  outbox: OutboxItem[];
  updatedAt: number;
}

export type BcAction =
  | { a: "bet"; s: number; k: number; amt: Cents }
  | { a: "place"; bets: Bets7 }
  | { a: "clr" }
  | { a: "deal" }
  | { a: "comm"; nc: 0 | 1 };

export interface BcHooks extends ShoeSupply {
  botBet(state: BcState, peer: string, seat: number): Bets7 | null;
}

export interface BcView {
  seq: number;
  round: number;
  phase: BcPhase;
  nc: 0 | 1;
  seats: { o: string | null; by: string | null; b: number[]; stk: number; paid: number; rdy: 0 | 1; g: BcGrade | null }[];
  p: string;
  k: string;
  pr: number;
  kr: number;
  res: CoupResult | null;
  cd: number;
  shoe: number;
  hist: HistEntry[];
  q: Record<string, [number, number]>;
}

export interface BcStepResult {
  state: BcState;
  frames: Frame<BcView>[];
}

export const DEFAULT_BC_CONFIG: Omit<BcConfig, "tableId"> = {
  decks: 8,
  minBet: 100,
  spotMax: BACC_SPOT_MAX_CHIPS.map((c) => c * 100) as Bets7,
  reshuffleBelow: 16,
  timeouts: { agent: { bet: 120_000 }, human: { bet: 20_000 } },
  botOnlyBetWindowMs: 8_000,
  botThinkMs: [500, 1200],
  maxIdleRounds: 3,
  pace: 1,
};

const zero7 = (): Bets7 => [0, 0, 0, 0, 0, 0, 0];
const blankSeat = (): BcSeatState => ({ o: null, by: null, b: zero7(), stk: 0, paid: 0, rdy: 0, g: null });

export function createBcTable(config: Partial<BcConfig> & { tableId: string }, rng: RngState, now: number, nc: 0 | 1 = 0): BcState {
  return {
    game: "bacc",
    config: { ...DEFAULT_BC_CONFIG, ...config },
    seq: 0,
    round: 1,
    phase: "betting",
    nc,
    seats: Array.from({ length: BACC_SEATS }, blankSeat),
    p: [],
    k: [],
    pr: 0,
    kr: 0,
    res: null,
    deadline: null,
    nextAt: now,
    botAt: null,
    shoe: null,
    shoeWanted: true,
    opened: false,
    hist: [],
    q: {},
    roundFirstCard: 0,
    participants: {},
    rng: new Rng(rng).state,
    lastTick: -1,
    outbox: [],
    updatedAt: now,
  };
}

class Ctx {
  readonly frames: Frame<BcView>[] = [];
  readonly rng: Rng;
  constructor(
    readonly st: BcState,
    public now: number,
    private readonly recordFrames = true,
  ) {
    this.rng = Rng.resume(st.rng);
  }
  pub(a: AnimEvent | null): void {
    this.st.seq += 1;
    this.st.updatedAt = this.now;
    if (this.recordFrames) this.frames.push({ seq: this.st.seq, at: this.now, a, S: bcView(this.st, this.now) });
  }
  later(ms: number): void {
    this.st.nextAt = this.at(ms);
  }
  at(ms: number): number {
    return this.now + Math.round(ms * this.st.config.pace);
  }
  finish(): BcStepResult {
    this.st.rng = this.rng.state;
    return { state: this.st, frames: this.frames };
  }
}

export function bcView(st: BcState, now: number): BcView {
  const hide = (cards: Card[], shown: number): string =>
    cards.map((c, i) => (i < shown ? cardsChars([c]) : "?")).join("");
  return {
    seq: st.seq,
    round: st.round,
    phase: st.phase,
    nc: st.nc,
    seats: st.seats.map((s) => ({
      o: s.o,
      by: s.by,
      b: s.b.map((x) => x / 100),
      stk: s.stk / 100,
      paid: s.paid / 100,
      rdy: s.rdy,
      g: s.g,
    })),
    p: hide(st.p, st.pr),
    k: hide(st.k, st.kr),
    pr: st.pr,
    kr: st.kr,
    res: st.res,
    cd: st.phase === "betting" && st.deadline !== null ? Math.max(0, Math.min(30, Math.ceil((st.deadline - now) / 1000))) : -1,
    shoe: st.shoe ? remaining(st.shoe) : st.config.decks * 52,
    hist: st.hist,
    q: st.q,
  };
}

const isBot = (st: BcState, peer: string | null): boolean => !!peer && st.participants[peer]?.kind === "bot";
const nonBotSeated = (st: BcState): Participant[] =>
  Object.values(st.participants).filter((p) => p.kind !== "bot" && p.status === "seated");
const seatsOf = (st: BcState, peer: string): number[] =>
  st.seats.flatMap((s, i) => (s.o === peer ? [i] : []));

function credit(st: BcState, peer: string, amount: Cents): void {
  const p = st.participants[peer];
  if (p) p.stack += amount;
}

export function bcSeatParticipant(
  stIn: BcState,
  p: Omit<Participant, "seat" | "status" | "joinedAt" | "lastActionAt" | "leaving" | "handsPlayed" | "idleRounds" | "endReason" | "startStack">,
  now: number,
  preferredSeat?: number,
): BcStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const existing = st.participants[p.peer];
  if (existing && (existing.status === "seated" || existing.status === "waiting")) fail("already_seated", "this player is already at the table");
  const reserved = new Set(
    Object.values(st.participants)
      .filter((x) => x.status === "seated" || x.status === "waiting")
      .map((x) => x.seat),
  );
  const order = preferredSeat !== undefined ? [preferredSeat, 1, 3, 0, 2, 4] : p.kind === "bot" ? [0, 2, 4, 1, 3] : [1, 3, 0, 2, 4];
  let seat = order.find((i) => i >= 0 && i < BACC_SEATS && !reserved.has(i)) ?? -1;
  if (seat < 0) {
    if (p.kind === "bot") fail("table_full", "no free seat for a bot");
    const bot = Object.values(st.participants).find((x) => x.kind === "bot" && x.status === "seated" && !x.leaving);
    if (!bot) fail("table_full", "all five seats are taken by players; try another table");
    bot.leaving = true;
    seat = bot.seat;
  }
  const now_ok = st.phase === "betting" && st.seats[seat]!.o === null;
  st.participants[p.peer] = {
    ...p,
    seat,
    status: now_ok ? "seated" : "waiting",
    joinedAt: now,
    lastActionAt: now,
    leaving: false,
    handsPlayed: 0,
    idleRounds: 0,
    endReason: null,
    startStack: p.stack,
  };
  if (now_ok) {
    st.seats[seat] = { ...blankSeat(), o: p.peer, by: p.kind === "agent" ? p.peer : null };
    if (p.kind !== "bot") extendWindow(st, now, p.peer);
    ctx.pub({ k: "bet" });
  }
  return ctx.finish();
}

function extendWindow(st: BcState, now: number, peer: string): void {
  const kind = st.participants[peer]?.kind === "human" ? "human" : "agent";
  const until = now + st.config.timeouts[kind].bet;
  if (st.deadline === null || st.deadline < until) st.deadline = until;
}

function removeParticipant(st: BcState, peer: string, now: number): void {
  const p = st.participants[peer];
  if (!p) return;
  for (const i of seatsOf(st, peer)) st.seats[i] = blankSeat();
  const reason = p.endReason ?? "left";
  if (p.kind !== "bot") st.outbox.push({ type: "cashout", cashout: { peer, amount: p.stack, reason, at: now } });
  st.outbox.push({ type: "participant_done", peer, reason, at: now });
  p.status = reason === "left" || reason === "leave_table" ? "left" : "finished";
  p.endReason = reason;
  p.leaving = false;
  if (p.kind === "bot") delete st.participants[peer];
}

export function bcRequestLeave(stIn: BcState, peer: string, now: number, reason: string): BcStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const p = st.participants[peer];
  if (!p || p.status === "left" || p.status === "finished") return ctx.finish();
  p.leaving = true;
  p.endReason = p.endReason ?? reason;
  if (st.phase === "betting" || p.status === "waiting") {
    for (const i of seatsOf(st, peer)) {
      credit(st, peer, st.seats[i]!.stk);
      st.seats[i] = blankSeat();
    }
    removeParticipant(st, peer, now);
    ctx.pub({ k: "clr" });
  }
  return ctx.finish();
}

function beginBetting(ctx: Ctx): void {
  const st = ctx.st;
  st.phase = "betting";
  st.opened = true;
  for (const p of Object.values(st.participants)) {
    if (p.status === "waiting" && st.seats[p.seat]!.o === null) p.status = "seated";
  }
  for (const p of Object.values(st.participants)) {
    if (p.status === "seated") st.seats[p.seat] = { ...blankSeat(), o: p.peer, by: p.kind === "agent" ? p.peer : null };
  }
  const others = nonBotSeated(st);
  st.deadline = others.length === 0 ? ctx.at(st.config.botOnlyBetWindowMs) : null;
  for (const p of others) extendWindow(st, ctx.now, p.peer);
  st.botAt = ctx.at(st.config.botThinkMs[0] + ctx.rng.int(st.config.botThinkMs[1] - st.config.botThinkMs[0] + 1));
}

function validateBets(st: BcState, bets: Bets7): void {
  if (bets.length !== 7) fail("illegal", "seven bet amounts are expected");
  bets.forEach((v, i) => {
    if (!Number.isInteger(v) || v < 0 || v % 100 !== 0) fail("illegal", `${SPOTS[i]} bet must be a whole number of CHIP`);
    if (v > st.config.spotMax[i]!) fail("limit", `the limit on ${SPOTS[i]} is ${st.config.spotMax[i]! / 100} CHIP`);
  });
  const total = bets.reduce((a, b) => a + b, 0);
  if (total > 0 && total < st.config.minBet) fail("limit", `the minimum total bet is ${st.config.minBet / 100} CHIP`);
}

function grade(st: BcState, peer: string, seat: BcSeatState): void {
  const edge = st.nc ? EDGES_NO_COMMISSION : EDGES;
  let bad = -1;
  for (let k = 2; k < 7; k++) {
    if (seat.b[k]! > 0 && (bad < 0 || edge[k]! > edge[bad]!)) bad = k;
  }
  const main: number = seat.b[1] > 0 ? 1 : seat.b[0] > 0 ? 0 : -1;
  const ok: 0 | 1 = bad < 0 && main >= 0 ? 1 : 0;
  seat.g = { a: bad >= 0 ? SPOTS[bad]! : main >= 0 ? SPOTS[main]! : "—", best: SPOTS[1], ok };
  const t = st.q[peer] ?? [0, 0];
  st.q[peer] = [t[0] + ok, t[1] + 1];
}

function allReady(st: BcState): boolean {
  const bettors = st.seats.filter((s) => s.stk > 0);
  if (!bettors.length || bettors.some((s) => !s.rdy)) return false;
  return nonBotSeated(st).every((p) => p.leaving || seatsOf(st, p.peer).some((i) => st.seats[i]!.stk > 0));
}

export function bcAct(stIn: BcState, peer: string, action: BcAction, now: number): BcStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const p = st.participants[peer];
  if (!p || (p.status !== "seated" && p.status !== "waiting")) fail("not_seated", "you are not seated at this table");
  p.lastActionAt = now;
  if (st.phase !== "betting") fail("wrong_phase", "bets are closed: the cards are being dealt, wait for the next coup");
  if (p.status !== "seated") fail("waiting", "your seat opens at the next coup");
  switch (action.a) {
    case "comm": {
      if (action.nc !== 0 && action.nc !== 1) fail("illegal", "nc must be 0 or 1");
      if (st.nc === action.nc) return ctx.finish();
      if (st.seats.some((s) => s.stk > 0 && s.o && !isBot(st, s.o) && s.o !== peer)) fail("busy", "another player already has bets down; the commission rule changes between coups");
      st.nc = action.nc;
      ctx.pub({ k: "mode" });
      return ctx.finish();
    }
    case "bet": {
      const { s, k, amt } = action;
      if (!Number.isInteger(s) || s < 0 || s >= BACC_SEATS) fail("illegal", `seat must be 0 to ${BACC_SEATS - 1}`);
      if (!Number.isInteger(k) || k < 0 || k > 6) fail("illegal", "bet spot must be 0 to 6");
      if (!BACC_CHIP_VALUES.some((v) => v * 100 === amt)) fail("illegal", `chip value must be one of ${BACC_CHIP_VALUES.join(", ")}`);
      const seat = st.seats[s]!;
      if (seat.o && seat.o !== peer) fail("seat_taken", "this seat belongs to another player");
      if (p.kind !== "human" && s !== p.seat) fail("illegal", "agents play only their own seat");
      if (seat.b[k]! + amt > st.config.spotMax[k]!) fail("limit", `the limit on ${SPOTS[k]} is ${st.config.spotMax[k]! / 100} CHIP`);
      if (amt > p.stack) fail("insufficient", `not enough CHIP: this chip is ${amt / 100}, you have ${p.stack / 100} at the table`);
      p.stack -= amt;
      seat.o = peer;
      seat.b[k] = seat.b[k]! + amt;
      seat.stk += amt;
      seat.rdy = 0;
      extendWindow(st, now, peer);
      ctx.pub({ k: "bet" });
      return ctx.finish();
    }
    case "place": {
      const bets = action.bets.slice() as Bets7;
      validateBets(st, bets);
      const total = bets.reduce((a, b) => a + b, 0);
      if (total === 0) fail("no_bet", "put CHIP on at least one spot");
      const seat = st.seats[p.seat]!;
      const refund = seat.o === peer ? seat.stk : 0;
      if (total > p.stack + refund) fail("insufficient", `these bets cost ${total / 100} CHIP and you have ${(p.stack + refund) / 100} at the table`);
      p.stack += refund - total;
      st.seats[p.seat] = { ...seat, o: peer, by: p.kind === "agent" ? peer : null, b: bets, stk: total, rdy: 1 };
      ctx.pub({ k: "bet" });
      if (allReady(st)) st.deadline = Math.min(st.deadline ?? now, now + 400);
      return ctx.finish();
    }
    case "clr": {
      let changed = false;
      for (const i of seatsOf(st, peer)) {
        credit(st, peer, st.seats[i]!.stk);
        st.seats[i] = i === p.seat ? { ...blankSeat(), o: peer, by: st.seats[i]!.by } : blankSeat();
        changed = true;
      }
      if (changed) ctx.pub({ k: "clr" });
      return ctx.finish();
    }
    case "deal": {
      let has = false;
      for (const i of seatsOf(st, peer)) {
        if (st.seats[i]!.stk > 0) {
          st.seats[i]!.rdy = 1;
          has = true;
        }
      }
      if (!has) fail("no_bet", "place a bet before dealing");
      st.deadline = allReady(st) ? Math.min(st.deadline ?? now, now + 400) : Math.min(st.deadline ?? now + 12_000, now + 12_000);
      ctx.pub(null);
      return ctx.finish();
    }
  }
}

function botsBet(ctx: Ctx, hooks: BcHooks): boolean {
  const st = ctx.st;
  let any = false;
  for (const p of Object.values(st.participants)) {
    if (p.kind !== "bot" || p.status !== "seated" || p.leaving) continue;
    const seat = st.seats[p.seat]!;
    if (seat.o !== p.peer || seat.stk > 0) continue;
    const want = hooks.botBet(st, p.peer, p.seat);
    if (!want) continue;
    const bets = want.map((v, i) => Math.max(0, Math.min(st.config.spotMax[i]!, Math.round(v / 100) * 100))) as Bets7;
    const total = bets.reduce((a, b) => a + b, 0);
    if (total === 0 || total > p.stack) continue;
    p.stack -= total;
    st.seats[p.seat] = { ...seat, b: bets, stk: total, rdy: 1 };
    any = true;
  }
  return any;
}

function swapShoe(ctx: Ctx, hooks: BcHooks): boolean {
  const st = ctx.st;
  const sealed = hooks.provideShoe(st.config.tableId, st.config.decks);
  if (!sealed) {
    st.shoeWanted = true;
    return false;
  }
  if (st.shoe) st.outbox.push({ type: "shoe_closed", shoe: { shoeId: st.shoe.id, fair: st.shoe.fair, cardsDealt: st.shoe.pos, at: ctx.now } });
  st.shoe = openShoe(sealed, null);
  st.shoeWanted = false;
  st.outbox.push({ type: "shoe_opened", shoeId: st.shoe.id, fair: st.shoe.fair, at: ctx.now });
  return true;
}

function start(ctx: Ctx, hooks: BcHooks): boolean {
  const st = ctx.st;
  if (!st.shoe || remaining(st.shoe) < st.config.reshuffleBelow) {
    if (!swapShoe(ctx, hooks)) return false;
  }
  let any = false;
  st.seats.forEach((s, i) => {
    s.rdy = 0;
    s.paid = 0;
    if (s.stk > 0 && s.o) {
      any = true;
      grade(st, s.o, s);
      st.outbox.push({
        type: "decision",
        decision: { game: "bacc", round: st.round, peer: s.o, phase: "bet", action: "bets", context: { seat: i, bets: s.b, nc: st.nc, hist: st.hist.slice(-12).map((h) => h.w) }, at: ctx.now },
      });
    } else if (s.o) {
      const p = st.participants[s.o];
      if (p && p.kind !== "bot") p.idleRounds += 1;
    }
  });
  if (!any) return false;
  for (const s of st.seats) {
    const p = s.o ? st.participants[s.o] : undefined;
    if (p && s.stk > 0) p.idleRounds = 0;
  }
  st.p = [];
  st.k = [];
  st.pr = 0;
  st.kr = 0;
  st.res = null;
  st.deadline = null;
  st.phase = "deal";
  st.opened = false;
  st.roundFirstCard = (st.shoe as Shoe).pos;
  ctx.pub({ k: "start" });
  ctx.later(600);
  return true;
}

function settle(ctx: Ctx): void {
  const st = ctx.st;
  const res = resolveCoup(st.p, st.k);
  st.res = res;
  const deltas: Record<string, Cents> = {};
  const seats: Record<string, unknown>[] = [];
  st.seats.forEach((s, i) => {
    s.paid = Math.round(s.b.reduce((a, v, k) => a + spotReturn(res, k, v, !!st.nc), 0));
    if (!s.o || s.stk === 0) return;
    credit(st, s.o, s.paid);
    deltas[s.o] = (deltas[s.o] ?? 0) + s.paid - s.stk;
    seats.push({ seat: i, peer: s.o, bets: s.b, paid: s.paid });
  });
  for (const peer of Object.keys(deltas)) {
    const p = st.participants[peer];
    if (!p) continue;
    p.handsPlayed += 1;
    if (p.maxHands !== null && p.handsPlayed >= p.maxHands && !p.leaving) {
      p.leaving = true;
      p.endReason = "hands_done";
    }
  }
  st.hist.push({ w: res.w, pt: res.pt, kt: res.kt, pp: res.pp, bp: res.bp, n: res.pn || res.kn ? 1 : 0 });
  if (st.hist.length > 200) st.hist.shift();
  st.outbox.push({
    type: "round",
    round: {
      game: "bacc",
      tableId: st.config.tableId,
      round: st.round,
      shoeId: st.shoe?.id ?? 0,
      firstCard: st.roundFirstCard,
      lastCard: st.shoe?.pos ?? 0,
      deltas,
      rake: 0,
      summary: { player: st.p, banker: st.k, result: res, nc: st.nc, seats },
      at: ctx.now,
    },
  });
}

function endCoup(ctx: Ctx): void {
  const st = ctx.st;
  st.round += 1;
  for (const p of Object.values(st.participants)) {
    if (p.status !== "seated" || p.kind === "bot" || p.leaving) continue;
    if (p.idleRounds >= st.config.maxIdleRounds) {
      p.leaving = true;
      p.endReason = "idle";
    } else if (p.stack < st.config.minBet) {
      p.leaving = true;
      p.endReason = "broke";
    }
  }
  for (const p of Object.values(st.participants)) {
    if (p.leaving && (p.status === "seated" || p.status === "waiting")) removeParticipant(st, p.peer, ctx.now);
  }
  st.seats = st.seats.map(() => blankSeat());
  st.p = [];
  st.k = [];
  st.pr = 0;
  st.kr = 0;
  st.res = null;
  beginBetting(ctx);
  ctx.pub({ k: "clear" });
}

function stepOnce(ctx: Ctx, hooks: BcHooks): boolean {
  const st = ctx.st;
  const now = ctx.now;
  if (now < st.nextAt) return false;
  if (st.phase === "betting") {
    if (!st.opened) {
      beginBetting(ctx);
      return true;
    }
    if (st.botAt !== null && now >= st.botAt) {
      st.botAt = null;
      if (botsBet(ctx, hooks)) {
        ctx.pub({ k: "bet" });
        return true;
      }
    }
    const ready = nonBotSeated(st).length > 0 && allReady(st) && st.botAt === null;
    const expired = st.deadline !== null && now >= st.deadline;
    if (!ready && !expired) return false;
    if (st.seats.some((s) => s.stk > 0)) {
      if (start(ctx, hooks)) return true;
      if (st.shoeWanted) {
        ctx.later(500);
        return false;
      }
    }
    if (expired) {
      for (const p of nonBotSeated(st)) p.idleRounds += 1;
      for (const s of st.seats) if (s.o && s.stk > 0) credit(st, s.o, s.stk);
      endCoupWithoutDeal(ctx);
      return true;
    }
    return false;
  }
  if (st.phase === "deal") {
    const shoe = st.shoe as Shoe;
    if (st.p.length + st.k.length < 4) {
      if (st.p.length <= st.k.length) st.p.push(drawCard(shoe));
      else st.k.push(drawCard(shoe));
      ctx.pub({ k: "card" });
      ctx.later(520);
      return true;
    }
    if (st.pr < 2) {
      st.pr = 2;
      ctx.pub({ k: "sq", w: "p" });
      ctx.later(1900);
      return true;
    }
    if (st.kr < 2) {
      st.kr = 2;
      ctx.pub({ k: "sq", w: "k" });
      ctx.later(1900);
      return true;
    }
    const pt2 = points(st.p.slice(0, 2));
    const kt2 = points(st.k.slice(0, 2));
    const natural = pt2 >= 8 || kt2 >= 8;
    if (!natural && st.p.length === 2 && pt2 <= 5) {
      st.p.push(drawCard(shoe));
      ctx.pub({ k: "card" });
      ctx.later(700);
      return true;
    }
    if (st.p.length === 3 && st.pr < 3) {
      st.pr = 3;
      ctx.pub({ k: "sq", w: "p" });
      ctx.later(1700);
      return true;
    }
    const third = st.p.length === 3 ? baccaratValue(st.p[2] as Card) : null;
    if (!natural && st.k.length === 2 && bankerDraws(kt2, third)) {
      st.k.push(drawCard(shoe));
      ctx.pub({ k: "card" });
      ctx.later(700);
      return true;
    }
    if (st.k.length === 3 && st.kr < 3) {
      st.kr = 3;
      ctx.pub({ k: "sq", w: "k" });
      ctx.later(1700);
      return true;
    }
    settle(ctx);
    st.phase = "done";
    ctx.pub({ k: "settle" });
    ctx.later(5600);
    return true;
  }
  endCoup(ctx);
  return true;
}

function endCoupWithoutDeal(ctx: Ctx): void {
  const st = ctx.st;
  for (const p of Object.values(st.participants)) {
    if (p.status === "seated" && p.kind !== "bot" && p.idleRounds >= st.config.maxIdleRounds && !p.leaving) {
      p.leaving = true;
      p.endReason = "idle";
    }
  }
  for (const p of Object.values(st.participants)) {
    if (p.leaving && (p.status === "seated" || p.status === "waiting")) removeParticipant(st, p.peer, ctx.now);
  }
  st.seats = st.seats.map(() => blankSeat());
  beginBetting(ctx);
  if (Object.keys(st.participants).length) ctx.pub({ k: "clear" });
}

export function bcAdvance(stIn: BcState, now: number, hooks: BcHooks, opts: { frames?: boolean } = {}): BcStepResult {
  const ctx = new Ctx(structuredClone(stIn), now, opts.frames !== false);
  let steps = 0;
  while (steps < MAX_STEPS_PER_ADVANCE) {
    const target = Math.max(Math.min(ctx.st.nextAt, now), ctx.st.nextAt);
    if (target > now) break;
    ctx.now = target;
    steps += 1;
    if (!stepOnce(ctx, hooks)) {
      ctx.now = now;
      if (!stepOnce(ctx, hooks)) break;
    }
  }
  ctx.now = now;
  const st = ctx.st;
  if (st.phase === "betting" && st.deadline !== null) {
    const secs = Math.max(0, Math.ceil((st.deadline - now) / 1000));
    if (secs !== st.lastTick) {
      st.lastTick = secs;
      if (secs % 5 === 0 || secs <= 10) ctx.pub(null);
    }
  }
  return ctx.finish();
}

export function bcDrainOutbox(stIn: BcState): { state: BcState; items: OutboxItem[] } {
  const st = structuredClone(stIn);
  const items = st.outbox;
  st.outbox = [];
  return { state: st, items };
}

export function spotEdge(st: Pick<BcState, "nc">, spot: number): number {
  return (st.nc ? EDGES_NO_COMMISSION : EDGES)[spot] ?? 0;
}
