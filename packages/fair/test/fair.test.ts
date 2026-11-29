import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  FairStream,
  commitmentHex,
  fromHex,
  orderedShoe,
  randomServerSeed,
  recomputeShoe,
  shuffleShoe,
  toHex,
  verifyCommitment,
  verifyRecord,
  type FairRecord,
} from "../src/index.js";

const SEED = fromHex("00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff");
const PUBLIC = "4f1c2d7e9a0b3c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5";

function referenceShuffle(seed: Uint8Array, publicSeed: string, nonce: number, decks: number): number[] {
  let counter = 0;
  let words: number[] = [];
  const next = (): number => {
    if (words.length === 0) {
      const block = createHmac("sha256", seed).update(`${publicSeed}:${nonce}:${counter}`).digest();
      counter += 1;
      for (let i = 0; i < 32; i += 4) words.push(block.readUInt32BE(i));
    }
    return words.shift() as number;
  };
  const uniform = (n: number): number => {
    const limit = Math.floor(2 ** 32 / n) * n;
    for (;;) {
      const x = next();
      if (x < limit) return x % n;
    }
  };
  const cards: number[] = [];
  for (let d = 0; d < decks; d++) for (let c = 0; c < 52; c++) cards.push(c);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = uniform(i + 1);
    [cards[i], cards[j]] = [cards[j] as number, cards[i] as number];
  }
  return cards;
}

describe("commitment", () => {
  it("is sha256 of the raw 32-byte seed", () => {
    expect(commitmentHex(SEED)).toBe(createHash("sha256").update(SEED).digest("hex"));
  });

  it("verifies only the matching seed", () => {
    const c = commitmentHex(SEED);
    expect(verifyCommitment(toHex(SEED), c)).toBe(true);
    const other = SEED.slice();
    other[0] = 1;
    expect(verifyCommitment(toHex(other), c)).toBe(false);
    expect(verifyCommitment("abcd", c)).toBe(false);
  });

  it("rejects seeds of the wrong length", () => {
    expect(() => commitmentHex(new Uint8Array(16))).toThrow(/32 bytes/);
  });

  it("produces fresh random seeds", () => {
    expect(toHex(randomServerSeed())).not.toBe(toHex(randomServerSeed()));
  });
});

describe("stream", () => {
  it("matches an independent node:crypto implementation", () => {
    for (const [nonce, decks] of [[0, 1], [7, 6], [123, 8]] as const) {
      expect(shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC, nonce, decks })).toEqual(
        referenceShuffle(SEED, PUBLIC, nonce, decks),
      );
    }
  });

  it("is deterministic and depends on every input", () => {
    const base = shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 1, decks: 6 });
    expect(shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 1, decks: 6 })).toEqual(base);
    expect(shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 2, decks: 6 })).not.toEqual(base);
    expect(shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC.replace("4f", "4e"), nonce: 1, decks: 6 })).not.toEqual(base);
    const seed2 = SEED.slice();
    seed2[31] = 0;
    expect(shuffleShoe({ serverSeed: seed2, publicSeed: PUBLIC, nonce: 1, decks: 6 })).not.toEqual(base);
  });

  it("returns a permutation of the ordered shoe", () => {
    for (const decks of [1, 6, 8]) {
      const shoe = shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC, nonce: decks, decks });
      expect(shoe.slice().sort((a, b) => a - b)).toEqual(orderedShoe(decks).sort((a, b) => a - b));
    }
  });

  it("rejects invalid parameters", () => {
    expect(() => new FairStream({ serverSeed: SEED, publicSeed: PUBLIC, nonce: -1 })).toThrow();
    const s = new FairStream({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 0 });
    expect(() => s.uniform(0)).toThrow();
    expect(() => orderedShoe(0)).toThrow();
  });

  it("draws uniformly (chi-square on small bounds)", () => {
    const s = new FairStream({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 99 });
    for (const bound of [2, 3, 7, 13, 52]) {
      const n = 52_000;
      const counts = new Array<number>(bound).fill(0);
      for (let i = 0; i < n; i++) counts[s.uniform(bound)]! += 1;
      const expected = n / bound;
      const chi = counts.reduce((acc, c) => acc + (c - expected) ** 2 / expected, 0);
      const dof = bound - 1;
      expect(chi).toBeLessThan(dof + 6 * Math.sqrt(2 * dof));
    }
  });

  it("places every card uniformly at every position of a single deck", () => {
    const trials = 20_000;
    const counts = Array.from({ length: 52 }, () => new Array<number>(52).fill(0));
    for (let t = 0; t < trials; t++) {
      const shoe = shuffleShoe({ serverSeed: SEED, publicSeed: PUBLIC, nonce: t, decks: 1 });
      shoe.forEach((card, pos) => {
        counts[pos]![card]! += 1;
      });
    }
    const expected = trials / 52;
    let chi = 0;
    for (const row of counts) for (const c of row) chi += (c - expected) ** 2 / expected;
    const dof = 51 * 51;
    expect(chi).toBeLessThan(dof + 5 * Math.sqrt(2 * dof));
    expect(chi).toBeGreaterThan(dof - 5 * Math.sqrt(2 * dof));
  });
});

describe("verifyRecord", () => {
  const seedHex = toHex(SEED);
  const record: FairRecord = {
    tableId: "bj-1",
    shoeId: 12,
    decks: 6,
    nonce: 12,
    commitmentHex: commitmentHex(SEED),
    commitSlot: 1000,
    publicSeedHex: PUBLIC,
    publicSeedSlot: 1002,
    serverSeedHex: seedHex,
  };

  it("recomputes the shoe and checks dealt cards", () => {
    const shoe = recomputeShoe({ serverSeedHex: seedHex, publicSeedHex: PUBLIC, nonce: 12, decks: 6 });
    const ok = verifyRecord(record, shoe.slice(0, 40));
    expect(ok).toEqual({ ok: true, shoe });
  });

  it("explains each failure in words", () => {
    expect(verifyRecord({ ...record, serverSeedHex: null })).toMatchObject({ ok: false, reason: /not been revealed/ });
    expect(verifyRecord({ ...record, publicSeedHex: null })).toMatchObject({ ok: false, reason: /not been locked/ });
    expect(verifyRecord({ ...record, publicSeedSlot: 999 })).toMatchObject({ ok: false, reason: /not after commit slot/ });
    expect(verifyRecord({ ...record, commitmentHex: "00".repeat(32) })).toMatchObject({ ok: false, reason: /does not match/ });
    const shoe = recomputeShoe({ serverSeedHex: seedHex, publicSeedHex: PUBLIC, nonce: 12, decks: 6 });
    const tampered = shoe.slice(0, 10);
    tampered[3] = (tampered[3]! + 1) % 52;
    expect(verifyRecord(record, tampered)).toMatchObject({ ok: false, reason: /card 3/ });
  });
});

describe("labelled draws", () => {
  it("are independent from the shuffle stream and deterministic", async () => {
    const { fairDraw } = await import("../src/index.js");
    const a = fairDraw({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 3, label: "cut" }, 31);
    expect(fairDraw({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 3, label: "cut" }, 31)).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(31);
    const block = createHmac("sha256", SEED).update(`${PUBLIC}:3:cut:0`).digest();
    expect(a).toBe(block.readUInt32BE(0) % 31);
    expect(() => fairDraw({ serverSeed: SEED, publicSeed: PUBLIC, nonce: 3, label: "Bad Label" }, 31)).toThrow();
  });
});
