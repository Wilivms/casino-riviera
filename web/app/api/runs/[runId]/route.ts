import { fail, json } from "@/lib/http";
import { svc } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ runId: string }> }) {
  const { runId } = await ctx.params;
  const info = await svc().agents.runInfo(runId);
  return info ? json(info) : fail(`run ${runId} not found`, 404);
}
