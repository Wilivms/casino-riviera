import "server-only";
import { createHash } from "node:crypto";
import { getBase58Decoder, signature as toSignature, type Address } from "@solana/kit";
import type { House } from "@riviera/chain";

const DISC = createHash("sha256").update("event:SessionProved").digest().subarray(0, 8);

export async function verifySessionProof(house: House, sig: string, wallet: string, nonceHex: string): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const tx = await house.client.rpc
      .getTransaction(toSignature(sig), { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" })
      .send()
      .catch(() => null);
    if (tx) {
      if (tx.meta?.err) return false;
      const logs = tx.meta?.logMessages ?? [];
      for (const line of logs) {
        const m = /^Program data: (.+)$/.exec(line);
        if (!m) continue;
        const data = Buffer.from(m[1]!, "base64");
        if (data.length < 8 + 32 + 32 || !data.subarray(0, 8).equals(DISC)) continue;
        const player = getBase58Decoder().decode(data.subarray(8, 40)) as Address;
        const nonce = data.subarray(40, 72).toString("hex");
        if (player === wallet && nonce === nonceHex) return true;
      }
      return false;
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return false;
}
