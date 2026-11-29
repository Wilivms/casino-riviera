import { recomputeShoe } from "./shuffle.js";
import { verifyCommitment } from "./seed.js";

export interface FairRecord {
  tableId: string;
  shoeId: number;
  decks: number;
  nonce: number;
  commitmentHex: string;
  commitSlot: number;
  publicSeedHex: string | null;
  publicSeedSlot: number | null;
  serverSeedHex: string | null;
}

export type VerifyOutcome =
  | { ok: true; shoe: number[] }
  | { ok: false; reason: string };

export function verifyRecord(record: FairRecord, dealt?: readonly number[]): VerifyOutcome {
  if (!record.serverSeedHex) return { ok: false, reason: "the server seed has not been revealed yet" };
  if (!record.publicSeedHex) return { ok: false, reason: "the public seed has not been locked on-chain yet" };
  if (record.publicSeedSlot !== null && record.publicSeedSlot <= record.commitSlot) {
    return { ok: false, reason: `public seed slot ${record.publicSeedSlot} is not after commit slot ${record.commitSlot}` };
  }
  if (!verifyCommitment(record.serverSeedHex, record.commitmentHex)) {
    return { ok: false, reason: "sha256(server seed) does not match the on-chain commitment" };
  }
  const shoe = recomputeShoe({
    serverSeedHex: record.serverSeedHex,
    publicSeedHex: record.publicSeedHex,
    nonce: record.nonce,
    decks: record.decks,
  });
  if (dealt) {
    for (let i = 0; i < dealt.length; i++) {
      if (dealt[i] !== shoe[i]) {
        return { ok: false, reason: `card ${i} dealt was ${dealt[i]} but the shuffle gives ${shoe[i]}` };
      }
    }
  }
  return { ok: true, shoe };
}
