import { consumeNonce, siwsMessage, verifySignature } from "@/lib/auth";
import { body, fail, json } from "@/lib/http";
import { issue } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { wallet, nonce, signature } = await body<{ wallet?: string; nonce?: string; signature?: string }>(req);
  if (!wallet || !nonce || !signature) return fail("wallet, nonce and signature are required.");
  const message = siwsMessage(new URL(req.url).host, wallet, nonce);
  if (!verifySignature(wallet, message, signature)) return fail("The signature does not match this wallet.", 401);
  if (!(await consumeNonce(nonce, wallet))) return fail("This sign-in request expired; try again.", 401);
  const s = issue(wallet, "phantom");
  return json({ ok: true, wallet }, 200, { "set-cookie": s.cookie });
}
