import { cardsChars, type Card } from "../cards.js";
import type { Cents } from "../money.js";
import { Rng, type RngState } from "../rng.js";
import { drawCard, openShoe, type Shoe } from "../shoe.js";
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
import { equity, equityVsRandom } from "./equity.js";
import { evaluate, handNameFr } from "./eval.js";

export const PK_SEATS = 6;
export type PkPhase = "idle" | "pre" | "flop" | "turn" | "river" | "show";
export type PkSeatStatus = "" | "in" | "fold" | "allin" | "leave";

export interface PkSeatState {
  o: string | null;
  by: string | null;
  sid: string;
  stack: Cents;
  bet: Cents;
  tot: Cents;
  st: PkSeatStatus;
  show: Card[];
  act: string;
  ak: number;
  win: Cents;
  buy: Cents;
  out: Cents;
  eq: number | null;
  leaving: boolean;
  leftAt: number;
}

export interface PkConfig {
  tableId: string;
  sb: Cents;
  bb: Cents;
  minBuyIn: Cents;
  maxBuyIn: Cents;
  rakePercent: number;
  rakeCapBb: number;
  timeouts: Record<Exclude<ParticipantKind, "bot">, number>;
  botThinkMs: [number, number];
  llmTimeoutMs: number;
  countdownSec: number;
  pace: number;
  equityIters: number;
}

export interface PkState {
  game: "poker";
  config: PkConfig;
  seq: number;
  hand: number;
  phase: PkPhase;
  btn: number;
  board: Card[];
  pot: Cents;
  cur: Cents;
  minR: Cents;
  turn: number;
  turnStartedAt: number;
  deadline: number | null;
  need: number[];
  cdAt: number | null;
  seats: PkSeatState[];
  holes: Record<number, [Card, Card]>;
  deck: Shoe | null;
  runout: boolean;
  firstTurn: number;
  nextAt: number;
  lockUntil: number;
  botAt: number | null;
  rakeTaken: Cents;
  participants: Record<string, Participant>;
  pendingBot: Record<string, { key: string; action: PkAction }>;
  rng: RngState;
  lastTick: number;
  outbox: OutboxItem[];
  updatedAt: number;
  handLog: { seat: number; action: string; amount: Cents; street: PkPhase }[];
}

export type PkAction =
  | { a: "fold" }
  | { a: "check" }
  | { a: "call" }
  | { a: "allin" }
  | { a: "raise"; to: Cents };

export interface PkBotContext {
  seat: number;
  peer: string;
  hole: [Card, Card];
  board: Card[];
  toCall: Cents;
  pot: Cents;
  minRaiseTo: Cents;
  maxRaiseTo: Cents;
  stack: Cents;
  opponents: number;
  position: number;
  phase: PkPhase;
  key: string;
}

export interface PkHooks extends ShoeSupply {
  botDecide(state: PkState, ctx: PkBotContext): PkAction | null;
  botFallback(state: PkState, ctx: PkBotContext): PkAction;
}

export interface PkViewSeat {
  o: string | null;
  by: string | null;
  sid: string;
  stack: number;
  bet: number;
  tot: number;
  st: PkSeatStatus;
  show: string;
  act: string;
  ak: number;
  win: number;
  buy: number;
  out: number;
  hole?: string;
  eq?: number;
}

export interface PkView {
  seq: number;
  host: string;
  hand: number;
  phase: PkPhase;
  btn: number;
  board: string;
  pot: number;
  cur: number;
  minR: number;
  turn: number;
  tl: number;
  need: number[];
  cd: number;
  seats: PkViewSeat[];
}

export interface PkStepResult {
  state: PkState;
  frames: Frame<PkView>[];
}

export const DEFAULT_PK_CONFIG: Omit<PkConfig, "tableId"> = {
  sb: 100,
  bb: 200,
  minBuyIn: 4_000,
  maxBuyIn: 10_000_000,
  rakePercent: 5,
  rakeCapBb: 3,
  timeouts: { agent: 120_000, human: 25_000 },
  botThinkMs: [900, 1800],
  llmTimeoutMs: 6_000,
  countdownSec: 5,
  pace: 1,
  equityIters: 1500,
};

const blankSeat = (): PkSeatState => ({
  o: null,
  by: null,
  sid: "",
  stack: 0,
  bet: 0,
  tot: 0,
  st: "",
  show: [],
  act: "",
  ak: 0,
  win: 0,
  buy: 0,
  out: 0,
  eq: null,
  leaving: false,
  leftAt: 0,
});

