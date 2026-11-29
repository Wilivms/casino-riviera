import "server-only";
import type { GameKind } from "@riviera/engine";
import { AgentError } from "@riviera/runtime";
import { errorMessage, fail, json } from "./http";

export const GAMES: Record<string, GameKind> = { bj: "bj", blackjack: "bj", bacc: "bacc", baccarat: "bacc", poker: "poker" };

export function agentFailure(e: unknown): Response {
  if (e instanceof AgentError) return fail(e.message, e.status);
  return fail(errorMessage(e), 500);
}

export { json };
