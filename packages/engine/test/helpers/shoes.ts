import { commitmentHex, toHex } from "@riviera/fair";
import type { SealedShoe, ShoeSupply } from "../../src/index.js";

export function seedFor(tableId: string, id: number): Uint8Array {
  const out = new Uint8Array(32);
  const text = `${tableId}#${id}`;
  for (let i = 0; i < 32; i++) out[i] = (text.charCodeAt(i % text.length) * (i + 7) + id * 31) & 0xff;
  return out;
}

export function testSupply(): ShoeSupply & { issued: number } {
  const counters = new Map<string, number>();
  const supply = {
    issued: 0,
    provideShoe(tableId: string, decks: number): SealedShoe {
      const id = (counters.get(tableId) ?? 0) + 1;
      counters.set(tableId, id);
      supply.issued += 1;
      const seed = seedFor(tableId, id);
      return {
        id,
        decks,
        serverSeedHex: toHex(seed),
        fair: {
          commit: commitmentHex(seed),
          commitSlot: 1000 + id,
          commitTx: null,
          publicSeed: "ab".repeat(16) + id.toString(16).padStart(32, "0"),
          publicSeedSlot: 1002 + id,
          lockTx: null,
          seed: null,
          revealTx: null,
        },
      };
    },
  };
  return supply;
}
