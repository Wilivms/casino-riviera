import { body, errorMessage, fail, json } from "@/lib/http";
import { ensureSeated, HumanError, invalidateChips, toEngineAction } from "@/lib/human";
import { svc } from "@/lib/server";
import { readSession } from "@/lib/session";
import { buildEnvelope } from "@/lib/tables";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = readSession(req);
  if (!session) return fail("Sign in first: open /login.", 401);
  const tables = svc().tables;
  const meta = await tables.meta(id);
  const state = await tables.loadState(id);
  if (!meta || !state) return fail(`Table ${id} does not exist.`, 404);
  const raw = await body(req);
  if (raw.game && raw.game !== meta.game) return fail(`Table ${id} is a ${meta.game} table.`);
  try {
    const action = toEngineAction(meta.game, raw);
    if (action.a === "stand") {
      const res = await tables.leave(id, session.wallet, Date.now(), "left");
      await invalidateChips(session.wallet);
      return json(await buildEnvelope(tables, id, res.state, res.frames.at(-1) ?? null, session));
    }
    await ensureSeated(meta, state, session.wallet, action.a === "sit" ? action.amt : undefined);
    if (action.a === "sit") {
      const fresh = await tables.loadState(id);
      return json(await buildEnvelope(tables, id, fresh!, null, session));
    }
    const res = await tables.act(id, session.wallet, action, Date.now());
    return json(await buildEnvelope(tables, id, res.state, res.frames.at(-1) ?? null, session));
  } catch (e) {
    if (e instanceof HumanError) return fail(e.message, e.status);
    return fail(errorMessage(e), 400);
  }
}
