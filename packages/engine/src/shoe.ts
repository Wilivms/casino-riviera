import { fairDraw, fromHex, shuffleShoe } from "@riviera/fair";
import type { Card } from "./cards.js";

export interface FairInfo {
  commit: string;
  commitSlot: number | null;
  commitTx: string | null;
  publicSeed: string | null;
  publicSeedSlot: number | null;
  lockTx: string | null;
  seed: string | null;
  revealTx: string | null;
}

export interface Shoe {
  id: number;
  decks: number;
  cards: Card[];
  pos: number;
  cut: number;
  fair: FairInfo;
}

export interface SealedShoe {
  id: number;
  decks: number;
  serverSeedHex: string;
  fair: FairInfo;
}

export function openShoe(sealed: SealedShoe, cutRange: readonly [number, number] | null): Shoe {
  if (!sealed.fair.publicSeed) throw new Error(`shoe ${sealed.id} has no public seed locked yet`);
  const params = {
    serverSeed: fromHex(sealed.serverSeedHex),
    publicSeed: sealed.fair.publicSeed.toLowerCase(),
    nonce: sealed.id,
  };
  const cards = shuffleShoe({ ...params, decks: sealed.decks });
  const cut = cutRange ? cutRange[0] + fairDraw({ ...params, label: "cut" }, cutRange[1] - cutRange[0] + 1) : 0;
  return { id: sealed.id, decks: sealed.decks, cards, pos: 0, cut, fair: { ...sealed.fair } };
}

export const remaining = (shoe: Shoe): number => shoe.cards.length - shoe.pos;

export function drawCard(shoe: Shoe): Card {
  const c = shoe.cards[shoe.pos];
  if (c === undefined) throw new Error(`shoe ${shoe.id} is exhausted`);
  shoe.pos += 1;
  return c;
}
