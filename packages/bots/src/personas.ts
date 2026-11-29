export type BjStyle = "basic" | "counter" | "gambler" | "martingale";
export type BaccStyle = "banker" | "streak" | "martingale";
export type PokerStyle = "tight" | "lag" | "loose" | "math";

export interface BjPersona {
  id: string;
  peer: string;
  name: string;
  style: BjStyle;
  unit: number;
  maxBet: number;
  seat: number;
}

export interface BaccPersona {
  id: string;
  peer: string;
  name: string;
  style: BaccStyle;
  unit: number;
  maxBet: number;
  seat: number;
}

export interface PokerPersona {
  id: string;
  peer: string;
  name: string;
  style: PokerStyle;
  llm: boolean;
  voice: string;
  buyIn: number;
}

export const BJ_PERSONAS: BjPersona[] = [
  { id: "prof", peer: "bot:Le Prof", name: "Le Prof", style: "basic", unit: 2500, maxBet: 50_000, seat: 0 },
  { id: "flambeur", peer: "bot:Le Flambeur", name: "Le Flambeur", style: "gambler", unit: 2500, maxBet: 50_000, seat: 2 },
  { id: "compteur", peer: "bot:Le Compteur", name: "Le Compteur", style: "counter", unit: 500, maxBet: 20_000, seat: 4 },
  { id: "martingale", peer: "bot:Le Martingale", name: "Le Martingale", style: "martingale", unit: 1000, maxBet: 64_000, seat: 3 },
];

export const BACC_PERSONAS: BaccPersona[] = [
  { id: "prof", peer: "bot:Le Prof", name: "Le Prof", style: "banker", unit: 2500, maxBet: 50_000, seat: 0 },
  { id: "superstitieuse", peer: "bot:La Superstitieuse", name: "La Superstitieuse", style: "streak", unit: 2500, maxBet: 50_000, seat: 2 },
  { id: "martingale", peer: "bot:Le Martingale", name: "Le Martingale", style: "martingale", unit: 1000, maxBet: 40_000, seat: 4 },
];

export const POKER_PERSONAS: PokerPersona[] = [
  { id: "roc", peer: "bot:Le Roc", name: "Le Roc", style: "tight", llm: false, voice: "", buyIn: 40_000 },
  { id: "requin", peer: "bot:Le Requin", name: "Le Requin", style: "lag", llm: true, voice: "Aggressive Riviera regular, dry wit, needles opponents, never reveals his cards.", buyIn: 40_000 },
  { id: "touriste", peer: "bot:Le Touriste", name: "Le Touriste", style: "loose", llm: true, voice: "Cheerful tourist on holiday, calls too much, chats about the sea and the buffet.", buyIn: 40_000 },
  { id: "calculatrice", peer: "bot:La Calculatrice", name: "La Calculatrice", style: "math", llm: false, voice: "", buyIn: 40_000 },
];

export function personaByPeer<T extends { peer: string }>(list: readonly T[], peer: string): T | undefined {
  return list.find((p) => p.peer === peer);
}
