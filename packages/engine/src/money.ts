export const CENTS_PER_CHIP = 100;
export const LAMPORTS_PER_SOL = 1_000_000_000;
export const CHIPS_PER_SOL = 1000;
export const LAMPORTS_PER_CENT = LAMPORTS_PER_SOL / (CHIPS_PER_SOL * CENTS_PER_CHIP);

export type Cents = number;

export function chipsToCents(chips: number): Cents {
  if (!Number.isFinite(chips)) throw new Error(`invalid chip amount ${chips}`);
  return Math.round(chips * CENTS_PER_CHIP);
}

export function centsToChips(cents: Cents): number {
  return cents / CENTS_PER_CHIP;
}

export function assertWholeChips(chips: number, what: string): void {
  if (!Number.isInteger(chips) || chips < 0) throw new Error(`${what} must be a whole number of CHIP, got ${chips}`);
}
