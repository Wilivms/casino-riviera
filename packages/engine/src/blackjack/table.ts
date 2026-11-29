import { bjValue, cardsChars, hiLo, rankIndex, type Card } from "../cards.js";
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
import {
  basicStrategy,
  handReturn,
  handTotal,
  isBlackjack,
  MAX_HANDS,
  pairsSideBet,
  settleHand,
  twentyOnePlusThree,
  type BjDecision,
  type BjInsuranceDecision,
  type BjMode,
  type BjResult,
  type LegalOptions,
} from "./rules.js";

export const BJ_SEATS = 5;
export const BJ_CHIP_VALUES = [1, 5, 25, 100, 500, 1000] as const;

export type BjPhase = "betting" | "deal" | "ins" | "play" | "dealer" | "settle" | "done" | "shuffle";
export type GradeCode = "hit" | "stand" | "dbl" | "split" | "sur" | "ins" | "noins" | "even";

export interface BjGrade {
  a: GradeCode;
  best: GradeCode;
  ok: 0 | 1;
}

export interface BjHandState {
  c: Card[];
  bet: Cents;
  d: 0 | 1;
  r: BjResult;
  sp: 0 | 1;
  dbl: 0 | 1;
}

export interface BjSeatState {
  o: string | null;
  by: string | null;
  b: [Cents, Cents, Cents];
  h: BjHandState[];
  sr: [number, number] | null;
  stk: Cents;
  paid: Cents;
  rdy: 0 | 1;
  ins: Cents;
  id: "" | "ins" | "no" | "em";
  g: BjGrade | null;
}

export interface BjTimeouts {
  bet: number;
  act: number;
  ins: number;
}

export interface BjConfig {
  tableId: string;
  decks: number;
  minBet: Cents;
  maxBet: Cents;
  maxSide: Cents;
  fastReshuffleBelow: number;
  cutRange: [number, number];
  timeouts: Record<Exclude<ParticipantKind, "bot">, BjTimeouts>;
  botOnlyBetWindowMs: number;
  botThinkMs: [number, number];
  maxIdleRounds: number;
  pace: number;
}

export interface BjState {
  game: "bj";
  config: BjConfig;
  seq: number;
  round: number;
  mode: BjMode;
  phase: BjPhase;
  seats: BjSeatState[];
  dealer: Card[];
  holeHidden: boolean;
  turn: [number, number] | null;
  deadline: number | null;
  nextAt: number;
  botAt: number | null;
  shoe: Shoe | null;
  shoeWanted: boolean;
  opened: boolean;
  sd: 0 | 1;
  rc: number;
  q: Record<string, [number, number]>;
  insDoneRound: number;
  roundFirstCard: number;
  participants: Record<string, Participant>;
  rng: RngState;
  lastTick: number;
  outbox: OutboxItem[];
  updatedAt: number;
}

export type BjAction =
  | { a: "bet"; s: number; k: 0 | 1 | 2; amt: Cents }
  | { a: "place"; main: Cents; pairs: Cents; t213: Cents }
  | { a: "clr" }
  | { a: "deal" }
  | { a: "mode"; m: BjMode }
  | { a: BjDecision }
  | { a: BjInsuranceDecision };

export interface BjHooks extends ShoeSupply {
  botBet(state: BjState, peer: string, seat: number): [Cents, Cents, Cents] | null;
  botPlay(state: BjState, peer: string, seat: number, hand: number): BjDecision;
  botInsurance(state: BjState, peer: string, seat: number): BjInsuranceDecision;
}

export interface BjViewSeat {
  o: string | null;
  by: string | null;
  b: [number, number, number];
  h: { c: string; bet: number; d: 0 | 1; r: BjResult; sp: 0 | 1; dbl: 0 | 1 }[];
  sr: [number, number] | null;
  stk: number;
  paid: number;
  rdy: 0 | 1;
  ins: number;
  id: "" | "ins" | "no" | "em";
  g: BjGrade | null;
}

export interface BjView {
  seq: number;
  round: number;
  mode: BjMode;
  phase: BjPhase;
  seats: BjViewSeat[];
  dl: string;
  turn: [number, number] | null;
  tl: number;
  cd: number;
  shoe: number;
  cut: number;
  sd: 0 | 1;
  rc: number;
  q: Record<string, [number, number]>;
}

export interface BjStepResult {
  state: BjState;
  frames: Frame<BjView>[];
}

export const DEFAULT_BJ_CONFIG: Omit<BjConfig, "tableId"> = {
  decks: 6,
  minBet: 100,
  maxBet: 500_000,
  maxSide: 50_000,
  fastReshuffleBelow: 80,
  cutRange: [60, 90],
  timeouts: {
    agent: { bet: 120_000, act: 120_000, ins: 60_000 },
    human: { bet: 20_000, act: 30_000, ins: 15_000 },
  },
  botOnlyBetWindowMs: 8_000,
  botThinkMs: [650, 1350],
  maxIdleRounds: 3,
  pace: 1,
};

const blankSeat = (): BjSeatState => ({
  o: null,
  by: null,
  b: [0, 0, 0],
  h: [],
  sr: null,
  stk: 0,
  paid: 0,
  rdy: 0,
  ins: 0,
  id: "",
  g: null,
});

export function createBjTable(
  config: Partial<BjConfig> & { tableId: string },
  mode: BjMode,
  rng: RngState,
  now: number,
): BjState {
  const full: BjConfig = { ...DEFAULT_BJ_CONFIG, ...config };
  return {
    game: "bj",
    config: full,
    seq: 0,
    round: 1,
    mode,
    phase: mode === "real" ? "shuffle" : "betting",
    seats: Array.from({ length: BJ_SEATS }, blankSeat),
    dealer: [],
    holeHidden: false,
    turn: null,
    deadline: null,
    nextAt: now,
    botAt: null,
    shoe: null,
    shoeWanted: mode === "real",
    opened: false,
    sd: 0,
    rc: 0,
    q: {},
    insDoneRound: 0,
    roundFirstCard: 0,
    participants: {},
    rng: new Rng(rng).state,
    lastTick: -1,
    outbox: [],
    updatedAt: now,
  };
}

