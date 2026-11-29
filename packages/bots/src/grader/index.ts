import { bacc, bj, type Card, type DecisionRecord } from "@riviera/engine";

export interface GradedDecision {
  game: DecisionRecord["game"];
  peer: string;
  round: number;
  phase: string;
  action: string;
  best: string;
  ok: boolean;
  evLossCents: number;
  note: string;
}

const OK_EPS = 0.002;

function gradeBlackjack(d: DecisionRecord): GradedDecision | null {
  const c = d.context as {
    cards?: Card[];
    upcard?: Card;
    bet?: number;
    tc?: number;
    mode?: bj.BjMode;
    handsAtSeat?: number;
    natural?: boolean;
    legal?: bj.LegalOptions;
  };
  if (!c.cards || c.upcard === undefined || !c.bet) return null;
  if (d.phase === "ins") {
    const tc = c.tc ?? 0;
    const pTen = Math.min(0.45, Math.max(0.2, 4 / 13 + tc * 0.0085));
    const insEv = 3 * pTen - 1;
    const took = d.action === "ins" || d.action === "even";
    const goodTake = insEv > 0;
    const ok = took === goodTake;
    const stake = c.bet / 2;
    const evLoss = ok ? 0 : Math.abs(insEv) * stake;
    return { game: "bj", peer: d.peer, round: d.round, phase: d.phase, action: d.action, best: goodTake ? "ins" : "noins", ok, evLossCents: Math.round(evLoss), note: `true count ${tc.toFixed(1)}` };
  }
  if (d.action === "timeout_stand") {
    return { game: "bj", peer: d.peer, round: d.round, phase: d.phase, action: "stand", best: "—", ok: false, evLossCents: 0, note: "timed out" };
  }
  const chosen = d.action as bj.BjDecision;
  const split = (c.handsAtSeat ?? 1) > 1;
  const g = bj.gradeDecision({ cards: c.cards, upcard: c.upcard, afterSplit: split, hands: c.handsAtSeat ?? 1, mode: c.mode ?? "fast" }, chosen);
  const ok = g.evLoss <= OK_EPS;
  return {
    game: "bj",
    peer: d.peer,
    round: d.round,
    phase: d.phase,
    action: chosen,
    best: g.best,
    ok,
    evLossCents: Math.round(g.evLoss * c.bet),
    note: `EV ${g.evChosen.toFixed(3)} vs ${g.evBest.toFixed(3)}`,
  };
}

function gradePoker(d: DecisionRecord): GradedDecision | null {
  const c = d.context as { toCall?: number; pot?: number; equityVsRandom?: number; source?: string; raiseTo?: number | null; board?: Card[] };
  if (c.equityVsRandom === undefined || c.toCall === undefined || c.pot === undefined) return null;
  const eq = c.equityVsRandom;
  const toCall = c.toCall;
  const pot = c.pot;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const callEv = eq * (pot + toCall) - toCall;
  let ok = true;
  let best = d.action;
  let loss = 0;
  if (d.action === "fold" && toCall > 0 && eq > potOdds + 0.05) {
    ok = false;
    best = "call";
    loss = Math.max(0, callEv);
  } else if (d.action === "fold" && toCall === 0) {
    ok = false;
    best = "check";
  } else if (d.action === "call" && eq < potOdds - 0.08) {
    ok = false;
    best = "fold";
    loss = Math.max(0, -callEv);
  } else if ((d.action === "raise" || d.action === "allin") && eq < 0.2 && (c.board?.length ?? 0) < 5) {
    ok = true;
    best = d.action;
  }
  return {
    game: "poker",
    peer: d.peer,
    round: d.round,
    phase: d.phase,
    action: d.action,
    best,
    ok,
    evLossCents: Math.round(loss),
    note: `equity ${(eq * 100).toFixed(0)}% vs pot odds ${(potOdds * 100).toFixed(0)}%${c.source === "timeout" ? " (timeout)" : ""}`,
  };
}

function gradeBaccarat(d: DecisionRecord): GradedDecision | null {
  const c = d.context as { bets?: number[]; nc?: 0 | 1 };
  if (!c.bets) return null;
  const edges = c.nc ? bacc.EDGES_NO_COMMISSION : bacc.EDGES;
  const loss = c.bets.reduce((a, v, k) => a + v * Math.max(0, (edges[k] ?? 0) - (edges[1] ?? 0)), 0);
  const side = c.bets.slice(2).some((v) => v > 0);
  return {
    game: "bacc",
    peer: d.peer,
    round: d.round,
    phase: d.phase,
    action: c.bets.map((v, k) => (v ? `${bacc.SPOT_KEYS[k]}:${v / 100}` : "")).filter(Boolean).join(" "),
    best: "banker",
    ok: !side && (c.bets[0]! > 0 || c.bets[1]! > 0),
    evLossCents: Math.round(loss),
    note: `expected loss ${(c.bets.reduce((a, v, k) => a + v * (edges[k] ?? 0), 0) / 100).toFixed(2)} CHIP`,
  };
}

export function gradeDecision(d: DecisionRecord): GradedDecision | null {
  if (d.game === "bj") return gradeBlackjack(d);
  if (d.game === "poker") return gradePoker(d);
  return gradeBaccarat(d);
}

export interface QualitySummary {
  good: number;
  total: number;
  evLossCents: number;
  score: number;
}

export function summarize(grades: readonly GradedDecision[]): QualitySummary {
  const total = grades.length;
  const good = grades.filter((g) => g.ok).length;
  const evLossCents = grades.reduce((a, g) => a + g.evLossCents, 0);
  return { good, total, evLossCents, score: total ? Math.round((good / total) * 1000) / 10 : 100 };
}
