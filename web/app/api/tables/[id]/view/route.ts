import { fail, json } from "@/lib/http";
import { svc } from "@/lib/server";
import { readSession } from "@/lib/session";
import { buildEnvelope } from "@/lib/tables";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const tables = svc().tables;
  const since = Number(new URL(req.url).searchParams.get("since") ?? -1);
  const latest = await tables.latestSeq(id);
  if (Number.isFinite(since) && since >= 0 && latest <= since) return new Response(null, { status: 204 });
  const state = await tables.loadState(id);
  if (!state) return fail(`table ${id} not found`, 404);
  const frames = await tables.framesSince(id, Number.isFinite(since) ? since : -1);
  const frame = frames.at(-1) ?? null;
  await tables.touchSpectator(id, `poll:${req.headers.get("x-forwarded-for") ?? "anon"}`, Date.now());
  return json(await buildEnvelope(tables, id, state, frame, readSession(req)));
}