export function createPkTable(config: Partial<PkConfig> & { tableId: string }, rng: RngState, now: number): PkState {
  const full = { ...DEFAULT_PK_CONFIG, ...config };
  return {
    game: "poker",
    config: full,
    seq: 0,
    hand: 0,
    phase: "idle",
    btn: -1,
    board: [],
    pot: 0,
    cur: 0,
    minR: full.bb,
    turn: -1,
    turnStartedAt: 0,
    deadline: null,
    need: [],
    cdAt: null,
    seats: Array.from({ length: PK_SEATS }, blankSeat),
    holes: {},
    deck: null,
    runout: false,
    firstTurn: -1,
    nextAt: now,
    lockUntil: 0,
    botAt: null,
    rakeTaken: 0,
    participants: {},
    pendingBot: {},
    rng: new Rng(rng).state,
    lastTick: -1,
    outbox: [],
    updatedAt: now,
    handLog: [],
  };
}

const fmt = (c: Cents): string => {
  const v = c / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, "");
};

export const humansSeated = (st: PkState): boolean =>
  st.seats.some((s) => s.o && st.participants[s.o]?.kind === "human" && s.st !== "leave");

export function pkView(st: PkState, now: number): PkView {
  const holeCam = !humansSeated(st);
  const live = st.phase !== "idle";
  return {
    seq: st.seq,
    host: "",
    hand: st.hand,
    phase: st.phase,
    btn: st.btn,
    board: cardsChars(st.board),
    pot: st.pot / 100,
    cur: st.cur / 100,
    minR: st.minR / 100,
    turn: st.turn,
    tl: st.deadline === null || st.turn < 0 ? 0 : Math.max(0, Math.min(99, Math.ceil((st.deadline - now) / 1000))),
    need: st.need,
    cd: st.cdAt === null ? -1 : Math.max(0, Math.min(30, Math.ceil((st.cdAt - now) / 1000))),
    seats: st.seats.map((s, i) => {
      const v: PkViewSeat = {
        o: s.o,
        by: s.by,
        sid: s.sid,
        stack: s.stack / 100,
        bet: s.bet / 100,
        tot: s.tot / 100,
        st: s.st,
        show: cardsChars(s.show),
        act: s.act,
        ak: s.ak,
        win: s.win / 100,
        buy: s.buy / 100,
        out: s.out / 100,
      };
      const hole = st.holes[i];
      if (holeCam && live && hole && (s.st === "in" || s.st === "allin" || s.st === "fold")) v.hole = cardsChars(hole);
      if (s.eq !== null && (holeCam || st.phase === "show")) v.eq = s.eq;
      return v;
    }),
  };
}

class Ctx {
  readonly frames: Frame<PkView>[] = [];
  readonly rng: Rng;
  constructor(
    readonly st: PkState,
    public now: number,
    private readonly recordFrames = true,
  ) {
    this.rng = Rng.resume(st.rng);
  }
  pub(a: AnimEvent | null): void {
    this.st.seq += 1;
    this.st.updatedAt = this.now;
    if (this.recordFrames) this.frames.push({ seq: this.st.seq, at: this.now, a, S: pkView(this.st, this.now) });
  }
  at(ms: number): number {
    return this.now + Math.round(ms * this.st.config.pace);
  }
  later(ms: number): void {
    this.st.nextAt = this.at(ms);
  }
  finish(): PkStepResult {
    this.st.rng = this.rng.state;
    return { state: this.st, frames: this.frames };
  }
}

const inHand = (st: PkState, i: number): boolean => st.seats[i]!.st === "in" || st.seats[i]!.st === "allin";
const nextSeat = (i: number, f: (j: number) => boolean): number => {
  for (let k = 1; k <= PK_SEATS; k++) {
    const j = (i + k) % PK_SEATS;
    if (f(j)) return j;
  }
  return -1;
};
const isBotSeat = (st: PkState, i: number): boolean => {
  const o = st.seats[i]!.o;
  return !!o && st.participants[o]?.kind === "bot";
};
const eligible = (st: PkState): number[] =>
  st.seats.flatMap((s, i) => (s.o && s.st !== "leave" && !s.leaving && s.stack > 0 ? [i] : []));

function sid(ctx: Ctx): string {
  return ctx.rng.nextUint32().toString(36).padStart(7, "0").slice(0, 8);
}

