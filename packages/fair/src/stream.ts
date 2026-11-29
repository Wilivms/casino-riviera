import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8 } from "./bytes.js";

export interface StreamParams {
  serverSeed: Uint8Array;
  publicSeed: string;
  nonce: number;
  label?: string;
}

export class FairStream {
  private block: Uint8Array = new Uint8Array(0);
  private offset = 0;
  private counter = 0;
  private readonly key: Uint8Array;
  private readonly prefix: string;

  constructor(params: StreamParams) {
    if (!Number.isSafeInteger(params.nonce) || params.nonce < 0) {
      throw new Error(`nonce must be a non-negative safe integer, got ${params.nonce}`);
    }
    this.key = params.serverSeed;
    if (params.label !== undefined && !/^[a-z0-9_-]{1,32}$/.test(params.label)) {
      throw new Error(`label must match [a-z0-9_-]{1,32}, got ${params.label}`);
    }
    this.prefix = params.label === undefined
      ? `${params.publicSeed}:${params.nonce}:`
      : `${params.publicSeed}:${params.nonce}:${params.label}:`;
  }

  get blocksUsed(): number {
    return this.counter;
  }

  nextUint32(): number {
    if (this.offset + 4 > this.block.length) {
      this.block = hmac(sha256, this.key, utf8(`${this.prefix}${this.counter}`));
      this.counter += 1;
      this.offset = 0;
    }
    const b = this.block;
    const o = this.offset;
    this.offset += 4;
    return (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0;
  }

  uniform(bound: number): number {
    if (!Number.isInteger(bound) || bound <= 0 || bound > 0x1_0000_0000) {
      throw new Error(`bound must be an integer in [1, 2^32], got ${bound}`);
    }
    const limit = Math.floor(0x1_0000_0000 / bound) * bound;
    for (;;) {
      const x = this.nextUint32();
      if (x < limit) return x % bound;
    }
  }
}
