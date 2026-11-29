import "server-only";
import { randomBytes } from "node:crypto";
import { getBase58Encoder } from "@solana/kit";
import nacl from "tweetnacl";
import { svc } from "./server";

const NONCE_TTL_MS = 5 * 60_000;

export function siwsMessage(domain: string, wallet: string, nonce: string): string {
  return `${domain} wants you to sign in with your Solana account:\n${wallet}\n\nSign in to Casino Riviera (Solana devnet). This does not move any funds.\n\nNonce: ${nonce}`;
}

export async function issueNonce(wallet: string): Promise<string> {
  const nonce = randomBytes(32).toString("hex");
  await svc().tables.store.set(`nonce:${nonce}`, wallet, { px: NONCE_TTL_MS });
  return nonce;
}

export async function consumeNonce(nonce: string, wallet: string): Promise<boolean> {
  const store = svc().tables.store;
  const owner = await store.get(`nonce:${nonce}`);
  if (owner !== wallet) return false;
  await store.del(`nonce:${nonce}`);
  return true;
}

export function verifySignature(wallet: string, message: string, signatureBase64: string): boolean {
  try {
    const pub = new Uint8Array(getBase58Encoder().encode(wallet));
    const sig = new Uint8Array(Buffer.from(signatureBase64, "base64"));
    return pub.length === 32 && sig.length === 64 && nacl.sign.detached.verify(new TextEncoder().encode(message), sig, pub);
  } catch {
    return false;
  }
}