export function pkSit(
  stIn: PkState,
  p: Omit<Participant, "seat" | "status" | "joinedAt" | "lastActionAt" | "leaving" | "handsPlayed" | "idleRounds" | "endReason" | "startStack">,
  buyIn: Cents,
  now: number,
): PkStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const existing = st.participants[p.peer];
  if (existing && existing.status === "seated") fail("already_seated", "you already have a seat at this table");
  if (!Number.isInteger(buyIn) || buyIn < st.config.minBuyIn) fail("limit", `the minimum buy-in is ${fmt(st.config.minBuyIn)} CHIP`);
  if (buyIn > st.config.maxBuyIn) fail("limit", `the maximum buy-in is ${fmt(st.config.maxBuyIn)} CHIP`);
  if (buyIn > p.stack) fail("insufficient", `the buy-in is ${fmt(buyIn)} CHIP and you have ${fmt(p.stack)}`);
  const occupied = st.seats.flatMap((s, j) => (s.o ? [j] : []));
  let seat = -1;
  let bestD = -1;
  for (let j = 0; j < PK_SEATS; j++) {
    if (st.seats[j]!.o) continue;
    const d = occupied.length ? Math.min(...occupied.map((o) => Math.min(Math.abs(o - j), PK_SEATS - Math.abs(o - j)))) : j === 0 ? 9 : 0;
    if (d > bestD) {
      bestD = d;
      seat = j;
    }
  }
  if (seat < 0) {
    if (p.kind === "bot") fail("table_full", "no free seat for a bot");
    const botSeat = st.seats.findIndex((s) => s.o && st.participants[s.o]?.kind === "bot" && !s.leaving);
    if (botSeat < 0) fail("table_full", "all six seats are taken by players; try another table");
    requestLeaveMut(ctx, st.seats[botSeat]!.o as string, "make_room");
    if (st.seats[botSeat]!.st === "leave") st.seats[botSeat] = blankSeat();
    if (st.seats[botSeat]!.o) fail("table_full", "the table is full; a bot will leave after this hand, try again in a few seconds");
    seat = botSeat;
  }
  st.participants[p.peer] = {
    ...p,
    stack: p.stack - buyIn,
    seat,
    status: "seated",
    joinedAt: now,
    lastActionAt: now,
    leaving: false,
    handsPlayed: 0,
    idleRounds: 0,
    endReason: null,
    startStack: buyIn,
  };
  st.seats[seat] = { ...blankSeat(), o: p.peer, by: p.kind === "agent" ? p.peer : null, sid: sid(ctx), stack: buyIn, buy: buyIn };
  ctx.pub({ k: "sit", s: seat });
  return ctx.finish();
}

function seatOf(st: PkState, peer: string): number {
  return st.seats.findIndex((s) => s.o === peer && s.st !== "leave");
}

function finalizeLeave(ctx: Ctx, i: number, reason: string): void {
  const st = ctx.st;
  const s = st.seats[i]!;
  const peer = s.o as string;
  s.out += s.stack;
  const cash = s.stack;
  s.stack = 0;
  s.st = "leave";
  s.leftAt = ctx.now;
  s.act = reason === "busted" ? "Plus de jetons" : "Quitte la table";
  s.leaving = false;
  const p = st.participants[peer];
  if (p) {
    p.status = reason === "left" || reason === "leave_table" ? "left" : "finished";
    p.endReason = p.endReason ?? reason;
    if (p.kind !== "bot") st.outbox.push({ type: "cashout", cashout: { peer, amount: cash, reason: p.endReason, at: ctx.now } });
    st.outbox.push({ type: "participant_done", peer, reason: p.endReason, at: ctx.now });
    if (p.kind === "bot") delete st.participants[peer];
  }
}

function requestLeaveMut(ctx: Ctx, peer: string, reason: string): void {
  const st = ctx.st;
  const i = seatOf(st, peer);
  const p = st.participants[peer];
  if (p) p.endReason = p.endReason ?? reason;
  if (i < 0) return;
  const s = st.seats[i]!;
  if (s.st === "in" && st.phase !== "idle" && st.phase !== "show") {
    s.st = "fold";
    s.act = "Couché";
    s.ak += 1;
    st.need = st.need.filter((x) => x !== i);
    if (st.turn === i) afterAction(ctx, i);
  }
  if (inHand(st, i) && st.phase !== "idle" && st.phase !== "show") {
    s.leaving = true;
    ctx.pub({ k: "act", s: i });
    return;
  }
  if (st.phase !== "idle" && st.phase !== "show" && s.st === "fold") {
    s.leaving = true;
    ctx.pub({ k: "act", s: i });
    return;
  }
  finalizeLeave(ctx, i, reason);
  ctx.pub({ k: "leave", s: i });
}

export function pkRequestLeave(stIn: PkState, peer: string, now: number, reason: string): PkStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  requestLeaveMut(ctx, peer, reason);
  return ctx.finish();
}

function afterAction(ctx: Ctx, si: number): void {
  const st = ctx.st;
  const alive = st.seats.flatMap((_, i) => (inHand(st, i) ? [i] : []));
  if (alive.length <= 1 || st.need.length === 0) {
    st.turn = -1;
    st.deadline = null;
    ctx.later(750);
    return;
  }
  setTurn(ctx, nextSeat(si, (j) => st.need.includes(j)));
}

