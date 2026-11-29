import { issueNonce, siwsMessage } from "@/lib/auth";
import { body, fail, json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { wallet } = await body<{ wallet?: string }>(req);
  if (!wallet || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return fail("A Solana wallet address is required.");
  const nonce = await issueNonce(wallet);
  return json({ nonce, message: siwsMessage(new URL(req.url).host, wallet, nonce) });
}
