import { fromHex } from "@riviera/fair";

export type RngState = [number, number, number, number];

export function rngFromHex(hex: string): RngState {
  const bytes = fromHex(hex.padEnd(32, "0").slice(0, 32));
  const word = (i: number): number =>
    (((bytes[i] ?? 0) << 24) | ((bytes[i + 1] ?? 0) << 16) | ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0)) >>> 0;
  const state: RngState = [word(0), word(4), word(8), word(12)];
  if (state.every((w) => w === 0)) state[3] = 1;
  return state;
}

export function rngFromInt(seed: number): RngState {
  return rngFromHex((seed >>> 0).toString(16).padStart(8, "0").repeat(4));
}

export class Rng {
  private s: RngState;

  constructor(state: RngState) {
    this.s = [state[0] >>> 0, state[1] >>> 0, state[2] >>> 0, state[3] >>> 0];
    for (let i = 0; i < 12; i++) this.nextUint32();
  }

  static resume(state: RngState): Rng {
    const r = Object.create(Rng.prototype) as Rng;
    r.s = [state[0] >>> 0, state[1] >>> 0, state[2] >>> 0, state[3] >>> 0];
    return r;
  }

  get state(): RngState {
    return [this.s[0], this.s[1], this.s[2], this.s[3]];
  }

  nextUint32(): number {
    let [a, b, c, d] = this.s;
    const t = (((a + b) >>> 0) + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = ((c << 21) | (c >>> 11)) >>> 0;
    c = (c + t) >>> 0;
    this.s = [a >>> 0, b >>> 0, c, d];
    return t;
  }

  float(): number {
    return this.nextUint32() / 0x1_0000_0000;
  }

  int(bound: number): number {
    if (!Number.isInteger(bound) || bound <= 0) throw new Error(`bound must be a positive integer, got ${bound}`);
    const limit = Math.floor(0x1_0000_0000 / bound) * bound;
    for (;;) {
      const x = this.nextUint32();
      if (x < limit) return x % bound;
    }
  }

  chance(p: number): boolean {
    return this.float() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error("cannot pick from an empty list");
    return items[this.int(items.length)] as T;
  }
}
