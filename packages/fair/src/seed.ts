import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes, fromHex, toHex } from "./bytes.js";

export const SERVER_SEED_BYTES = 32;

export function randomServerSeed(): Uint8Array {
  const seed = new Uint8Array(SERVER_SEED_BYTES);
  globalThis.crypto.getRandomValues(seed);
  return seed;
}

export function commitmentOf(serverSeed: Uint8Array): Uint8Array {
  if (serverSeed.length !== SERVER_SEED_BYTES) {
    throw new Error(`server seed must be ${SERVER_SEED_BYTES} bytes, got ${serverSeed.length}`);
  }
  return sha256(serverSeed);
}

export function commitmentHex(serverSeed: Uint8Array): string {
  return toHex(commitmentOf(serverSeed));
}

export function verifyCommitment(serverSeedHex: string, commitmentHexValue: string): boolean {
  const seed = fromHex(serverSeedHex);
  if (seed.length !== SERVER_SEED_BYTES) return false;
  return equalBytes(sha256(seed), fromHex(commitmentHexValue));
}
