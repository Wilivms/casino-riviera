import type { GradedDecision } from "@riviera/bots";
import type { RoundRecord } from "@riviera/engine";

export interface BadgeDef {
  id: number;
  name: string;
}

export const BADGES: BadgeDef[] = [
  { id: 0, name: "Natural x3" },
  { id: 1, name: "Insurance Refuser" },
  { id: 2, name: "River Bluff" },
  { id: 3, name: "Basic Strategy Master" },
  { id: 4, name: "Banker Loyalist" },
  { id: 5, name: "Dragon Slayer" },
  { id: 6, name: "Table Shark" },
  { id: 7, name: "High Roller" },
];

export interface BadgeCounters {
  naturals: number;
  insuranceRefused: number;
  bjDecisions: number;
  bjPerfect: boolean;
  bankerOnly: number;
  riverBluffWon: number;
  dragon30: number;
  highRoller: number;
  arenaWin: number;
}

export const emptyCounters = (): BadgeCounters => ({
  naturals: 0,
  insuranceRefused: 0,
  bjDecisions: 0,
  bjPerfect: true,
  bankerOnly: 0,
  riverBluffWon: 0,
  dragon30: 0,
  highRoller: 0,
  arenaWin: 0,
});

interface BjSeatSummary {
  peer: string;
  bets: number[];
  hands: { result: string; bet: number }[];
}
interface BaccSeatSummary {
  peer: string;
  bets: number[];
  paid: number;
}

export function countRound(c: BadgeCounters, peer: string, r: RoundRecord): BadgeCounters {
  const next = { ...c };
  if (r.game === "bj") {
    const seats = (r.summary.seats as BjSeatSummary[]).filter((s) => s.peer === peer);
    for (const s of seats) {
      next.naturals += s.hands.filter((h) => h.result === "bj").length;
      if ((s.bets[0] ?? 0) >= 50_000) next.highRoller += 1;
    }
  } else if (r.game === "bacc") {
    const seats = (r.summary.seats as BaccSeatSummary[]).filter((s) => s.peer === peer);
    const res = r.summary.result as { w: string; pt: number; kt: number; pn: number; kn: number };
    for (const s of seats) {
      const onlyBanker = (s.bets[1] ?? 0) > 0 && s.bets.every((v, i) => i === 1 || v === 0);
      next.bankerOnly = onlyBanker ? next.bankerOnly + 1 : 0;
      const margin = Math.abs(res.pt - res.kt);
      const dragonSide = res.w === "P" ? 5 : res.w === "B" ? 6 : -1;
      if (dragonSide > 0 && (s.bets[dragonSide] ?? 0) > 0 && margin === 9 && !(res.pn || res.kn)) next.dragon30 += 1;
      if (s.bets.reduce((a, v) => a + v, 0) >= 50_000) next.highRoller += 1;
    }
  }
  return next;
}

export function countDecision(c: BadgeCounters, g: GradedDecision): BadgeCounters {
  const next = { ...c };
  if (g.game === "bj" && g.phase === "ins" && g.action === "noins") next.insuranceRefused += 1;
  if (g.game === "bj" && g.phase === "play") {
    next.bjDecisions += 1;
    if (!g.ok) next.bjPerfect = false;
  }
  return next;
}

export function riverBluffWon(peer: string, r: RoundRecord, decisions: { action: string; phase: string; eq: number }[]): boolean {
  if (r.game !== "poker") return false;
  const won = (r.deltas[peer] ?? 0) > 0;
  return won && decisions.some((d) => d.phase === "river" && (d.action === "raise" || d.action === "allin") && d.eq < 0.3);
}

export function earned(c: BadgeCounters): number[] {
  const out: number[] = [];
  if (c.naturals >= 3) out.push(0);
  if (c.insuranceRefused >= 10) out.push(1);
  if (c.riverBluffWon >= 1) out.push(2);
  if (c.bjDecisions >= 20 && c.bjPerfect) out.push(3);
  if (c.bankerOnly >= 20) out.push(4);
  if (c.dragon30 >= 1) out.push(5);
  if (c.arenaWin >= 1) out.push(6);
  if (c.highRoller >= 1) out.push(7);
  return out;
}
