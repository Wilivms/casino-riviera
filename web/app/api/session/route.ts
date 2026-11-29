import { fail, json } from "@/lib/http";
import { chipsFor } from "@/lib/human";
import { readSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const s = readSession(req);
  if (!s) return fail("Not signed in.", 401);
  return json({ peer: s.wallet, name: `${s.wallet.slice(0, 4)}…${s.wallet.slice(-4)}`, chips: await chipsFor(s.wallet), provider: s.provider });
}
