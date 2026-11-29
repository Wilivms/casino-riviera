import { fromHex } from "./bytes.js";
import { FairStream, type StreamParams } from "./stream.js";

export const CARDS_PER_DECK = 52;

export function orderedShoe(decks: number): number[] {
  if (!Number.isInteger(decks) || decks < 1 || decks > 16) {
    throw new Error(`decks must be an integer between 1 and 16, got ${decks}`);
  }
  const cards: number[] = [];
  for (let d = 0; d < decks; d++) for (let c = 0; c < CARDS_PER_DECK; c++) cards.push(c);
  return cards;
}

export function fisherYates<T>(items: readonly T[], stream: FairStream): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = stream.uniform(i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

export interface ShoeParams extends StreamParams {
  decks: number;
}

export function shuffleShoe(params: ShoeParams): number[] {
  return fisherYates(orderedShoe(params.decks), new FairStream(params));
}

export interface ShoeProofInput {
  serverSeedHex: string;
  publicSeedHex: string;
  nonce: number;
  decks: number;
}

export function recomputeShoe(input: ShoeProofInput): number[] {
  return shuffleShoe({
    serverSeed: fromHex(input.serverSeedHex),
    publicSeed: input.publicSeedHex.toLowerCase(),
    nonce: input.nonce,
    decks: input.decks,
  });
}

export function fairDraw(params: StreamParams & { label: string }, bound: number): number {
  return new FairStream(params).uniform(bound);
}