function setTurn(ctx: Ctx, i: number): void {
  const st = ctx.st;
  st.turn = i;
  st.turnStartedAt = ctx.now;
  st.botAt = null;
  const o = st.seats[i]?.o;
  const kind = o ? st.participants[o]?.kind : undefined;
  st.deadline = kind && kind !== "bot" ? ctx.now + st.config.timeouts[kind] : ctx.now + st.config.timeouts.human;
}

export function legalActions(st: PkState, i: number): { canCheck: boolean; canCall: boolean; toCall: Cents; canRaise: boolean; minRaiseTo: Cents; maxRaiseTo: Cents } {
  const s = st.seats[i]!;
  const toCall = Math.max(0, st.cur - s.bet);
  const maxTo = s.bet + s.stack;
  const minTo = st.cur === 0 ? st.config.bb : st.cur + st.minR;
  return {
    canCheck: toCall === 0,
    canCall: toCall > 0,
    toCall: Math.min(toCall, s.stack),
    canRaise: maxTo > st.cur && s.stack > toCall,
    minRaiseTo: Math.min(minTo, maxTo),
    maxRaiseTo: maxTo,
  };
}

function applyAction(ctx: Ctx, si: number, action: PkAction, source: string): void {
  const st = ctx.st;
  const s = st.seats[si]!;
  const toCall = st.cur - s.bet;
  const put = (x: number): number => {
    const amt = Math.max(0, Math.min(s.stack, Math.floor(x)));
    s.stack -= amt;
    s.bet += amt;
    s.tot += amt;
    if (s.stack <= 0) s.st = "allin";
    return amt;
  };
  let amount = 0;
  switch (action.a) {
    case "fold":
      s.st = "fold";
      s.act = "Couché";
      break;
    case "check":
      if (toCall > 0) fail("illegal", `you cannot check: there is ${fmt(toCall)} CHIP to call`);
      s.act = "Parole";
      break;
    case "call":
      if (toCall <= 0) fail("illegal", "there is nothing to call: check instead");
      amount = put(toCall);
      s.act = s.st === "allin" ? "Tapis" : `Suit ${fmt(s.bet)}`;
      break;
    case "raise":
    case "allin": {
      const maxTo = s.bet + s.stack;
      if (action.a === "allin" && maxTo <= st.cur) {
        amount = put(s.stack);
        s.act = "Tapis";
        break;
      }
      let to = action.a === "allin" ? maxTo : Math.floor(action.to);
      const minTo = st.cur === 0 ? st.config.bb : st.cur + st.minR;
      if (!Number.isFinite(to)) fail("illegal", "raise needs a number: the total bet you want on this street");
      if (to > maxTo) to = maxTo;
      if (to <= st.cur) fail("illegal", `a raise must go above the current bet of ${fmt(st.cur)} CHIP`);
      if (to < minTo && to !== maxTo) fail("illegal", `the minimum raise is to ${fmt(minTo)} CHIP (or go all-in with ${fmt(maxTo)})`);
      const inc = to - st.cur;
      const was = st.cur;
      amount = put(to - s.bet);
      if (inc >= st.minR) st.minR = inc;
      st.cur = s.bet;
      s.act = s.st === "allin" ? `Tapis ${fmt(s.bet)}` : was === 0 ? `Mise ${fmt(s.bet)}` : `Relance à ${fmt(s.bet)}`;
      if (inc >= st.minR || was === 0) {
        st.need = st.seats.flatMap((x, i) => (i !== si && x.st === "in" ? [i] : []));
      } else {
        st.need = st.seats.flatMap((x, i) => (i !== si && x.st === "in" && x.bet < st.cur ? [i] : []));
      }
      break;
    }
  }
  s.ak += 1;
  st.need = st.need.filter((x) => x !== si);
  st.lockUntil = ctx.at(600);
  st.handLog.push({ seat: si, action: action.a, amount, street: st.phase });
  const peer = s.o as string;
  const p = st.participants[peer];
  if (p) p.lastActionAt = ctx.now;
  afterAction(ctx, si);
  ctx.pub({ k: "act", s: si, src: source });
}

