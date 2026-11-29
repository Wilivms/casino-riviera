import { describe, expect, it } from "vitest";
import { parseCardText, poker, Rng, rngFromInt } from "./helpers/engine.js";

const C = (...t: string[]) => t.map(parseCardText);

describe("poker evaluator", () => {
  it("counts every 5-card category exactly over all 2,598,960 hands", () => {
    const counts = new Array<number>(9).fill(0);
    const h = [0, 0, 0, 0, 0];
    for (let a = 0; a < 48; a++) {
      h[0] = a;
      for (let b = a + 1; b < 49; b++) {
        h[1] = b;
        for (let c = b + 1; c < 50; c++) {
          h[2] = c;
          for (let d = c + 1; d < 51; d++) {
            h[3] = d;
            for (let e = d + 1; e < 52; e++) {
              h[4] = e;
              counts[poker.categoryOf(poker.evaluate(h))]! += 1;
            }
          }
        }
      }
    }
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  });

  it("agrees with the front's best-of-21 reference on random 7-card hands", () => {
    const rng = new Rng(rngFromInt(5));
    for (let n = 0; n < 40_000; n++) {
      const deck = Array.from({ length: 52 }, (_, i) => i);
      for (let i = 0; i < 7; i++) {
        const j = i + rng.int(52 - i);
        [deck[i], deck[j]] = [deck[j]!, deck[i]!];
      }
      const seven = deck.slice(0, 7);
      expect(poker.evaluate(seven)).toBe(poker.best7Reference(seven).sc);
    }
  });

  it("orders classic hands and names them", () => {
    const sc = (...t: string[]) => poker.evaluate(C(...t));
    expect(sc("AS", "KS", "QS", "JS", "10S", "2D", "3C")).toBeGreaterThan(sc("9H", "9D", "9S", "9C", "AH", "2D", "3C"));
    expect(sc("AS", "2D", "3C", "4H", "5S", "KD", "QC")).toBeLessThan(sc("2S", "3D", "4C", "5H", "6S", "KD", "QC"));
    expect(sc("AH", "AD", "KC", "KH", "QS", "QD", "2C")).toBe(sc("AH", "AD", "KC", "KH", "QS", "3D", "2C"));
    expect(poker.handName(sc("AS", "KS", "QS", "JS", "10S"))).toBe("royal flush");
    expect(poker.handName(sc("KH", "KD", "KC", "2H", "2D"))).toBe("full house, kings full of twos");
    expect(poker.handName(sc("AS", "AD", "7C", "4H", "2D"))).toBe("pair of aces");
  });
});

describe("equity", () => {
  it("computes exact equity on the flop and Monte Carlo preflop", () => {
    const rng = new Rng(rngFromInt(9));
    const pre = poker.equity([C("AS", "AH"), C("KS", "KH")], [], rng, 20_000);
    expect(pre[0]).toBeGreaterThan(0.8);
    expect(pre[0]).toBeLessThan(0.84);
    const flop = poker.equityExact([C("AS", "AH"), C("KS", "KH")], C("KD", "7C", "2H"));
    expect(flop[1]).toBeGreaterThan(0.89);
    const river = poker.equityExact([C("AS", "AH"), C("KS", "KH")], C("KD", "7C", "2H", "3S", "9D"));
    expect(river).toEqual([0, 1]);
    const split = poker.equityExact([C("2S", "3H"), C("2D", "3C")], C("AD", "KC", "QH", "JS", "10D"));
    expect(split).toEqual([0.5, 0.5]);
  });

  it("estimates equity against random hands", () => {
    const rng = new Rng(rngFromInt(11));
    expect(poker.equityVsRandom(C("AS", "AH"), [], 1, 20_000, rng)).toBeCloseTo(0.852, 1);
    expect(poker.equityVsRandom(C("7S", "2H"), [], 1, 20_000, rng)).toBeCloseTo(0.35, 1);
  });
});
