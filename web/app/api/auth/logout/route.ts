import { json } from "@/lib/http";
import { clearCookie } from "@/lib/session";

export async function POST() {
  return json({ ok: true }, 200, { "set-cookie": clearCookie() });
}