function recordDecision(ctx: Ctx, si: number, action: PkAction, source: string): void {
  const st = ctx.st;
  const s = st.seats[si]!;
  const hole = st.holes[si];
  if (!s.o || !hole) return;
  const lg = legalActions(st, si);
  const pot = st.pot + st.seats.reduce((a, x) => a + x.bet, 0);
  const opponents = st.seats.filter((x, j) => j !== si && (x.st === "in" || x.st === "allin")).length;
  const eqRandom = equityVsRandom(hole, st.board, Math.max(1, opponents), 300, ctx.rng);
  const holes: (readonly Card[])[] = [];
  const order: number[] = [];
  st.seats.forEach((x, j) => {
    const h = st.holes[j];
    if (h && (x.st === "in" || x.st === "allin")) {
      holes.push(h);
      order.push(j);
    }
  });
  const trueEq = holes.length >= 2 ? (equity(holes, st.board, ctx.rng, 400)[order.indexOf(si)] ?? 0) : 1;
  st.outbox.push({
    type: "decision",
    decision: {
      game: "poker",
      round: st.hand,
      peer: s.o,
      phase: st.phase,
      action: action.a,
      context: {
        seat: si,
        hole,
        board: st.board.slice(),
        toCall: lg.toCall,
        pot,
        raiseTo: action.a === "raise" ? action.to : action.a === "allin" ? s.bet + s.stack : null,
        stack: s.stack,
        opponents,
        equityVsRandom: eqRandom,
        equity: trueEq,
        potOdds: lg.toCall > 0 ? lg.toCall / (pot + lg.toCall) : 0,
        position: (si - st.btn + PK_SEATS) % PK_SEATS,
        source,
      },
      at: ctx.now,
    },
  });
}

export function pkAct(stIn: PkState, peer: string, action: PkAction, now: number): PkStepResult {
  const ctx = new Ctx(structuredClone(stIn), now);
  const st = ctx.st;
  const si = seatOf(st, peer);
  if (si < 0) fail("not_seated", "you are not seated at this table");
  if (!["pre", "flop", "turn", "river"].includes(st.phase)) fail("wrong_phase", "no hand is being played right now; the next one starts shortly");
  if (st.turn !== si) fail("not_your_turn", "it is not your turn to act");
  if (st.seats[si]!.st !== "in") fail("not_your_turn", "you are not active in this hand");
  if (now < st.lockUntil) fail("too_fast", "the previous action is still being shown; try again in a moment");
  recordDecision(ctx, si, action, "player");
  applyAction(ctx, si, action, "player");
  return ctx.finish();
}

function computeEquity(ctx: Ctx): void {
  const st = ctx.st;
  const idx: number[] = [];
  const holes: [Card, Card][] = [];
  st.seats.forEach((s, i) => {
    s.eq = null;
    const h = st.holes[i];
    if (h && (s.st === "in" || s.st === "allin")) {
      idx.push(i);
      holes.push(h);
    }
  });
  if (holes.length < 2) {
    for (const i of idx) st.seats[i]!.eq = 1;
    return;
  }
  const eq = equity(holes, st.board, ctx.rng, st.config.equityIters);
  idx.forEach((i, k) => {
    st.seats[i]!.eq = Math.round((eq[k] ?? 0) * 1000) / 1000;
  });
}

function startHand(ctx: Ctx, hooks: PkHooks): boolean {
  const st = ctx.st;
  const elg = eligible(st);
  if (elg.length < 2) return false;
  const sealed = hooks.provideShoe(st.config.tableId, 1);
  if (!sealed) return false;
  if (st.deck) st.outbox.push({ type: "shoe_closed", shoe: { shoeId: st.deck.id, fair: st.deck.fair, cardsDealt: st.deck.pos, at: ctx.now } });
  st.deck = openShoe(sealed, null);
  st.outbox.push({ type: "shoe_opened", shoeId: st.deck.id, fair: st.deck.fair, at: ctx.now });
  st.hand += 1;
  st.board = [];
  st.pot = 0;
  st.cur = st.config.bb;
  st.minR = st.config.bb;
  st.cdAt = null;
  st.runout = false;
  st.rakeTaken = 0;
  st.holes = {};
  st.handLog = [];
  st.pendingBot = {};
  st.seats.forEach((s, i) => {
    s.bet = 0;
    s.tot = 0;
    s.show = [];
    s.win = 0;
    s.act = "";
    s.eq = null;
    if (s.st !== "leave") s.st = elg.includes(i) ? "in" : "";
  });
  st.btn = nextSeat(st.btn < 0 ? PK_SEATS - 1 : st.btn, (j) => elg.includes(j));
  const sb = elg.length === 2 ? st.btn : nextSeat(st.btn, (j) => elg.includes(j));
  const bb = nextSeat(sb, (j) => elg.includes(j));
  const post = (i: number, x: Cents, label: string): void => {
    const s = st.seats[i]!;
    const amt = Math.min(x, s.stack);
    s.stack -= amt;
    s.bet += amt;
    s.tot += amt;
    if (s.stack <= 0) s.st = "allin";
    s.act = label;
    s.ak += 1;
  };
  post(sb, st.config.sb, "Petite blinde");
  post(bb, st.config.bb, "Grosse blinde");
  st.cur = Math.max(st.seats[bb]!.bet, st.seats[sb]!.bet);
  const deck = st.deck;
  for (const i of elg) st.holes[i] = [drawCard(deck), drawCard(deck)];
  st.need = elg.filter((i) => st.seats[i]!.st === "in");
  st.phase = "pre";
  st.turn = -1;
  st.deadline = null;
  st.firstTurn = nextSeat(bb, (j) => st.need.includes(j));
  computeEquity(ctx);
  ctx.pub({ k: "deal" });
  ctx.later(elg.length * 2 * 260 + 700);
  return true;
}

