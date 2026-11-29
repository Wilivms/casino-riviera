import { bjValue, type Card } from "../cards.js";
import { basicStrategyFor, MAX_HANDS, type BjDecision, type BjMode, type LegalOptions } from "./rules.js";

const VALUES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const P: Record<number, number> = { 2: 1 / 13, 3: 1 / 13, 4: 1 / 13, 5: 1 / 13, 6: 1 / 13, 7: 1 / 13, 8: 1 / 13, 9: 1 / 13, 10: 4 / 13, 11: 1 / 13 };

export type Policy = "basic" | "optimal";

interface Outcome {
  ev: number;
  stake: number;
}

function addCard(total: number, soft: boolean, v: number): [number, boolean] {
  if (v === 11) return total + 11 <= 21 ? [total + 11, true] : [total + 1, soft];
  const t = total + v;
  if (t > 21 && soft) return [t - 10, false];
  return [t, soft];
}

export const dealerBlackjackChance = (up: number): number => (up === 11 ? P[10]! : up === 10 ? P[11]! : 0);

export function dealerDistribution(up: number, conditionNoBlackjack: boolean): number[] {
  const memo = new Map<string, number[]>();
  const from = (total: number, soft: boolean): number[] => {
    if (total >= 17) {
      const out = [0, 0, 0, 0, 0, 0];
      if (total > 21) out[5] = 1;
      else out[total - 17] = 1;
      return out;
    }
    const key = `${total}|${soft}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const out = [0, 0, 0, 0, 0, 0];
    for (const v of VALUES) {
      const [t, s] = addCard(total, soft, v);
      const sub = from(t, s);
      for (let i = 0; i < 6; i++) out[i]! += P[v]! * sub[i]!;
    }
    memo.set(key, out);
    return out;
  };
  const [t0, s0] = addCard(0, false, up);
  const out = [0, 0, 0, 0, 0, 0];
  let mass = 0;
  for (const v of VALUES) {
    if (conditionNoBlackjack && ((up === 11 && v === 10) || (up === 10 && v === 11))) continue;
    const [t, s] = addCard(t0, s0, v);
    const sub = from(t, s);
    for (let i = 0; i < 6; i++) out[i]! += P[v]! * sub[i]!;
    mass += P[v]!;
  }
  return out.map((x) => x / mass);
}

class Solver {
  private readonly dist: number[];
  private readonly memo = new Map<string, Outcome>();

  constructor(
    readonly up: number,
    readonly policy: Policy,
  ) {
    this.dist = dealerDistribution(up, true);
  }

  stand(total: number): number {
    if (total > 21) return -1;
    const d = this.dist;
    let ev = d[5]!;
    for (let i = 0; i < 5; i++) {
      const dt = 17 + i;
      if (total > dt) ev += d[i]!;
      else if (total < dt) ev -= d[i]!;
    }
    return ev;
  }

  legal(two: boolean, pair: number | null, afterSplit: boolean, hands: number): LegalOptions {
    return {
      dbl: two,
      split: two && pair !== null && hands < MAX_HANDS && !(afterSplit && pair === 11),
      sur: two && !afterSplit && hands === 1,
    };
  }

  action(a: BjDecision, total: number, soft: boolean, pair: number | null, afterSplit: boolean, hands: number): Outcome {
    switch (a) {
      case "stand":
        return { ev: this.stand(total), stake: 1 };
      case "sur":
        return { ev: -0.5, stake: 1 };
      case "dbl": {
        let ev = 0;
        for (const v of VALUES) {
          const [t] = addCard(total, soft, v);
          ev += P[v]! * 2 * this.stand(t);
        }
        return { ev, stake: 2 };
      }
      case "hit": {
        let ev = 0;
        let stake = 0;
        for (const v of VALUES) {
          const [t, s] = addCard(total, soft, v);
          if (t > 21) {
            ev -= P[v]!;
            stake += P[v]!;
          } else {
            const o = this.play(t, s, false, null, afterSplit, hands);
            ev += P[v]! * o.ev;
            stake += P[v]! * o.stake;
          }
        }
        return { ev, stake };
      }
      case "split": {
        const one = this.splitHand(pair as number, hands + 1);
        return { ev: 2 * one.ev, stake: 2 * one.stake };
      }
    }
  }

  splitHand(v: number, hands: number): Outcome {
    let ev = 0;
    let stake = 0;
    for (const c of VALUES) {
      const [t, s] = addCard(...addCard(0, false, v), c);
      if (v === 11) {
        ev += P[c]! * this.stand(t);
        stake += P[c]!;
        continue;
      }
      const o = this.play(t, s, true, c === v ? v : null, true, hands);
      ev += P[c]! * o.ev;
      stake += P[c]! * o.stake;
    }
    return { ev, stake };
  }

  choices(total: number, soft: boolean, two: boolean, pair: number | null, afterSplit: boolean, hands: number): Map<BjDecision, Outcome> {
    const lg = this.legal(two, pair, afterSplit, hands);
    const out = new Map<BjDecision, Outcome>();
    out.set("stand", this.action("stand", total, soft, pair, afterSplit, hands));
    if (total < 21) out.set("hit", this.action("hit", total, soft, pair, afterSplit, hands));
    if (lg.dbl) out.set("dbl", this.action("dbl", total, soft, pair, afterSplit, hands));
    if (lg.sur) out.set("sur", this.action("sur", total, soft, pair, afterSplit, hands));
    if (lg.split) out.set("split", this.action("split", total, soft, pair, afterSplit, hands));
    return out;
  }

  play(total: number, soft: boolean, two: boolean, pair: number | null, afterSplit: boolean, hands: number): Outcome {
    if (total >= 21) return { ev: this.stand(total), stake: 1 };
    const key = `${total}|${soft}|${two}|${pair}|${afterSplit}|${hands}`;
    const hit = this.memo.get(key);
    if (hit) return hit;
    let result: Outcome;
    if (this.policy === "basic") {
      const lg = this.legal(two, pair, afterSplit, hands);
      result = this.action(basicStrategyFor(total, soft, pair, this.up, lg), total, soft, pair, afterSplit, hands);
    } else {
      let best: Outcome | null = null;
      for (const o of this.choices(total, soft, two, pair, afterSplit, hands).values()) {
        if (!best || o.ev > best.ev) best = o;
      }
      result = best as Outcome;
    }
    this.memo.set(key, result);
    return result;
  }
}

const solvers = new Map<string, Solver>();
function solver(up: number, policy: Policy): Solver {
  const key = `${up}|${policy}`;
  let s = solvers.get(key);
  if (!s) {
    s = new Solver(up, policy);
    solvers.set(key, s);
  }
  return s;
}

function adjust(o: Outcome, up: number, mode: BjMode): number {
  if (mode === "fast") return o.ev;
  const pb = dealerBlackjackChance(up);
  return (1 - pb) * o.ev - pb * o.stake;
}

export interface HandSpot {
  cards: readonly Card[];
  upcard: Card;
  afterSplit: boolean;
  hands: number;
  mode: BjMode;
}

function spotState(spot: HandSpot): { total: number; soft: boolean; two: boolean; pair: number | null } {
  let total = 0;
  let soft = false;
  for (const c of spot.cards) [total, soft] = addCard(total, soft, bjValue(c));
  const two = spot.cards.length === 2;
  const [c0, c1] = spot.cards;
  const pair = two && c0 !== undefined && c1 !== undefined && bjValue(c0) === bjValue(c1) ? bjValue(c0) : null;
  return { total, soft, two, pair };
}

export function actionValues(spot: HandSpot, policy: Policy = "optimal"): Partial<Record<BjDecision, number>> {
  const up = bjValue(spot.upcard);
  const s = solver(up, policy);
  const st = spotState(spot);
  const out: Partial<Record<BjDecision, number>> = {};
  for (const [a, o] of s.choices(st.total, st.soft, st.two, st.pair, spot.afterSplit, spot.hands)) {
    out[a] = adjust(o, up, spot.mode);
  }
  return out;
}

export interface DecisionGrade {
  chosen: BjDecision;
  best: BjDecision;
  evChosen: number;
  evBest: number;
  evLoss: number;
}

export function gradeDecision(spot: HandSpot, chosen: BjDecision): DecisionGrade {
  const values = actionValues(spot, "optimal");
  let best: BjDecision = "stand";
  let evBest = -Infinity;
  for (const [a, v] of Object.entries(values) as [BjDecision, number][]) {
    if (v > evBest) {
      evBest = v;
      best = a;
    }
  }
  const evChosen = values[chosen] ?? -Infinity;
  return { chosen, best, evChosen, evBest, evLoss: Math.max(0, evBest - evChosen) };
}

export function insuranceValue(trueCountTensRatio: number): number {
  return 3 * trueCountTensRatio - 1;
}

export function roundExpectation(mode: BjMode, policy: Policy = "basic"): number {
  let total = 0;
  for (const up of VALUES) {
    const s = solver(up, policy);
    const pb = dealerBlackjackChance(up);
    let evNoBj = 0;
    let stake = 0;
    let pNatural = 0;
    for (const a of VALUES) {
      for (const b of VALUES) {
        const w = P[a]! * P[b]!;
        const [t, soft] = addCard(...addCard(0, false, a), b);
        if (t === 21) {
          pNatural += w;
          continue;
        }
        const o = s.play(t, soft, true, a === b ? a : null, false, 1);
        evNoBj += w * o.ev;
        stake += w * o.stake;
      }
    }
    const naturalEv = pNatural * 1.5;
    const evGivenNoBj = naturalEv + evNoBj;
    const lossOnBj = mode === "fast" ? 1 - pNatural : stake;
    const ev = (1 - pb) * evGivenNoBj - pb * lossOnBj;
    total += P[up]! * ev;
  }
  return total;
}
