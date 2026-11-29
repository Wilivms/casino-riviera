import { pokerValue, suitIndex, type Card } from "../cards.js";

export const CATEGORY_NAMES = [
  "high card",
  "pair",
  "two pair",
  "three of a kind",
  "straight",
  "flush",
  "full house",
  "four of a kind",
  "straight flush",
] as const;

export interface HandRank {
  sc: number;
  cat: number;
  tb: number[];
}

const score = (cat: number, tb: readonly number[]): number => {
  let sc = cat;
  for (let i = 0; i < 5; i++) sc = sc * 15 + (tb[i] ?? 0);
  return sc;
};

export function rank5(cards: readonly Card[]): HandRank {
  const v = cards.map(pokerValue).sort((a, b) => b - a);
  const su = cards.map(suitIndex);
  const flush = su.every((x) => x === su[0]);
  const cnt = new Map<number, number>();
  for (const x of v) cnt.set(x, (cnt.get(x) ?? 0) + 1);
  const groups = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let straight = 0;
  if (new Set(v).size === 5) {
    if (v[0]! - v[4]! === 4) straight = v[0]!;
    else if (v[0] === 14 && v[1] === 5) straight = 5;
  }
  let cat: number;
  let tb: number[];
  const g0 = groups[0]!;
  const g1 = groups[1];
  if (straight && flush) [cat, tb] = [8, [straight]];
  else if (g0[1] === 4) [cat, tb] = [7, [g0[0], g1![0]]];
  else if (g0[1] === 3 && g1?.[1] === 2) [cat, tb] = [6, [g0[0], g1[0]]];
  else if (flush) [cat, tb] = [5, v];
  else if (straight) [cat, tb] = [4, [straight]];
  else if (g0[1] === 3) [cat, tb] = [3, groups.map((x) => x[0])];
  else if (g0[1] === 2 && g1?.[1] === 2) [cat, tb] = [2, groups.map((x) => x[0])];
  else if (g0[1] === 2) [cat, tb] = [1, groups.map((x) => x[0])];
  else [cat, tb] = [0, v];
  return { sc: score(cat, tb), cat, tb };
}

export function best7Reference(cards: readonly Card[]): HandRank {
  if (cards.length === 5) return rank5(cards);
  let best: HandRank | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const five = cards.filter((_, i) => i !== a && i !== b);
      if (five.length !== 5) continue;
      const r = rank5(five);
      if (!best || r.sc > best.sc) best = r;
    }
  }
  return best as HandRank;
}

const highStraight = (mask: number): number => {
  for (let hi = 14; hi >= 5; hi--) {
    const need = hi === 5 ? (1 << 5) | (1 << 4) | (1 << 3) | (1 << 2) | (1 << 14) : 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  return 0;
};

export function evaluate(cards: readonly Card[]): number {
  const counts = new Array<number>(15).fill(0);
  const suitMasks = [0, 0, 0, 0];
  const suitCounts = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) {
    const v = pokerValue(c);
    const s = suitIndex(c);
    counts[v]! += 1;
    suitMasks[s]! |= 1 << v;
    suitCounts[s]! += 1;
    mask |= 1 << v;
  }
  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCounts[s]! >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    const sf = highStraight(suitMasks[flushSuit]!);
    if (sf) return score(8, [sf]);
  }
  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  const singles: number[] = [];
  for (let v = 14; v >= 2; v--) {
    const n = counts[v]!;
    if (n === 4) quads.push(v);
    else if (n === 3) trips.push(v);
    else if (n === 2) pairs.push(v);
    else if (n === 1) singles.push(v);
  }
  if (quads.length) {
    const q = quads[0]!;
    let kicker = 0;
    for (let v = 14; v >= 2; v--) if (v !== q && counts[v]! > 0) {
      kicker = v;
      break;
    }
    return score(7, [q, kicker]);
  }
  if (trips.length && (trips.length >= 2 || pairs.length)) {
    const t = trips[0]!;
    const p = Math.max(trips[1] ?? 0, pairs[0] ?? 0);
    return score(6, [t, p]);
  }
  if (flushSuit >= 0) {
    const top: number[] = [];
    for (let v = 14; v >= 2 && top.length < 5; v--) if (suitMasks[flushSuit]! & (1 << v)) top.push(v);
    return score(5, top);
  }
  const st = highStraight(mask);
  if (st) return score(4, [st]);
  if (trips.length) {
    const t = trips[0]!;
    const k = [...pairs, ...singles].sort((a, b) => b - a).slice(0, 2);
    return score(3, [t, ...k]);
  }
  if (pairs.length >= 2) {
    const [hp, lp] = [pairs[0]!, pairs[1]!];
    const rest = [...pairs.slice(2), ...singles].sort((a, b) => b - a);
    return score(2, [hp, lp, rest[0] ?? 0]);
  }
  if (pairs.length === 1) return score(1, [pairs[0]!, ...singles.slice(0, 3)]);
  return score(0, singles.slice(0, 5));
}