function collect(st: PkState): void {
  let t = 0;
  for (const s of st.seats) {
    t += s.bet;
    s.bet = 0;
  }
  st.pot += t;
  st.cur = 0;
  st.minR = st.config.bb;
}

function nextStreet(ctx: Ctx): void {
  const st = ctx.st;
  collect(st);
  const order: PkPhase[] = ["pre", "flop", "turn", "river"];
  const k = order.indexOf(st.phase);
  if (k === 3) {
    showdown(ctx);
    return;
  }
  st.phase = order[k + 1] as PkPhase;
  const deck = st.deck as Shoe;
  drawCard(deck);
  if (k === 0) st.board.push(drawCard(deck), drawCard(deck), drawCard(deck));
  else st.board.push(drawCard(deck));
  for (const s of st.seats) if (s.st === "in") s.act = "";
  st.need = st.seats.flatMap((s, i) => (s.st === "in" ? [i] : []));
  if (st.need.length <= 1) st.runout = true;
  st.turn = -1;
  st.deadline = null;
  st.firstTurn = st.runout ? -1 : nextSeat(st.btn, (j) => st.need.includes(j));
  computeEquity(ctx);
  ctx.pub({ k: "street" });
  ctx.later(st.phase === "flop" ? 1500 : 1000);
}

function takeRake(st: PkState, contested: Cents): Cents {
  if (st.board.length === 0 || contested <= 0) return 0;
  const raw = Math.floor((contested * st.config.rakePercent) / 100);
  return Math.min(raw, st.config.bb * st.config.rakeCapBb);
}

function distribute(ctx: Ctx, pay: Record<number, Cents>, rake: Cents, showdownRanks: Record<number, number>): void {
  const st = ctx.st;
  const deltas: Record<string, Cents> = {};
  for (const [k, amt] of Object.entries(pay)) {
    const s = st.seats[+k]!;
    s.stack += amt;
    s.win += amt;
  }
  st.seats.forEach((s) => {
    if (!s.o || s.tot === 0 && s.win === 0) return;
    deltas[s.o] = (deltas[s.o] ?? 0) + s.win - s.tot;
  });
  st.pot = 0;
  for (const s of st.seats) s.bet = 0;
  st.rakeTaken = rake;
  for (const peer of Object.keys(deltas)) {
    const p = st.participants[peer];
    if (!p) continue;
    p.handsPlayed += 1;
    if (p.maxHands !== null && p.handsPlayed >= p.maxHands) {
      p.endReason = p.endReason ?? "hands_done";
      const i = seatOf(st, peer);
      if (i >= 0) st.seats[i]!.leaving = true;
    }
  }
  st.outbox.push({
    type: "round",
    round: {
      game: "poker",
      tableId: st.config.tableId,
      round: st.hand,
      shoeId: st.deck?.id ?? 0,
      firstCard: 0,
      lastCard: st.deck?.pos ?? 0,
      deltas,
      rake,
      summary: {
        board: st.board.slice(),
        holes: st.holes,
        shown: Object.keys(showdownRanks).map(Number),
        ranks: showdownRanks,
        log: st.handLog,
        btn: st.btn,
        pay,
      },
      at: ctx.now,
    },
  });
}

function showdown(ctx: Ctx): void {
  const st = ctx.st;
  collect(st);
  const alive = st.seats.flatMap((_, i) => (inHand(st, i) ? [i] : []));
  const ranks: Record<number, number> = {};
  for (const i of alive) {
    const h = st.holes[i] as [Card, Card];
    ranks[i] = evaluate([...h, ...st.board]);
    st.seats[i]!.show = h.slice();
  }
  const levels = [...new Set(alive.map((i) => st.seats[i]!.tot))].filter((x) => x > 0).sort((a, b) => a - b);
  const order: number[] = [];
  for (let k = 1; k <= PK_SEATS; k++) order.push((st.btn + k) % PK_SEATS);
  const pots: { amount: Cents; elig: number[]; contributors: number }[] = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    let contributors = 0;
    for (const s of st.seats) {
      const part = Math.min(s.tot, L) - Math.min(s.tot, prev);
      amount += part;
      if (part > 0) contributors += 1;
    }
    pots.push({ amount, elig: alive.filter((i) => st.seats[i]!.tot >= L), contributors });
    prev = L;
  }
  const total = st.seats.reduce((a, s) => a + s.tot, 0);
  const inPots = pots.reduce((a, p) => a + p.amount, 0);
  if (pots.length && total > inPots) pots[pots.length - 1]!.amount += total - inPots;
  const contested = pots.filter((p) => p.elig.length >= 2 || p.contributors >= 2).reduce((a, p) => a + p.amount, 0);
  const rake = takeRake(st, contested);
  if (rake > 0 && pots[0]) pots[0].amount -= rake;
  const pay: Record<number, Cents> = {};
  for (const pot of pots) {
    const top = Math.max(...pot.elig.map((i) => ranks[i]!));
    const winners = order.filter((i) => pot.elig.includes(i) && ranks[i] === top);
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    for (const w of winners) {
      pay[w] = (pay[w] ?? 0) + share + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
    }
  }
  for (const i of alive) {
    const s = st.seats[i]!;
    const name = handNameFr(ranks[i]!);
    s.act = pay[i] ? `Gagne ${fmt(pay[i]!)} · ${name}` : name;
    s.ak += 1;
  }
  distribute(ctx, pay, rake, ranks);
  st.phase = "show";
  st.turn = -1;
  st.deadline = null;
  computeShowEquity(st);
  ctx.pub({ k: "win" });
  ctx.later(6500);
}

