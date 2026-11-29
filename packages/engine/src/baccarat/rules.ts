import { baccaratValue, rankIndex, type Card } from "../cards.js";

export type Winner = "P" | "B" | "T";
export const SPOTS = ["Player", "Banker", "Égalité", "Paire Player", "Paire Banker", "Dragon Player", "Dragon Banker"] as const;
export const SPOT_KEYS = ["player", "banker", "tie", "playerPair", "bankerPair", "dragonPlayer", "dragonBanker"] as const;
export type SpotKey = (typeof SPOT_KEYS)[number];
export const DRAGON_PAYS: Record<number, number> = { 9: 30, 8: 10, 7: 6, 6: 4, 5: 2, 4: 1 };

export interface CoupResult {
  w: Winner;
  pt: number;
  kt: number;
  pn: 0 | 1;
  kn: 0 | 1;
  pp: 0 | 1;
  bp: 0 | 1;
}

export const points = (cards: readonly Card[]): number => cards.reduce((a, c) => a + baccaratValue(c), 0) % 10;

export function bankerDraws(bankerTotal: number, playerThird: number | null): boolean {
  if (playerThird === null) return bankerTotal <= 5;
  if (bankerTotal <= 2) return true;
  if (bankerTotal === 3) return playerThird !== 8;
  if (bankerTotal === 4) return playerThird >= 2 && playerThird <= 7;
  if (bankerTotal === 5) return playerThird >= 4 && playerThird <= 7;
  if (bankerTotal === 6) return playerThird === 6 || playerThird === 7;
  return false;
}

export function playerDraws(playerTotal: number, bankerTotal: number): boolean {
  if (playerTotal >= 8 || bankerTotal >= 8) return false;
  return playerTotal <= 5;
}

export function resolveCoup(p: readonly Card[], k: readonly Card[]): CoupResult {
  const pt = points(p);
  const kt = points(k);
  return {
    w: pt > kt ? "P" : kt > pt ? "B" : "T",
    pt,
    kt,
    pn: p.length === 2 && pt >= 8 ? 1 : 0,
    kn: k.length === 2 && kt >= 8 ? 1 : 0,
    pp: p.length >= 2 && rankIndex(p[0] as Card) === rankIndex(p[1] as Card) ? 1 : 0,
    bp: k.length >= 2 && rankIndex(k[0] as Card) === rankIndex(k[1] as Card) ? 1 : 0,
  };
}

export function playCoup(draw: () => Card): { p: Card[]; k: Card[]; res: CoupResult } {
  const p = [draw()];
  const k = [draw()];
  p.push(draw());
  k.push(draw());
  const pt = points(p);
  const kt = points(k);
  let third: number | null = null;
  if (playerDraws(pt, kt)) {
    const c = draw();
    p.push(c);
    third = baccaratValue(c);
  }
  if (pt < 8 && kt < 8 && bankerDraws(kt, third)) k.push(draw());
  return { p, k, res: resolveCoup(p, k) };
}

export function spotReturn(res: CoupResult, spot: number, amount: number, noCommission: boolean): number {
  if (!amount) return 0;
  const { w, pt, kt } = res;
  switch (spot) {
    case 0:
      return w === "P" ? amount * 2 : w === "T" ? amount : 0;
    case 1:
      if (w === "B") return noCommission ? (kt === 6 ? amount * 1.5 : amount * 2) : amount * 1.95;
      return w === "T" ? amount : 0;
    case 2:
      return w === "T" ? amount * 9 : 0;
    case 3:
      return res.pp ? amount * 12 : 0;
    case 4:
      return res.bp ? amount * 12 : 0;
    case 5:
    case 6: {
      const side = spot === 5 ? "P" : "B";
      const nat = side === "P" ? res.pn : res.kn;
      if (w === "T") return res.pn || res.kn ? amount : 0;
      if (w !== side) return 0;
      if (nat) return amount * 2;
      const m = DRAGON_PAYS[Math.abs(pt - kt)];
      return m ? amount * (m + 1) : 0;
    }
    default:
      throw new Error(`unknown baccarat spot ${spot}`);
  }
}

export function exactEdges(decks: number, noCommission: boolean): number[] {
  const counts = new Array<number>(10).fill(4 * decks);
  counts[0] = 16 * decks;
  const totalCards = 52 * decks;
  const ev = new Array<number>(7).fill(0);
  const fakeCard = (v: number): Card => (v === 0 ? 9 : v - 1);
  const settle = (p: number[], k: number[], w: number): void => {
    const res = resolveCoup(p.map(fakeCard), k.map(fakeCard));
    res.pp = 0;
    res.bp = 0;
    for (const spot of [0, 1, 2, 5, 6]) ev[spot]! += w * (spotReturn(res, spot, 1, noCommission) - 1);
  };
  const left = counts.slice();
  let remainingCards = totalCards;
  const take = (v: number): number => {
    const n = left[v]!;
    left[v] = n - 1;
    remainingCards -= 1;
    return n / (remainingCards + 1);
  };
  const put = (v: number): void => {
    left[v]! += 1;
    remainingCards += 1;
  };
  for (let a = 0; a < 10; a++) {
    const wa = take(a);
    for (let b = 0; b < 10; b++) {
      const wb = wa * take(b);
      for (let c = 0; c < 10; c++) {
        const wc = wb * take(c);
        for (let d = 0; d < 10; d++) {
          const wd = wc * take(d);
          const p = [a, c];
          const k = [b, d];
          const pt = (a + c) % 10;
          const kt = (b + d) % 10;
          if (!playerDraws(pt, kt)) {
            if (pt < 8 && kt < 8 && bankerDraws(kt, null)) {
              for (let e = 0; e < 10; e++) {
                const we = wd * take(e);
                settle(p, [...k, e], we);
                put(e);
              }
            } else settle(p, k, wd);
          } else {
            for (let e = 0; e < 10; e++) {
              const we = wd * take(e);
              if (bankerDraws(kt, e)) {
                for (let f = 0; f < 10; f++) {
                  const wf = we * take(f);
                  settle([...p, e], [...k, f], wf);
                  put(f);
                }
              } else settle([...p, e], k, we);
              put(e);
            }
          }
          put(d);
        }
        put(c);
      }
      put(b);
    }
    put(a);
  }
  const pairP = (13 * (4 * decks) * (4 * decks - 1)) / (totalCards * (totalCards - 1));
  ev[3] = pairP * 12 - 1;
  ev[4] = pairP * 12 - 1;
  return ev.map((x) => -x);
}
