import { agentFailure, GAMES, json } from "@/lib/agent";
import { body, fail } from "@/lib/http";
import { svc } from "@/lib/server";
import type { StartBody } from "@riviera/runtime";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request, ctx: { params: Promise<{ game: string }> }) {
  const { game } = await ctx.params;
  const g = GAMES[game];
  if (!g) return fail(`unknown game ${game}: use bj, bacc or poker`, 404);
  try {
    const out = await svc().agents.start(g, await body<StartBody>(req), Date.now());
    return json(out);
  } catch (e) {
    return agentFailure(e);
  }
}