function computeShowEquity(st: PkState): void {
  for (const s of st.seats) if (s.eq !== null) s.eq = s.win > 0 ? 1 : 0;
}

function uncontested(ctx: Ctx): void {
  const st = ctx.st;
  collect(st);
  const w = st.seats.findIndex((_, i) => inHand(st, i));
  const total = st.seats.reduce((a, s) => a + s.tot, 0);
  const pay: Record<number, Cents> = {};
  let rake = 0;
  if (w >= 0) {
    const others = st.seats.reduce((a, s, i) => (i === w ? a : a + s.tot), 0);
    const matched = Math.min(others, st.seats[w]!.tot);
    rake = takeRake(st, others + matched);
    pay[w] = total - rake;
    st.seats[w]!.act = `Gagne ${fmt(total - rake)}`;
    st.seats[w]!.ak += 1;
  }
  distribute(ctx, pay, rake, {});
  st.phase = "show";
  st.turn = -1;
  st.deadline = null;
  ctx.pub({ k: "win" });
  ctx.later(3800);
}

function endHand(ctx: Ctx): void {
  const st = ctx.st;
  st.phase = "idle";
  st.turn = -1;
  st.need = [];
  st.cdAt = null;
  st.deadline = null;
  st.board = [];
  st.holes = {};
  if (st.deck) {
    st.outbox.push({ type: "shoe_closed", shoe: { shoeId: st.deck.id, fair: st.deck.fair, cardsDealt: st.deck.pos, at: ctx.now } });
    st.deck = null;
  }
  st.seats.forEach((s, i) => {
    s.bet = 0;
    s.tot = 0;
    s.eq = null;
    if (!s.o || s.st === "leave") return;
    const p = st.participants[s.o];
    if (s.leaving) finalizeLeave(ctx, i, p?.endReason ?? "left");
    else if (s.stack <= 0) finalizeLeave(ctx, i, "busted");
    else s.st = "";
  });
  ctx.pub({ k: "end" });
  ctx.later(800);
}

function botContext(st: PkState, i: number): PkBotContext {
  const s = st.seats[i]!;
  const lg = legalActions(st, i);
  return {
    seat: i,
    peer: s.o as string,
    hole: st.holes[i] as [Card, Card],
    board: st.board.slice(),
    toCall: lg.toCall,
    pot: st.pot + st.seats.reduce((a, x) => a + x.bet, 0),
    minRaiseTo: lg.minRaiseTo,
    maxRaiseTo: lg.maxRaiseTo,
    stack: s.stack,
    opponents: Math.max(1, st.seats.filter((x, j) => j !== i && (x.st === "in" || x.st === "allin")).length),
    position: (i - st.btn + PK_SEATS) % PK_SEATS,
    phase: st.phase,
    key: `${st.hand}:${st.phase}:${st.handLog.length}`,
  };
}

function sanitize(st: PkState, i: number, a: PkAction): PkAction {
  const lg = legalActions(st, i);
  if (a.a === "check" && !lg.canCheck) return { a: "fold" };
  if (a.a === "call" && !lg.canCall) return { a: "check" };
  if (a.a === "raise") {
    if (!lg.canRaise) return lg.canCall ? { a: "call" } : { a: "check" };
    const to = Math.max(lg.minRaiseTo, Math.min(lg.maxRaiseTo, Math.round(a.to)));
    return to >= lg.maxRaiseTo ? { a: "allin" } : { a: "raise", to };
  }
  if (a.a === "allin" && st.seats[i]!.stack <= 0) return lg.canCheck ? { a: "check" } : { a: "fold" };
  return a;
}

