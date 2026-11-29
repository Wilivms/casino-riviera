import { consumeNonce } from "@/lib/auth";
import { body, fail, json } from "@/lib/http";
import { house } from "@/lib/server";
import { issue } from "@/lib/session";
import { verifySessionProof } from "@/lib/proof";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const { wallet, nonce, signature } = await body<{ wallet?: string; nonce?: string; signature?: string }>(req);
  if (!wallet || !nonce || !signature) return fail("wallet, nonce and transaction signature are required.");
  const h = await house();
  if (!h) return fail("The chain service is unavailable.", 503);
  const ok = await verifySessionProof(h, signature, wallet, nonce);
  if (!ok) return fail("The proof transaction was not found or does not match this wallet and nonce.", 401);
  if (!(await consumeNonce(nonce, wallet))) return fail("This sign-in request expired; try again.", 401);
  const s = issue(wallet, "pollar");
  return json({ ok: true, wallet }, 200, { "set-cookie": s.cookie });
}
