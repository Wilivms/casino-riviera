import { address } from "@solana/kit";
import { body, errorMessage, fail, json } from "@/lib/http";
import { invalidateChips } from "@/lib/human";
import { house, svc } from "@/lib/server";
import { readSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const s = readSession(req);
  if (!s) return fail("Sign in first.", 401);
  const { tableId } = await body<{ tableId?: string }>(req);
  const tables = svc().tables;
  const meta = tableId ? await tables.meta(tableId) : null;
  if (!meta) return fail("Unknown table.", 404);
  const state = await tables.loadState(meta.id);
  const p = state?.participants[s.wallet];
  if (p && (p.status === "seated" || p.status === "waiting")) {
    await tables.leave(meta.id, s.wallet, Date.now(), "left");
    return json({ ok: true, leaving: true, message: "You are leaving the table. Your seat is paid back to your wallet automatically once the current hand is settled." });
  }
  const h = await house();
  if (!h) return fail("The chain service is unavailable.", 503);
  try {
    const sig = await h.cashoutPlayer(meta.chainTableId, address(s.wallet));
    await invalidateChips(s.wallet);
    return json({ ok: true, signature: sig });
  } catch (e) {
    return fail(errorMessage(e), 400);
  }
}