function stepOnce(ctx: Ctx, hooks: PkHooks): boolean {
  const st = ctx.st;
  const now = ctx.now;
  if (now < st.nextAt) return false;
  let cleared = false;
  st.seats.forEach((s, i) => {
    if (s.st === "leave" && now - s.leftAt > 6000) {
      st.seats[i] = blankSeat();
      cleared = true;
    }
  });
  if (cleared) {
    ctx.pub({ k: "clr" });
    return true;
  }
  switch (st.phase) {
    case "idle": {
      const ok = eligible(st).length >= 2;
      if (ok && st.cdAt === null) {
        st.cdAt = ctx.at(st.config.countdownSec * 1000);
        ctx.pub(null);
        return true;
      }
      if (!ok && st.cdAt !== null) {
        st.cdAt = null;
        ctx.pub(null);
        return true;
      }
      if (ok && st.cdAt !== null && now >= st.cdAt) {
        if (startHand(ctx, hooks)) return true;
        ctx.later(500);
        return false;
      }
      return false;
    }
    case "show":
      endHand(ctx);
      return true;
    default:
      break;
  }
  const alive = st.seats.flatMap((_, i) => (inHand(st, i) ? [i] : []));
  if (alive.length <= 1) {
    uncontested(ctx);
    return true;
  }
  if (st.turn === -1) {
    const inCount = st.seats.filter((s) => s.st === "in").length;
    if (st.runout || st.need.length === 0 || (inCount <= 1 && st.need.every((i) => st.seats[i]!.bet >= st.cur))) {
      nextStreet(ctx);
      return true;
    }
    setTurn(ctx, st.firstTurn >= 0 && st.need.includes(st.firstTurn) ? st.firstTurn : nextSeat(st.btn, (j) => st.need.includes(j)));
    st.firstTurn = -1;
    ctx.pub({ k: "turn" });
    return true;
  }
  const s = st.seats[st.turn];
  if (!s || s.st !== "in") {
    afterAction(ctx, st.turn);
    ctx.pub(null);
    return true;
  }
  if (now < st.lockUntil) return false;
  if (s.leaving) {
    applyAction(ctx, st.turn, { a: st.seats[st.turn]!.bet >= st.cur ? "check" : "fold" }, "leaving");
    return true;
  }
  if (isBotSeat(st, st.turn)) {
    if (st.botAt === null) {
      st.botAt = ctx.at(st.config.botThinkMs[0] + ctx.rng.int(st.config.botThinkMs[1] - st.config.botThinkMs[0] + 1));
      return false;
    }
    if (now < st.botAt) return false;
    const bc = botContext(st, st.turn);
    const pending = st.pendingBot[bc.peer];
    let action: PkAction | null = pending && pending.key === bc.key ? pending.action : hooks.botDecide(st, bc);
    let source = "bot";
    if (!action) {
      if (now - st.turnStartedAt < st.config.llmTimeoutMs * st.config.pace) return false;
      action = hooks.botFallback(st, bc);
      source = "bot_fallback";
    }
    delete st.pendingBot[bc.peer];
    const safe = sanitize(st, st.turn, action);
    const turn = st.turn;
    recordDecision(ctx, turn, safe, source);
    applyAction(ctx, turn, safe, source);
    return true;
  }
  if (st.deadline !== null && now >= st.deadline) {
    const turn = st.turn;
    const a: PkAction = { a: st.seats[turn]!.bet >= st.cur ? "check" : "fold" };
    recordDecision(ctx, turn, a, "timeout");
    applyAction(ctx, turn, a, "timeout");
    return true;
  }
  return false;
}

export function pkSubmitBotDecision(stIn: PkState, peer: string, key: string, action: PkAction): PkState {
  const st = structuredClone(stIn);
  st.pendingBot[peer] = { key, action };
  return st;
}

export function pkAdvance(stIn: PkState, now: number, hooks: PkHooks, opts: { frames?: boolean } = {}): PkStepResult {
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
  const dl = st.turn >= 0 ? st.deadline : st.cdAt;
  if (dl !== null && dl !== undefined) {
    const secs = Math.max(0, Math.ceil((dl - now) / 1000));
    if (secs !== st.lastTick) {
      st.lastTick = secs;
      const human = st.turn >= 0 && !isBotSeat(st, st.turn);
      if (st.turn < 0 || (human && (secs % 5 === 0 || secs <= 8))) ctx.pub(null);
    }
  }
  return ctx.finish();
}

export function pkDrainOutbox(stIn: PkState): { state: PkState; items: OutboxItem[] } {
  const st = structuredClone(stIn);
  const items = st.outbox;
  st.outbox = [];
  return { state: st, items };
}

export function holeOf(st: PkState, peer: string): [Card, Card] | null {
  const i = seatOf(st, peer);
  return i >= 0 ? (st.holes[i] ?? null) : null;
}

export function seatIndexOf(st: PkState, peer: string): number {
  return seatOf(st, peer);
}
