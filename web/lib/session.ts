import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const COOKIE = "riviera_session";
const TTL_MS = 7 * 86_400_000;

export interface Session {
  wallet: string;
  provider: "pollar" | "phantom" | "wallet";
  exp: number;
}

const secret = (): string => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return s;
};

const sign = (payload: string): string => createHmac("sha256", secret()).update(payload).digest("base64url");

export function issue(wallet: string, provider: Session["provider"]): { value: string; cookie: string } {
  const payload = Buffer.from(JSON.stringify({ wallet, provider, exp: Date.now() + TTL_MS } satisfies Session)).toString("base64url");
  const value = `${payload}.${sign(payload)}`;
  return { value, cookie: `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${TTL_MS / 1000}` };
}

export function clearCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readSession(req: Request): Session | null {
  const raw = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session;
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}