export interface AdvanceOptions {
  frames?: boolean;
}

class Ctx {
  readonly frames: Frame<BjView>[] = [];
  readonly rng: Rng;
  constructor(
    readonly st: BjState,
    public now: number,
    private readonly recordFrames = true,
  ) {
    this.rng = Rng.resume(st.rng);
  }
  pub(a: AnimEvent | null): void {
    this.st.seq += 1;
    this.st.updatedAt = this.now;
    if (this.recordFrames) this.frames.push({ seq: this.st.seq, at: this.now, a, S: bjView(this.st, this.now) });
  }
  later(ms: number): void {
    this.st.nextAt = this.now + Math.round(ms * this.st.config.pace);
  }
  at(ms: number): number {
    return this.now + Math.round(ms * this.st.config.pace);
  }
  finish(): BjStepResult {
    this.st.rng = this.rng.state;
    return { state: this.st, frames: this.frames };
  }
}

const dealDelay = (st: BjState): number => (st.mode === "real" ? 767 : 480);
const isBotPeer = (st: BjState, peer: string | null): boolean => !!peer && st.participants[peer]?.kind === "bot";
const participantOf = (st: BjState, peer: string): Participant | undefined => st.participants[peer];

function timeoutsFor(st: BjState, peer: string): BjTimeouts {
  const p = st.participants[peer];
  const kind = p?.kind === "human" ? "human" : "agent";
  return st.config.timeouts[kind];
}

function seenCard(st: BjState, c: Card): void {
  st.rc += hiLo(c);
}

function drawUp(st: BjState): Card {
  if (!st.shoe) throw new Error("no shoe in play");
  const c = drawCard(st.shoe);
  seenCard(st, c);
  return c;
}

function drawHidden(st: BjState): Card {
  if (!st.shoe) throw new Error("no shoe in play");
  return drawCard(st.shoe);
}

export const trueCount = (st: Pick<BjState, "rc" | "shoe">): number => {
  const left = st.shoe ? remaining(st.shoe) : 312;
  return st.rc / Math.max(0.5, left / 52);
};

export function canSplit(seat: BjSeatState, hand: BjHandState | undefined): boolean {
  if (!hand || seat.h.length >= MAX_HANDS || hand.c.length !== 2) return false;
  const [a, b] = hand.c as [Card, Card];
  if (bjValue(a) !== bjValue(b)) return false;
  return !(hand.sp && rankIndex(a) === 0);
}

export function canSurrender(seat: BjSeatState, hand: BjHandState | undefined): boolean {
  return !!hand && seat.h.length === 1 && !hand.sp && hand.c.length === 2 && !hand.dbl;
}

export function legalOf(seat: BjSeatState, hand: BjHandState): LegalOptions {
  return { dbl: hand.c.length === 2, split: canSplit(seat, hand), sur: canSurrender(seat, hand) };
}

const natural = (h: BjHandState): boolean => h.c.length === 2 && !h.sp && handTotal(h.c) === 21;

function tally(st: BjState, peer: string, ok: 0 | 1): void {
  const t = st.q[peer] ?? [0, 0];
  st.q[peer] = [t[0] + ok, t[1] + 1];
}

function seatsOf(st: BjState, peer: string): number[] {
  const out: number[] = [];
  st.seats.forEach((s, i) => {
    if (s.o === peer) out.push(i);
  });
  return out;
}

function freeStack(st: BjState, peer: string): Cents {
  return participantOf(st, peer)?.stack ?? 0;
}

function debit(st: BjState, peer: string, amount: Cents, what: string): void {
  const p = participantOf(st, peer);
  if (!p) fail("not_seated", "you are not seated at this table");
  if (amount > p.stack) {
    fail("insufficient", `not enough CHIP for ${what}: it costs ${amount / 100}, you have ${p.stack / 100} at the table`);
  }
  p.stack -= amount;
}

function credit(st: BjState, peer: string, amount: Cents): void {
  const p = participantOf(st, peer);
  if (p) p.stack += amount;
}

export function bjView(st: BjState, now: number): BjView {
  const secs = (deadline: number | null): number =>
    deadline === null ? -1 : Math.max(0, Math.min(99, Math.ceil((deadline - now) / 1000)));
  const dl = st.holeHidden ? `${cardsChars(st.dealer.slice(0, 1))}?` : cardsChars(st.dealer);
  return {
    seq: st.seq,
    round: st.round,
    mode: st.mode,
    phase: st.phase,
    seats: st.seats.map((s) => ({
      o: s.o,
      by: s.by,
      b: [s.b[0] / 100, s.b[1] / 100, s.b[2] / 100],
      h: s.h.map((h) => ({ c: cardsChars(h.c), bet: h.bet / 100, d: h.d, r: h.r, sp: h.sp, dbl: h.dbl })),
      sr: s.sr,
      stk: s.stk / 100,
      paid: s.paid / 100,
      rdy: s.rdy,
      ins: s.ins / 100,
      id: s.id,
      g: s.g,
    })),
    dl,
    turn: st.turn,
    tl: st.phase === "play" || st.phase === "ins" ? Math.max(0, secs(st.deadline)) : 0,
    cd: st.phase === "betting" ? Math.min(30, secs(st.deadline)) : -1,
    shoe: st.shoe ? remaining(st.shoe) : st.config.decks * 52,
    cut: st.shoe ? st.shoe.cut : st.config.cutRange[0],
    sd: st.sd,
    rc: st.rc,
    q: st.q,
  };
}

