import { bjValue, isRed, rankIndex, suitIndex, type Card } from "../cards.js";

export type BjMode = "fast" | "real";
export type BjDecision = "hit" | "stand" | "dbl" | "split" | "sur";
export type BjInsuranceDecision = "ins" | "noins" | "even";
export type BjResult = "" | "bj" | "win" | "push" | "lose" | "bust" | "sur" | "em";

export const MAX_HANDS = 5;
export const PAIRS_PAYS = { perfect: 25, colored: 12, mixed: 6 } as const;
export const T213_PAYS = { suitedTrips: 100, straightFlush: 40, trips: 30, straight: 10, flush: 5 } as const;

export interface HandValue {
  total: number;
  soft: boolean;
}

export function handValue(cards: readonly Card[]): HandValue {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const v = bjValue(c);
    if (v === 11) aces += 1;
    total += v;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return { total, soft: aces > 0 };
}

export const handTotal = (cards: readonly Card[]): number => handValue(cards).total;
export const isBlackjack = (cards: readonly Card[]): boolean => cards.length === 2 && handTotal(cards) === 21;

export interface LegalOptions {
  dbl: boolean;
  split: boolean;
  sur: boolean;
}

export function basicStrategyFor(
  total: number,
  soft: boolean,
  pairValue: number | null,
  upValue: number,
  legal: LegalOptions,
): BjDecision {
  const u = upValue;
  const t = total;
  if (legal.split && pairValue !== null) {
    const p = pairValue;
    if (p === 11 || p === 8) return "split";
    if (p === 9 && u !== 7 && u < 10) return "split";
    if ((p === 7 || p === 2 || p === 3) && u <= 7) return "split";
    if (p === 6 && u <= 6) return "split";
    if (p === 4 && (u === 5 || u === 6)) return "split";
  }
  if (legal.sur && !soft) {
    if (t === 16 && u >= 9) return "sur";
    if (t === 15 && u === 10) return "sur";
  }
  if (soft) {
    if (t >= 19) return "stand";
    if (t === 18) return u >= 3 && u <= 6 && legal.dbl ? "dbl" : u <= 8 ? "stand" : "hit";
    if (t === 17) return u >= 3 && u <= 6 && legal.dbl ? "dbl" : "hit";
    if (t === 15 || t === 16) return u >= 4 && u <= 6 && legal.dbl ? "dbl" : "hit";
    if (t === 13 || t === 14) return u >= 5 && u <= 6 && legal.dbl ? "dbl" : "hit";
    return "hit";
  }
  if (t >= 17) return "stand";
  if (t >= 13) return u <= 6 ? "stand" : "hit";
  if (t === 12) return u >= 4 && u <= 6 ? "stand" : "hit";
  if (t === 11) return u <= 10 && legal.dbl ? "dbl" : "hit";
  if (t === 10) return u <= 9 && legal.dbl ? "dbl" : "hit";
  if (t === 9) return u >= 3 && u <= 6 && legal.dbl ? "dbl" : "hit";
  return "hit";
}

export function basicStrategy(cards: readonly Card[], upcard: Card, legal: LegalOptions): BjDecision {
  const { total, soft } = handValue(cards);
  const c0 = cards[0];
  const c1 = cards[1];
  const pair = cards.length === 2 && c0 !== undefined && c1 !== undefined && bjValue(c0) === bjValue(c1) ? bjValue(c0) : null;
  return basicStrategyFor(total, soft, pair, bjValue(upcard), legal);
}

export function pairsSideBet(a: Card, b: Card): number {
  if (rankIndex(a) !== rankIndex(b)) return 0;
  if (suitIndex(a) === suitIndex(b)) return PAIRS_PAYS.perfect;
  if (isRed(a) === isRed(b)) return PAIRS_PAYS.colored;
  return PAIRS_PAYS.mixed;
}

export function twentyOnePlusThree(cards: readonly [Card, Card, Card]): number {
  const suited = cards.every((c) => suitIndex(c) === suitIndex(cards[0]));
  const trips = cards.every((c) => rankIndex(c) === rankIndex(cards[0]));
  const v = cards.map((c) => rankIndex(c) + 1).sort((a, b) => a - b) as [number, number, number];
  const straight = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 1 && v[1] === 12 && v[2] === 13);
  if (trips && suited) return T213_PAYS.suitedTrips;
  if (straight && suited) return T213_PAYS.straightFlush;
  if (trips) return T213_PAYS.trips;
  if (straight) return T213_PAYS.straight;
  if (suited) return T213_PAYS.flush;
  return 0;
}

export function handReturn(result: BjResult, bet: number, dealerBlackjack: boolean, mode: BjMode): number {
  switch (result) {
    case "bj":
      return bet * 2.5;
    case "win":
    case "em":
      return bet * 2;
    case "push":
      return bet;
    case "sur":
      return dealerBlackjack && mode === "real" ? 0 : bet / 2;
    default:
      return 0;
  }
}

export interface SettleHand {
  cards: readonly Card[];
  split: boolean;
  surrendered: boolean;
  evenMoney: boolean;
}

export function settleHand(hand: SettleHand, dealer: readonly Card[]): BjResult {
  const dealerTotal = handTotal(dealer);
  const dealerBj = isBlackjack(dealer);
  const natural = !hand.split && isBlackjack(hand.cards);
  const v = handTotal(hand.cards);
  if (hand.evenMoney && natural) return "em";
  if (hand.surrendered) return "sur";
  if (v > 21) return "bust";
  if (natural && !dealerBj) return "bj";
  if (dealerBj && !natural) return "lose";
  if (natural && dealerBj) return "push";
  if (dealerTotal > 21 || v > dealerTotal) return "win";
  if (v === dealerTotal) return "push";
  return "lose";
}

export const dealerMustHit = (dealer: readonly Card[]): boolean => handTotal(dealer) < 17;
