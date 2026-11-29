export const ALPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export const SUITS = ["S", "H", "D", "C"] as const;

export type Card = number;
export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];

export function assertCard(card: number): asserts card is Card {
  if (!Number.isInteger(card) || card < 0 || card > 51) throw new Error(`invalid card index ${card}`);
}

export const rankIndex = (card: Card): number => card % 13;
export const suitIndex = (card: Card): number => Math.floor(card / 13);
export const rankOf = (card: Card): Rank => RANKS[card % 13] as Rank;
export const suitOf = (card: Card): Suit => SUITS[Math.floor(card / 13)] as Suit;
export const isRed = (card: Card): boolean => suitIndex(card) === 1 || suitIndex(card) === 2;

export function cardChar(card: Card): string {
  assertCard(card);
  return ALPH[card] as string;
}

export function cardsChars(cards: readonly Card[]): string {
  return cards.map(cardChar).join("");
}

export function charCard(ch: string): Card {
  const i = ALPH.indexOf(ch);
  if (i < 0 || ch.length !== 1) throw new Error(`invalid card character ${JSON.stringify(ch)}`);
  return i;
}

export function cardText(card: Card): string {
  return `${rankOf(card)}${suitOf(card)}`;
}

export function cardsText(cards: readonly Card[]): string[] {
  return cards.map(cardText);
}

export function parseCardText(text: string): Card {
  const m = /^(A|[2-9]|10|J|Q|K)([SHDC])$/.exec(text.toUpperCase());
  if (!m) throw new Error(`invalid card text ${JSON.stringify(text)}`);
  return RANKS.indexOf(m[1] as Rank) + 13 * SUITS.indexOf(m[2] as Suit);
}

export const bjValue = (card: Card): number => {
  const r = card % 13;
  return r === 0 ? 11 : r >= 9 ? 10 : r + 1;
};

export const baccaratValue = (card: Card): number => {
  const r = card % 13;
  return r >= 9 ? 0 : r + 1;
};

export const pokerValue = (card: Card): number => {
  const r = card % 13;
  return r === 0 ? 14 : r + 1;
};

export const hiLo = (card: Card): number => {
  const v = bjValue(card);
  return v >= 10 ? -1 : v <= 6 ? 1 : 0;
};