export function seatParticipant(
  stIn: BjState,
  p: Omit<Participant, "seat" | "status" | "joinedAt" | "lastActionAt" | "leaving" | "handsPlayed" | "idleRounds" | "endReason" | "startStack">,
  now: number,
  preferredSeat?: number,
): BjStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const existing = st.participants[p.peer];
  if (existing && (existing.status === "seated" || existing.status === "waiting")) {
    fail("already_seated", "this player is already at the table");
  }
  const reserved = new Set(Object.values(st.participants).filter((x) => x.status === "waiting" || x.status === "seated").map((x) => x.seat));
  const pickFree = (): number => {
    const order = preferredSeat !== undefined ? [preferredSeat, 1, 3, 0, 2, 4] : p.kind === "bot" ? [0, 2, 4, 1, 3] : [1, 3, 0, 2, 4];
    for (const i of order) {
      if (i >= 0 && i < BJ_SEATS && !reserved.has(i)) return i;
    }
    return -1;
  };
  let seat = pickFree();
  let status: Participant["status"] = "waiting";
  if (seat < 0 && p.kind !== "bot") {
    const bot = Object.values(st.participants).find((x) => x.kind === "bot" && (x.status === "seated" || x.status === "waiting") && !x.leaving);
    if (!bot) fail("table_full", "all five seats are taken by players; try another table");
    bot.leaving = true;
    seat = bot.seat;
  } else if (seat < 0) {
    fail("table_full", "no free seat for a bot");
  }
  const between = st.phase === "betting" && st.seats[seat]?.o === null;
  if (between) status = "seated";
  st.participants[p.peer] = {
    ...p,
    seat,
    status,
    joinedAt: now,
    lastActionAt: now,
    leaving: false,
    handsPlayed: 0,
    idleRounds: 0,
    endReason: null,
    startStack: p.stack,
  };
  if (between) {
    const s = st.seats[seat] as BjSeatState;
    s.o = p.peer;
    s.by = p.kind === "agent" ? p.peer : null;
    if (p.kind !== "bot") extendBetWindow(st, now, p.peer);
    ctx.pub({ k: "bet" });
  }
  return ctx.finish();
}

export function requestLeave(stIn: BjState, peer: string, now: number, reason: string): BjStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const p = st.participants[peer];
  if (!p || p.status === "left" || p.status === "finished") return ctx.finish();
  p.leaving = true;
  p.endReason = p.endReason ?? reason;
  if (st.phase === "betting" || st.phase === "shuffle" || p.status === "waiting") {
    for (const i of seatsOf(st, peer)) refundSeat(st, i);
    removeParticipant(st, peer, now);
    ctx.pub({ k: "clr" });
  }
  return ctx.finish();
}

function refundSeat(st: BjState, i: number): void {
  const s = st.seats[i] as BjSeatState;
  if (s.o && s.stk > 0 && s.h.length === 0) credit(st, s.o, s.stk);
  st.seats[i] = blankSeat();
}

function removeParticipant(st: BjState, peer: string, now: number): void {
  const p = st.participants[peer];
  if (!p) return;
  for (const i of seatsOf(st, peer)) st.seats[i] = blankSeat();
  const reason = p.endReason ?? "left";
  if (p.kind !== "bot") {
    st.outbox.push({ type: "cashout", cashout: { peer, amount: p.stack, reason, at: now } });
  }
  st.outbox.push({ type: "participant_done", peer, reason, at: now });
  p.status = reason === "left" || reason === "leave_table" ? "left" : "finished";
  p.endReason = reason;
  p.leaving = false;
  if (p.kind === "bot") delete st.participants[peer];
}

function extendBetWindow(st: BjState, now: number, peer: string): void {
  const t = timeoutsFor(st, peer).bet;
  const until = now + t;
  if (st.deadline === null || st.deadline < until) st.deadline = until;
}

function nonBotSeated(st: BjState): Participant[] {
  return Object.values(st.participants).filter((p) => p.kind !== "bot" && p.status === "seated");
}

function beginBetting(ctx: Ctx): void {
  const st = ctx.st;
  st.phase = "betting";
  st.opened = true;
  st.turn = null;
  st.deadline = null;
  for (const p of Object.values(st.participants)) {
    if (p.status === "waiting" && st.seats[p.seat]?.o === null) p.status = "seated";
  }
  for (const p of Object.values(st.participants)) {
    if (p.status !== "seated") continue;
    const s = st.seats[p.seat] as BjSeatState;
    s.o = p.peer;
    s.by = p.kind === "agent" ? p.peer : null;
  }
  const humansOrAgents = nonBotSeated(st);
  st.deadline = null;
  if (humansOrAgents.length === 0) st.deadline = ctx.at(st.config.botOnlyBetWindowMs);
  else for (const p of humansOrAgents) extendBetWindow(st, ctx.now, p.peer);
  st.botAt = ctx.at(ctx.rng.int(st.config.botThinkMs[1] - st.config.botThinkMs[0] + 1) + st.config.botThinkMs[0]);
}

function botsBet(ctx: Ctx, hooks: BjHooks): boolean {
  const st = ctx.st;
  let any = false;
  for (const p of Object.values(st.participants)) {
    if (p.kind !== "bot" || p.status !== "seated") continue;
    const s = st.seats[p.seat] as BjSeatState;
    if (s.o !== p.peer || s.stk > 0) continue;
    if (p.leaving) continue;
    const bets = hooks.botBet(st, p.peer, p.seat);
    if (!bets) continue;
    const main = clampBet(st, bets[0], st.config.minBet, st.config.maxBet);
    const pairs = main > 0 ? Math.min(bets[1], st.config.maxSide) : 0;
    const t213 = main > 0 ? Math.min(bets[2], st.config.maxSide) : 0;
    const total = main + pairs + t213;
    if (main <= 0 || total > p.stack) continue;
    p.stack -= total;
    s.b = [main, pairs, t213];
    s.stk = total;
    s.rdy = 1;
    any = true;
  }
  return any;
}

