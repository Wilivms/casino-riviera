import type { Winner } from "./rules.js";

export interface HistEntry {
  w: Winner;
  pt: number;
  kt: number;
  pp: 0 | 1;
  bp: 0 | 1;
  n: 0 | 1;
}

export interface BigRoadCell {
  w: "P" | "B";
  ties: number;
}

export function bigRoad(hist: readonly HistEntry[]): BigRoadCell[][] {
  const cols: BigRoadCell[][] = [];
  let last: Winner | null = null;
  for (const h of hist) {
    if (h.w === "T") {
      const col = cols.at(-1);
      if (col) col[col.length - 1]!.ties += 1;
      continue;
    }
    if (h.w !== last) {
      cols.push([{ w: h.w, ties: 0 }]);
      last = h.w;
    } else cols[cols.length - 1]!.push({ w: h.w, ties: 0 });
  }
  return cols;
}

export type DerivedColor = "red" | "blue";

export function derivedRoad(cols: readonly BigRoadCell[][], k: 1 | 2 | 3): DerivedColor[] {
  const out: DerivedColor[] = [];
  cols.forEach((col, c) =>
    col.forEach((_, r) => {
      if (r === 0) {
        if (c - k - 1 < 0) return;
        out.push(cols[c - 1]!.length === cols[c - 1 - k]!.length ? "red" : "blue");
      } else {
        if (c - k < 0) return;
        const len = cols[c - k]!.length;
        out.push(len > r ? "red" : len === r ? "blue" : "red");
      }
    }),
  );
  return out;
}

export function streakColumns<T>(seq: readonly T[]): T[][] {
  const cols: T[][] = [];
  let last: T | undefined;
  for (const x of seq) {
    if (cols.length === 0 || x !== last) {
      cols.push([x]);
      last = x;
    } else cols[cols.length - 1]!.push(x);
  }
  return cols;
}

export interface Roads {
  beadPlate: string[];
  bigRoad: string[][];
  bigEyeBoy: string[][];
  smallRoad: string[][];
  cockroachPig: string[][];
  counts: { banker: number; player: number; tie: number };
  currentStreak: { winner: "P" | "B" | null; length: number };
}

export function roads(hist: readonly HistEntry[], maxCols = 20): Roads {
  const cols = bigRoad(hist);
  const tag = (x: BigRoadCell): string => `${x.w}${x.ties ? `+${x.ties}T` : ""}`;
  const derived = (k: 1 | 2 | 3): string[][] => streakColumns(derivedRoad(cols, k)).slice(-maxCols);
  const last = cols.at(-1);
  return {
    beadPlate: hist.slice(-36).map((h) => h.w),
    bigRoad: cols.slice(-maxCols).map((c) => c.map(tag)),
    bigEyeBoy: derived(1),
    smallRoad: derived(2),
    cockroachPig: derived(3),
    counts: {
      banker: hist.filter((h) => h.w === "B").length,
      player: hist.filter((h) => h.w === "P").length,
      tie: hist.filter((h) => h.w === "T").length,
    },
    currentStreak: { winner: last ? last[0]!.w : null, length: last ? last.length : 0 },
  };
}
