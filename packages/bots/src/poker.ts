import { poker } from "@riviera/engine";
import { personaByPeer, POKER_PERSONAS, type PokerPersona } from "./personas.js";
import { decisionRng } from "./rng.js";

const STYLE = {
  tight: { raise: 0.68, call: 0.08, bluff: 0.03 },
  lag: { raise: 0.52, call: -0.03, bluff: 0.16 },
  loose: { raise: 0.8, call: -0.12, bluff: 0.02 },
  math: { raise: 0.6, call: 0, bluff: 0.06 },
} as const;

export function rulePokerDecision(st: poker.PkState, ctx: poker.PkBotContext): poker.PkAction {
  const p: PokerPersona = personaByPeer(POKER_PERSONAS, ctx.peer) ?? (POKER_PERSONAS[0] as PokerPersona);
  const rng = decisionRng(st.config.tableId, ctx.key, ctx.peer);
  const eq = poker.equityVsRandom(ctx.hole, ctx.board, ctx.opponents, ctx.board.length === 0 ? 160 : 240, rng);
  const pot = ctx.pot;
  const potOdds = ctx.toCall > 0 ? ctx.toCall / (pot + ctx.toCall) : 0;
  const t = STYLE[p.style];
  const sizing = Math.round((st.cur + (pot + ctx.toCall) * (0.5 + rng.float() * 0.4)) / 100) * 100;
  const raiseTo = Math.min(ctx.maxRaiseTo, Math.max(ctx.minRaiseTo, sizing));
  if (eq > 0.86 && rng.chance(0.25)) return { a: "allin" };
  if (eq > t.raise || rng.chance(t.bluff)) {
    if (ctx.stack > ctx.toCall) return raiseTo >= ctx.maxRaiseTo ? { a: "allin" } : { a: "raise", to: raiseTo };
    return ctx.toCall > 0 ? { a: "call" } : { a: "check" };
  }
  if (ctx.toCall <= 0) return { a: "check" };
  if (eq > potOdds + t.call || (p.style === "loose" && ctx.toCall <= st.config.bb * 2)) return { a: "call" };
  return { a: "fold" };
}