function clampBet(st: BjState, v: Cents, min: Cents, max: Cents): Cents {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.max(min, Math.min(max, Math.round(v / 100) * 100));
}

function allReady(st: BjState): boolean {
  const bettors = st.seats.filter((s) => s.b[0] > 0);
  if (bettors.length === 0 || bettors.some((s) => !s.rdy)) return false;
  for (const p of nonBotSeated(st)) {
    if (p.leaving) continue;
    if (!seatsOf(st, p.peer).some((i) => (st.seats[i] as BjSeatState).b[0] > 0)) return false;
  }
  return true;
}

function needsFreshShoe(st: BjState): boolean {
  if (!st.shoe) return true;
  if (st.mode === "fast") return remaining(st.shoe) < st.config.fastReshuffleBelow;
  return remaining(st.shoe) <= Math.max(20, st.shoe.cut - 40);
}

function swapShoe(ctx: Ctx, hooks: BjHooks): boolean {
  const st = ctx.st;
  const sealed = hooks.provideShoe(st.config.tableId, st.config.decks);
  if (!sealed) {
    st.shoeWanted = true;
    return false;
  }
  if (st.shoe) {
    st.outbox.push({ type: "shoe_closed", shoe: { shoeId: st.shoe.id, fair: st.shoe.fair, cardsDealt: st.shoe.pos, at: ctx.now } });
  }
  st.shoe = openShoe(sealed, st.config.cutRange);
  st.shoeWanted = false;
  st.rc = 0;
  st.outbox.push({ type: "shoe_opened", shoeId: st.shoe.id, fair: st.shoe.fair, at: ctx.now });
  return true;
}

function startDeal(ctx: Ctx, hooks: BjHooks): boolean {
  const st = ctx.st;
  let ns = 0;
  if (needsFreshShoe(st)) {
    if (!swapShoe(ctx, hooks)) return false;
    ns = 1;
  }
  const shoe = st.shoe as Shoe;
  let any = false;
  st.seats.forEach((s, i) => {
    s.rdy = 0;
    s.sr = null;
    s.id = "";
    s.ins = 0;
    s.g = null;
    s.paid = 0;
    if (s.b[0] > 0) {
      s.h = [{ c: [], bet: s.b[0], d: 0, r: "", sp: 0, dbl: 0 }];
      any = true;
    } else if (s.o) {
      const p = st.participants[s.o];
      if (p && p.kind !== "bot") p.idleRounds += 1;
      st.seats[i] = { ...blankSeat(), o: s.o, by: s.by };
    }
  });
  if (!any) return false;
  st.dealer = [];
  st.holeHidden = false;
  st.sd = 0;
  st.turn = null;
  st.deadline = null;
  st.insDoneRound = -1;
  st.roundFirstCard = shoe.pos;
  st.phase = "deal";
  st.opened = false;
  for (const p of Object.values(st.participants)) {
    if (p.status === "seated" && seatsOf(st, p.peer).some((i) => (st.seats[i] as BjSeatState).h.length > 0)) p.idleRounds = 0;
  }
  ctx.pub({ k: "start", ns });
  ctx.later(600);
  return true;
}

type DealTarget = { seat: number } | { dealer: true; hole: boolean } | null;

function nextTarget(st: BjState): DealTarget {
  const active: number[] = [];
  st.seats.forEach((s, i) => {
    if (s.h.length) active.push(i);
  });
  for (const i of active) if ((st.seats[i] as BjSeatState).h[0]!.c.length < 1) return { seat: i };
  if (st.dealer.length < 1) return { dealer: true, hole: false };
  for (const i of active) if ((st.seats[i] as BjSeatState).h[0]!.c.length < 2) return { seat: i };
  if (st.mode === "fast" && st.dealer.length < 2) return { dealer: true, hole: true };
  return null;
}

function resolveSides(st: BjState): boolean {
  let any = false;
  const up = st.dealer[0] as Card;
  for (const s of st.seats) {
    if (!s.h.length) continue;
    const [c0, c1] = s.h[0]!.c as [Card, Card];
    const sr: [number, number] = [-1, -1];
    if (s.b[1] > 0) {
      const m = pairsSideBet(c0, c1);
      sr[0] = m;
      if (m) s.paid += s.b[1] * (m + 1);
      any = true;
    }
    if (s.b[2] > 0) {
      const m = twentyOnePlusThree([c0, c1, up]);
      sr[1] = m;
      if (m) s.paid += s.b[2] * (m + 1);
      any = true;
    }
    s.sr = sr;
  }
  return any;
}

function nextTurn(st: BjState, now: number): void {
  for (let s = 0; s < BJ_SEATS; s++) {
    const hs = (st.seats[s] as BjSeatState).h;
    for (let i = 0; i < hs.length; i++) {
      if (!hs[i]!.d) {
        st.turn = [s, i];
        const peer = (st.seats[s] as BjSeatState).o;
        st.deadline = peer && !isBotPeer(st, peer) ? now + timeoutsFor(st, peer).act : null;
        st.botAt = null;
        return;
      }
    }
  }
  st.turn = null;
  st.deadline = null;
}

