import { address } from "@solana/kit";
import { errorMessage, fail, json } from "@/lib/http";
import { house } from "@/lib/server";
import { readSession } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request) {
  const s = readSession(req);
  if (!s) return fail("Sign in first.", 401);
  const h = await house();
  if (!h) return fail("The chain service is unavailable.", 503);
  try {
    const owner = address(s.wallet);
    const ata = await h.ata(owner);
    const info = await h.client.rpc.getAccountInfo(ata, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }).send();
    let created: string | null = null;
    if (!info.value) created = await h.send([await h.createAtaIx(owner)]);
    return json({ tokenAccount: ata, created, mint: h.mint });
  } catch (e) {
    return fail(errorMessage(e), 500);
  }
}
