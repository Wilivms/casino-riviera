import { Rng, rngFromInt } from "@riviera/engine";

export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function decisionRng(...parts: (string | number)[]): Rng {
  return new Rng(rngFromInt(hashString(parts.join("|"))));
}