function settle(ctx: Ctx): void {
  const st = ctx.st;
  const dealerBj = isBlackjack(st.dealer);
  for (const s of st.seats) {
    if (!s.h.length) continue;
    if (s.ins && dealerBj) s.paid += s.ins * 3;
    s.h.forEach((h, hi) => {
      const r = settleHand(
        { cards: h.c, split: !!h.sp, surrendered: h.r === "sur", evenMoney: s.id === "em" && hi === 0 },
        st.dealer,
      );
      h.r = r;
      h.d = 1;
      s.paid += handReturn(r, h.bet, dealerBj, st.mode);
    });
    s.paid = Math.round(s.paid);
  }
  st.turn = null;
  st.deadline = null;
  const deltas: Record<string, Cents> = {};
  const hands: Record<string, unknown>[] = [];
  st.seats.forEach((s, i) => {
    if (!s.o || !s.h.length) return;
    credit(st, s.o, s.paid);
    deltas[s.o] = (deltas[s.o] ?? 0) + s.paid - s.stk;
    hands.push({ seat: i, peer: s.o, bets: s.b, hands: s.h.map((h) => ({ cards: h.c, bet: h.bet, result: h.r })), insurance: s.ins, side: s.sr, paid: s.paid, staked: s.stk });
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
  st.outbox.push({
    type: "round",
    round: {
      game: "bj",
      tableId: st.config.tableId,
      round: st.round,
      shoeId: st.shoe?.id ?? 0,
      firstCard: st.roundFirstCard,
      lastCard: st.shoe?.pos ?? 0,
      deltas,
      rake: 0,
      summary: { mode: st.mode, dealer: st.dealer, seats: hands },
      at: ctx.now,
    },
  });
}

function endRound(ctx: Ctx): void {
  const st = ctx.st;
  st.round += 1;
  for (const p of Object.values(st.participants)) {
    if (p.status === "seated" && p.kind !== "bot" && p.idleRounds >= st.config.maxIdleRounds && !p.leaving) {
      p.leaving = true;
      p.endReason = "idle";
    }
    if (p.status === "seated" && p.stack < st.config.minBet && p.kind !== "bot" && !p.leaving) {
      p.leaving = true;
      p.endReason = "broke";
    }
  }
  for (const p of Object.values(st.participants)) {
    if (p.leaving && (p.status === "seated" || p.status === "waiting")) removeParticipant(st, p.peer, ctx.now);
  }
  st.seats = st.seats.map(() => blankSeat());
  st.dealer = [];
  st.holeHidden = false;
  st.turn = null;
  st.sd = 0;
  st.deadline = null;
  const shuffle = st.mode === "real" && (!st.shoe || remaining(st.shoe) <= st.shoe.cut);
  if (shuffle) {
    st.phase = "shuffle";
    st.shoeWanted = true;
    ctx.pub({ k: "clear", sh: 1 });
    ctx.later(4600);
  } else {
    beginBetting(ctx);
    ctx.pub({ k: "clear" });
  }
}

function recordDecision(ctx: Ctx, peer: string, phase: string, action: string, context: Record<string, unknown>): void {
  ctx.st.outbox.push({ type: "decision", decision: { game: "bj", round: ctx.st.round, peer, phase, action, context, at: ctx.now } });
}

function applyPlay(ctx: Ctx, peer: string, a: BjDecision): void {
  const st = ctx.st;
  if (st.phase !== "play" || !st.turn) fail("not_your_turn", "it is not time to play a hand right now");
  const [si, hi] = st.turn;
  const seat = st.seats[si] as BjSeatState;
  const hand = seat.h[hi];
  if (!hand || seat.o !== peer) fail("not_your_turn", "it is not your turn");
  if (hand.d || hand.c.length < 2) fail("not_your_turn", "this hand is not waiting for a decision");
  const lg = legalOf(seat, hand);
  if (a === "dbl" && !lg.dbl) fail("illegal", "you can only double on your first two cards");
  if (a === "split" && !lg.split) fail("illegal", "you can only split two cards of equal value (aces once, up to 5 hands)");
  if (a === "sur" && !lg.sur) fail("illegal", "surrender is only allowed on your first two cards, before any split");
  if ((a === "dbl" || a === "split") && freeStack(st, peer) < hand.bet) {
    fail("insufficient", `not enough CHIP to ${a === "dbl" ? "double" : "split"}: it costs ${hand.bet / 100}, you have ${freeStack(st, peer) / 100}`);
  }
  const up = st.dealer[0] as Card;
  const best = basicStrategy(hand.c, up, lg);
  const ok: 0 | 1 = a === best ? 1 : 0;
  tally(st, peer, ok);
  seat.g = { a, best, ok };
  recordDecision(ctx, peer, "play", a, {
    seat: si,
    hand: hi,
    cards: hand.c.slice(),
    upcard: up,
    legal: lg,
    best,
    bet: hand.bet,
    rc: st.rc,
    tc: trueCount(st),
    left: st.shoe ? remaining(st.shoe) : 0,
    mode: st.mode,
    handsAtSeat: seat.h.length,
  });
  const p = st.participants[peer];
  if (p) p.lastActionAt = ctx.now;
  if (a === "hit") {
    hand.c.push(drawUp(st));
    if (handTotal(hand.c) >= 21) hand.d = 1;
    st.deadline = ctx.now + timeoutsFor(st, peer).act;
    ctx.pub({ k: "card" });
    ctx.later(dealDelay(st));
  } else if (a === "stand") {
    hand.d = 1;
    ctx.pub({ k: "act" });
    ctx.later(250);
  } else if (a === "dbl") {
    debit(st, peer, hand.bet, "doubling");
    seat.stk += hand.bet;
    hand.bet *= 2;
    hand.dbl = 1;
    hand.c.push(drawUp(st));
    hand.d = 1;
    ctx.pub({ k: "card" });
    ctx.later(dealDelay(st) + 250);
  } else if (a === "split") {
    debit(st, peer, hand.bet, "splitting");
    seat.stk += hand.bet;
    const second = hand.c.pop() as Card;
    seat.h.splice(hi + 1, 0, { c: [second], bet: hand.bet, d: 0, r: "", sp: 1, dbl: 0 });
    hand.sp = 1;
    st.deadline = ctx.now + timeoutsFor(st, peer).act;
    ctx.pub({ k: "split" });
    ctx.later(750);
  } else {
    hand.r = "sur";
    hand.d = 1;
    ctx.pub({ k: "sur" });
    ctx.later(500);
  }
}

function applyInsurance(ctx: Ctx, peer: string, a: BjInsuranceDecision, explicitSeat?: number): boolean {
  const st = ctx.st;
  if (st.phase !== "ins") fail("no_insurance", "insurance is only offered when the dealer shows an ace");
  let changed = false;
  st.seats.forEach((seat, si) => {
    if (explicitSeat !== undefined && si !== explicitSeat) return;
    if (seat.o !== peer || !seat.h.length || seat.id) return;
    const nat = natural(seat.h[0] as BjHandState);
    if (a === "even") {
      if (!nat) fail("illegal", "even money is only for a blackjack against the dealer's ace; choose insurance or no_insurance");
      seat.id = "em";
    } else if (a === "ins") {
      if (nat) fail("illegal", "you hold a blackjack: choose even_money or no_insurance");
      const cost = Math.floor((seat.h[0] as BjHandState).bet / 2);
      if (freeStack(st, peer) < cost) fail("insufficient", `insurance costs ${cost / 100} CHIP and you have ${freeStack(st, peer) / 100}`);
      debit(st, peer, cost, "insurance");
      seat.id = "ins";
      seat.ins = cost;
      seat.stk += cost;
    } else {
      seat.id = "no";
    }
    const ok: 0 | 1 = a === "noins" ? 1 : 0;
    tally(st, peer, ok);
    seat.g = { a, best: "noins", ok };
    recordDecision(ctx, peer, "ins", a, { seat: si, cards: (seat.h[0] as BjHandState).c.slice(), upcard: st.dealer[0], bet: (seat.h[0] as BjHandState).bet, rc: st.rc, tc: trueCount(st), natural: nat });
    changed = true;
  });
  return changed;
}

export function bjAct(stIn: BjState, peer: string, action: BjAction, now: number): BjStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const p = st.participants[peer];
  if (!p || (p.status !== "seated" && p.status !== "waiting")) fail("not_seated", "you are not seated at this table");
  p.lastActionAt = now;
  switch (action.a) {
    case "mode": {
      if (st.phase !== "betting") fail("wrong_phase", "the game mode can only change between rounds");
      if (action.m !== "fast" && action.m !== "real") fail("illegal", "mode must be fast or real");
      if (st.mode === action.m) return ctx.finish();
      st.mode = action.m;
      ctx.pub({ k: "mode" });
      return ctx.finish();
    }
    case "bet": {
      if (st.phase !== "betting") fail("wrong_phase", "bets are closed: wait for the next round");
      if (p.status !== "seated") fail("waiting", "your seat opens at the next round");
      const { s, k, amt } = action;
      if (!Number.isInteger(s) || s < 0 || s >= BJ_SEATS) fail("illegal", `seat must be 0 to ${BJ_SEATS - 1}`);
      if (k !== 0 && k !== 1 && k !== 2) fail("illegal", "bet spot must be 0 (main), 1 (pairs) or 2 (21+3)");
      if (!BJ_CHIP_VALUES.some((v) => v * 100 === amt)) fail("illegal", `chip value must be one of ${BJ_CHIP_VALUES.join(", ")}`);
      const seat = st.seats[s] as BjSeatState;
      if (seat.o && seat.o !== peer) fail("seat_taken", "this seat belongs to another player");
      if (p.kind !== "human" && s !== p.seat) fail("illegal", "agents play only their own seat");
      if (k > 0 && seat.b[0] <= 0) fail("illegal", "place a main bet before a side bet");
      const cap = k ? st.config.maxSide : st.config.maxBet;
      if (seat.b[k] + amt > cap) fail("limit", `the limit on this spot is ${cap / 100} CHIP`);
      debit(st, peer, amt, "this bet");
      seat.o = peer;
      seat.by = p.kind === "agent" ? peer : seat.by;
      seat.b[k] += amt;
      seat.stk += amt;
      seat.rdy = 0;
      extendBetWindow(st, now, peer);
      ctx.pub({ k: "bet" });
      return ctx.finish();
    }
    case "place": {
      if (st.phase !== "betting") fail("wrong_phase", "bets are closed: wait for the next round");
      if (p.status !== "seated") fail("waiting", "your seat opens at the next round");
      const seat = st.seats[p.seat] as BjSeatState;
      const { main, pairs, t213 } = action;
      for (const [v, name] of [[main, "main bet"], [pairs, "pairs bet"], [t213, "21+3 bet"]] as const) {
        if (!Number.isInteger(v) || v < 0 || v % 100 !== 0) fail("illegal", `${name} must be a whole number of CHIP`);
      }
      if (main < st.config.minBet) fail("limit", `the minimum main bet is ${st.config.minBet / 100} CHIP`);
      if (main > st.config.maxBet) fail("limit", `the maximum main bet is ${st.config.maxBet / 100} CHIP`);
      if (pairs > st.config.maxSide || t213 > st.config.maxSide) fail("limit", `side bets are limited to ${st.config.maxSide / 100} CHIP each`);
      const refund = seat.o === peer ? seat.stk : 0;
      const total = main + pairs + t213;
      if (total > p.stack + refund) fail("insufficient", `these bets cost ${total / 100} CHIP and you have ${(p.stack + refund) / 100} at the table`);
      p.stack += refund - total;
      seat.o = peer;
      seat.by = p.kind === "agent" ? peer : null;
      seat.b = [main, pairs, t213];
      seat.stk = total;
      seat.rdy = 1;
      ctx.pub({ k: "bet" });
      if (allReady(st)) st.deadline = Math.min(st.deadline ?? now, now + 400);
      return ctx.finish();
    }
    case "clr": {
      if (st.phase !== "betting") fail("wrong_phase", "bets are closed");
      let changed = false;
      for (const i of seatsOf(st, peer)) {
        const seat = st.seats[i] as BjSeatState;
        credit(st, peer, seat.stk);
        st.seats[i] = i === p.seat ? { ...blankSeat(), o: peer, by: seat.by } : blankSeat();
        changed = true;
      }
      if (changed) ctx.pub({ k: "clr" });
      return ctx.finish();
    }
    case "deal": {
      if (st.phase !== "betting") fail("wrong_phase", "the round has already started");
      let has = false;
      for (const i of seatsOf(st, peer)) {
        const seat = st.seats[i] as BjSeatState;
        if (seat.b[0] > 0) {
          seat.rdy = 1;
          has = true;
        }
      }
      if (!has) fail("no_bet", "place a main bet before dealing");
      if (allReady(st)) st.deadline = Math.min(st.deadline ?? now, now + 400);
      else st.deadline = Math.min(st.deadline ?? now + 12_000, now + 12_000);
      ctx.pub(null);
      return ctx.finish();
    }
    case "ins":
    case "noins":
    case "even": {
      if (!applyInsurance(ctx, peer, action.a)) fail("no_insurance", "you have no hand waiting for an insurance decision");
      ctx.pub({ k: "ins" });
      ctx.later(200);
      return ctx.finish();
    }
    default:
      applyPlay(ctx, peer, action.a);
      return ctx.finish();
  }
}

function stepOnce(ctx: Ctx, hooks: BjHooks): boolean {
  const st = ctx.st;
  const now = ctx.now;
  if (now < st.nextAt) return false;
  switch (st.phase) {
    case "shuffle": {
      if (!swapShoe(ctx, hooks)) {
        ctx.later(500);
        return false;
      }
      drawHidden(st);
      beginBetting(ctx);
      ctx.pub({ k: "burn" });
      ctx.later(900);
      return true;
    }
    case "betting": {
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
      const ready = nonBotSeated(st).length > 0 && allReady(st);
      const expired = st.deadline !== null && now >= st.deadline;
      if ((ready && st.botAt === null) || expired) {
        if (st.seats.some((s) => s.b[0] > 0)) {
          if (startDeal(ctx, hooks)) return true;
          if (st.shoeWanted) {
            ctx.later(500);
            return false;
          }
        }
        if (expired) {
          for (const p of nonBotSeated(st)) p.idleRounds += 1;
          endIdleRound(ctx);
          return true;
        }
      }
      return false;
    }
    case "deal": {
      const t = nextTarget(st);
      if (t) {
        if ("seat" in t) (st.seats[t.seat] as BjSeatState).h[0]!.c.push(drawUp(st));
        else if (t.hole) {
          st.dealer.push(drawHidden(st));
          st.holeHidden = true;
        } else st.dealer.push(drawUp(st));
        ctx.pub({ k: "card" });
        ctx.later(dealDelay(st));
        return true;
      }
      if (!st.sd) {
        st.sd = 1;
        const any = resolveSides(st);
        ctx.pub({ k: "side" });
        ctx.later(any ? 1600 : 150);
        return true;
      }
      const up = st.dealer[0] as Card;
      if (rankIndex(up) === 0 && st.insDoneRound !== st.round) {
        st.insDoneRound = st.round;
        st.phase = "ins";
        const waiting = st.seats.filter((s) => s.h.length && s.o && !isBotPeer(st, s.o)).map((s) => s.o as string);
        st.deadline = waiting.length ? now + Math.max(...waiting.map((w) => timeoutsFor(st, w).ins)) : ctx.at(1500);
        st.botAt = ctx.at(700);
        ctx.pub({ k: "ins" });
        ctx.later(500);
        return true;
      }
      if (st.mode === "fast" && st.holeHidden && bjValue(up) >= 10) {
        const hole = st.dealer[1] as Card;
        if (isBlackjack([up, hole])) {
          seenCard(st, hole);
          st.holeHidden = false;
          st.phase = "settle";
          ctx.pub({ k: "reveal" });
          ctx.later(1200);
          return true;
        }
      }
      for (const s of st.seats) {
        s.h.forEach((h, hi) => {
          if (natural(h) || (s.id === "em" && hi === 0)) h.d = 1;
        });
      }
      st.phase = "play";
      nextTurn(st, now);
      ctx.pub(null);
      ctx.later(300);
      return true;
    }
    case "ins": {
      let changed = false;
      if (st.botAt !== null && now >= st.botAt) {
        st.botAt = null;
        st.seats.forEach((s, si) => {
          if (s.h.length && !s.id && s.o && isBotPeer(st, s.o)) {
            const d = hooks.botInsurance(st, s.o, si);
            const nat = natural(s.h[0] as BjHandState);
            const safe: BjInsuranceDecision = d === "even" && !nat ? "noins" : d === "ins" && nat ? "even" : d;
            try {
              applyInsurance(ctx, s.o, safe, si);
            } catch {
              applyInsurance(ctx, s.o, "noins", si);
            }
            changed = true;
          }
        });
      }
      st.seats.forEach((s, si) => {
        if (s.h.length && !s.id && s.o && st.participants[s.o]?.leaving) {
          applyInsurance(ctx, s.o, "noins", si);
          changed = true;
        }
      });
      if (st.deadline !== null && now >= st.deadline) {
        st.seats.forEach((s, si) => {
          if (s.h.length && !s.id && s.o) {
            applyInsurance(ctx, s.o, "noins", si);
            changed = true;
          }
        });
      }
      if (st.seats.some((s) => s.h.length && !s.id)) {
        if (changed) ctx.pub({ k: "ins" });
        return changed;
      }
      st.phase = "deal";
      st.deadline = null;
      ctx.pub({ k: "ins" });
      ctx.later(400);
      return true;
    }
    case "play": {
      if (!st.turn) {
        st.phase = "dealer";
        ctx.pub(null);
        ctx.later(450);
        return true;
      }
      const [si, hi] = st.turn;
      const seat = st.seats[si] as BjSeatState;
      const hand = seat.h[hi];
      if (!hand) {
        nextTurn(st, now);
        ctx.pub(null);
        return true;
      }
      if (hand.c.length < 2) {
        hand.c.push(drawUp(st));
        if (hand.sp && rankIndex(hand.c[0] as Card) === 0) hand.d = 1;
        if (handTotal(hand.c) >= 21) hand.d = 1;
        if (seat.o && !isBotPeer(st, seat.o)) st.deadline = now + timeoutsFor(st, seat.o).act;
        ctx.pub({ k: "card" });
        ctx.later(dealDelay(st));
        return true;
      }
      if (hand.d) {
        nextTurn(st, now);
        ctx.pub(null);
        ctx.later(250);
        return true;
      }
      if (seat.o && st.participants[seat.o]?.leaving && !isBotPeer(st, seat.o)) {
        hand.d = 1;
        ctx.pub({ k: "act" });
        ctx.later(250);
        return true;
      }
      if (seat.o && isBotPeer(st, seat.o)) {
        if (st.botAt === null) {
          st.botAt = ctx.at(st.config.botThinkMs[0] + ctx.rng.int(st.config.botThinkMs[1] - st.config.botThinkMs[0] + 1));
          return false;
        }
        if (now < st.botAt) return false;
        st.botAt = null;
        const want = hooks.botPlay(st, seat.o, si, hi);
        const lg = legalOf(seat, hand);
        let a: BjDecision = want;
        if ((a === "dbl" && !lg.dbl) || (a === "split" && !lg.split) || (a === "sur" && !lg.sur)) a = basicStrategy(hand.c, st.dealer[0] as Card, { dbl: false, split: false, sur: false });
        if ((a === "dbl" || a === "split") && freeStack(st, seat.o) < hand.bet) a = "hit";
        applyPlay(ctx, seat.o, a);
        return true;
      }
      if (st.deadline !== null && now >= st.deadline) {
        hand.d = 1;
        if (seat.o) {
          recordDecision(ctx, seat.o, "play", "timeout_stand", { seat: si, hand: hi, cards: hand.c.slice(), upcard: st.dealer[0] });
        }
        ctx.pub({ k: "act" });
        ctx.later(300);
        return true;
      }
      return false;
    }
    case "dealer": {
      if (st.holeHidden) {
        seenCard(st, st.dealer[1] as Card);
        st.holeHidden = false;
        ctx.pub({ k: "reveal" });
        ctx.later(1000);
        return true;
      }
      const live = st.seats.some((s) =>
        s.h.some((h, hi) => handTotal(h.c) <= 21 && !natural(h) && h.r !== "sur" && !(s.id === "em" && hi === 0)),
      );
      if (st.dealer.length < 2 || (live && handTotal(st.dealer) < 17)) {
        st.dealer.push(drawUp(st));
        ctx.pub({ k: "card" });
        ctx.later(dealDelay(st));
        return true;
      }
      st.phase = "settle";
      ctx.pub(null);
      ctx.later(300);
      return true;
    }
    case "settle": {
      settle(ctx);
      st.phase = "done";
      ctx.pub({ k: "settle" });
      ctx.later(3500);
      return true;
    }
    case "done": {
      endRound(ctx);
      return true;
    }
  }
}

function endIdleRound(ctx: Ctx): void {
  const st = ctx.st;
  let changed = false;
  for (const p of Object.values(st.participants)) {
    if (p.status === "seated" && p.kind !== "bot" && p.idleRounds >= st.config.maxIdleRounds && !p.leaving) {
      p.leaving = true;
      p.endReason = "idle";
    }
  }
  for (const s of st.seats) {
    if (s.o && s.stk > 0) {
      credit(st, s.o, s.stk);
      changed = true;
    }
  }
  for (const p of Object.values(st.participants)) {
    if (p.leaving && (p.status === "seated" || p.status === "waiting")) {
      removeParticipant(st, p.peer, ctx.now);
      changed = true;
    }
  }
  st.seats = st.seats.map(() => blankSeat());
  beginBetting(ctx);
  if (changed || Object.keys(st.participants).length > 0) ctx.pub({ k: "clear" });
}

function tick(ctx: Ctx): void {
  const st = ctx.st;
  if (st.deadline === null) return;
  const secs = Math.max(0, Math.ceil((st.deadline - ctx.now) / 1000));
  if (secs === st.lastTick) return;
  const inTimer = st.phase === "betting" || st.phase === "play" || st.phase === "ins";
  st.lastTick = secs;
  if (inTimer && (secs % 5 === 0 || secs <= 10)) ctx.pub(null);
}

export function bjAdvance(stIn: BjState, now: number, hooks: BjHooks, opts: AdvanceOptions = {}): BjStepResult {
  const ctx = new Ctx(structuredClone(stIn), now, opts.frames !== false);
  let steps = 0;
  let cursor = Math.min(ctx.st.nextAt, now);
  while (steps < MAX_STEPS_PER_ADVANCE) {
    const target = Math.max(cursor, ctx.st.nextAt);
    if (target > now) break;
    ctx.now = target;
    const progressed = stepOnce(ctx, hooks);
    steps += 1;
    if (!progressed) {
      ctx.now = now;
      if (!stepOnce(ctx, hooks)) break;
    }
    cursor = ctx.now;
  }
  ctx.now = now;
  tick(ctx);
  return ctx.finish();
}

export function bjDrainOutbox(stIn: BjState): { state: BjState; items: OutboxItem[] } {
  const st = structuredClone(stIn);
  const items = st.outbox;
  st.outbox = [];
  return { state: st, items };
}
