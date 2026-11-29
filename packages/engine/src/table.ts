import type { Cents } from "./money.js";
import type { FairInfo, SealedShoe } from "./shoe.js";

export type GameKind = "bj" | "bacc" | "poker";
export type ParticipantKind = "bot" | "agent" | "human";
export type ParticipantStatus = "seated" | "waiting" | "left" | "finished";

export interface Participant {
  peer: string;
  kind: ParticipantKind;
  name: string;
  stack: Cents;
  startStack: Cents;
  seat: number;
  status: ParticipantStatus;
  joinedAt: number;
  lastActionAt: number;
  leaving: boolean;
  handsPlayed: number;
  maxHands: number | null;
  idleRounds: number;
  endReason: string | null;
  botId: string | null;
  memo?: Record<string, number>;
}

export interface AnimEvent {
  k: string;
  [key: string]: string | number | boolean | null;
}

export interface Frame<S> {
  seq: number;
  at: number;
  a: AnimEvent | null;
  S: S;
}

export interface DecisionRecord {
  game: GameKind;
  round: number;
  peer: string;
  phase: string;
  action: string;
  context: Record<string, unknown>;
  at: number;
}

export interface RoundRecord {
  game: GameKind;
  tableId: string;
  round: number;
  shoeId: number;
  firstCard: number;
  lastCard: number;
  deltas: Record<string, Cents>;
  rake: Cents;
  summary: Record<string, unknown>;
  at: number;
}

export interface CashoutRecord {
  peer: string;
  amount: Cents;
  reason: string;
  at: number;
}

export interface ShoeClosedRecord {
  shoeId: number;
  fair: FairInfo;
  cardsDealt: number;
  at: number;
}

export type OutboxItem =
  | { type: "round"; round: RoundRecord }
  | { type: "decision"; decision: DecisionRecord }
  | { type: "cashout"; cashout: CashoutRecord }
  | { type: "shoe_closed"; shoe: ShoeClosedRecord }
  | { type: "shoe_opened"; shoeId: number; fair: FairInfo; at: number }
  | { type: "participant_done"; peer: string; reason: string; at: number };

export interface ShoeSupply {
  provideShoe(tableId: string, decks: number): SealedShoe | null;
}

export class GameError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function fail(code: string, message: string): never {
  throw new GameError(code, message);
}

export const MAX_STEPS_PER_ADVANCE = 400;
export const FRAME_TAIL = 120;