export function categoryOf(sc: number): number {
  return Math.floor(sc / 15 ** 5);
}

export function tiebreaksOf(sc: number): number[] {
  const out: number[] = [];
  let x = sc;
  for (let i = 0; i < 5; i++) {
    out.unshift(x % 15);
    x = Math.floor(x / 15);
  }
  return out;
}

const RN: Record<number, [string, string]> = {
  14: ["ace", "aces"], 13: ["king", "kings"], 12: ["queen", "queens"], 11: ["jack", "jacks"], 10: ["ten", "tens"],
  9: ["nine", "nines"], 8: ["eight", "eights"], 7: ["seven", "sevens"], 6: ["six", "sixes"], 5: ["five", "fives"],
  4: ["four", "fours"], 3: ["three", "threes"], 2: ["two", "twos"],
};

export function handName(sc: number): string {
  const cat = categoryOf(sc);
  const t = tiebreaksOf(sc);
  const one = (v: number | undefined) => RN[v ?? 2]![0];
  const many = (v: number | undefined) => RN[v ?? 2]![1];
  switch (cat) {
    case 0: return `${one(t[0])} high`;
    case 1: return `pair of ${many(t[0])}`;
    case 2: return `two pair, ${many(t[0])} and ${many(t[1])}`;
    case 3: return `three ${many(t[0])}`;
    case 4: return `straight to the ${one(t[0])}`;
    case 5: return `flush, ${one(t[0])} high`;
    case 6: return `full house, ${many(t[0])} full of ${many(t[1])}`;
    case 7: return `four ${many(t[0])}`;
    default: return t[0] === 14 ? "royal flush" : `straight flush to the ${one(t[0])}`;
  }
}

const RN_FR: Record<number, [string, string]> = {
  14: ["as", "as"], 13: ["roi", "rois"], 12: ["dame", "dames"], 11: ["valet", "valets"], 10: ["10", "10"], 9: ["9", "9"],
  8: ["8", "8"], 7: ["7", "7"], 6: ["6", "6"], 5: ["5", "5"], 4: ["4", "4"], 3: ["3", "3"], 2: ["2", "2"],
};

export function handNameFr(sc: number): string {
  const cat = categoryOf(sc);
  const t = tiebreaksOf(sc);
  const de = (v: number) => (v === 14 || v === 8 ? "d'" : "de ") + RN_FR[v]![1];
  const au = (v: number) => (v === 14 ? "à l'as" : v === 13 ? "au roi" : v === 12 ? "à la dame" : v === 11 ? "au valet" : `au ${v}`);
  const a = t[0] ?? 2;
  const b = t[1] ?? 2;
  switch (cat) {
    case 0: return `Hauteur ${RN_FR[a]![0]}`;
    case 1: return `Paire ${de(a)}`;
    case 2: return `Double paire, ${RN_FR[a]![1]} et ${RN_FR[b]![1]}`;
    case 3: return `Brelan ${de(a)}`;
    case 4: return `Quinte ${au(a)}`;
    case 5: return `Couleur ${au(a)}`;
    case 6: return `Full aux ${RN_FR[a]![1]} par les ${RN_FR[b]![1]}`;
    case 7: return `Carré ${de(a)}`;
    default: return a === 14 ? "Quinte flush royale" : `Quinte flush ${au(a)}`;
  }
}
