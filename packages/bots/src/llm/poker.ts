import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { cardsText, poker } from "@riviera/engine";
import { personaByPeer, POKER_PERSONAS } from "../personas.js";
import { llmAllowed, utcDay, type LlmGate, type TokenBudget } from "./budget.js";

export const DecisionSchema = z.object({
  action: z.enum(["fold", "check", "call", "raise", "allin"]),
  raiseTo: z.number().int().nonnegative().optional(),
  say: z.string().max(90).optional(),
});

export type LlmDecision = z.infer<typeof DecisionSchema>;

export interface LlmResult {
  action: poker.PkAction;
  say: string | null;
  inputTokens: number;
  outputTokens: number;
}

export interface LlmOptions {
  model: LanguageModel;
  maxOutputTokens: number;
  timeoutMs: number;
  budget: TokenBudget;
  gate: LlmGate;
  now: number;
}

const chips = (c: number): number => Math.round(c) / 100;

export function compactPrompt(st: poker.PkState, ctx: poker.PkBotContext): string {
  const recent = st.handLog.slice(-6).map((l) => `${st.seats[l.seat]?.o?.replace(/^bot:/, "") ?? "?"} ${l.action}${l.amount ? ` ${chips(l.amount)}` : ""}`);
  return JSON.stringify({
    street: ctx.phase,
    hole: cardsText(ctx.hole),
    board: cardsText(ctx.board),
    pot: chips(ctx.pot),
    toCall: chips(ctx.toCall),
    stack: chips(ctx.stack),
    minRaiseTo: chips(ctx.minRaiseTo),
    maxRaiseTo: chips(ctx.maxRaiseTo),
    opponents: ctx.opponents,
    position: ctx.position,
    recent,
  });
}

export function toAction(d: LlmDecision, ctx: poker.PkBotContext): poker.PkAction {
  if (d.action === "raise") {
    const to = Math.round((d.raiseTo ?? 0) * 100);
    return { a: "raise", to: Math.max(ctx.minRaiseTo, Math.min(ctx.maxRaiseTo, to || ctx.minRaiseTo)) };
  }
  return { a: d.action };
}

export async function llmPokerDecision(st: poker.PkState, ctx: poker.PkBotContext, opts: LlmOptions): Promise<LlmResult | null> {
  const persona = personaByPeer(POKER_PERSONAS, ctx.peer);
  if (!persona?.llm || !llmAllowed(opts.gate)) return null;
  const day = utcDay(opts.now);
  if ((await opts.budget.remaining(day)) <= 0) return null;
  try {
    const result = await generateText({
      model: opts.model,
      maxOutputTokens: opts.maxOutputTokens,
      timeout: opts.timeoutMs,
      maxRetries: 0,
      system: `You are ${persona.name}, a No-Limit Hold'em player at Casino Riviera. ${persona.voice} Amounts are in CHIP. Pick one legal action. raiseTo is your total bet on this street. "say" is one short optional table-talk line in English.`,
      prompt: compactPrompt(st, ctx),
      output: Output.object({ schema: DecisionSchema }),
    });
    const input = result.usage.inputTokens ?? 0;
    const output = result.usage.outputTokens ?? 0;
    await opts.budget.consume(day, input, output);
    return { action: toAction(result.output, ctx), say: result.output.say?.trim() || null, inputTokens: input, outputTokens: output };
  } catch {
    return null;
  }
}
