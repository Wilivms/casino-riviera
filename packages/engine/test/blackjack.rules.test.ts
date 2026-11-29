import { describe, expect, it } from "vitest";
import { bj, parseCardText } from "../src/index.js";

const C = (...t: string[]) => t.map(parseCardText);
const legalAll = { dbl: true, split: true, sur: true };

describe("hand values", () => {
  it("counts soft and hard totals", () => {
    expect(bj.handValue(C("AS", "6H"))).toEqual({ total: 17, soft: true });
    expect(bj.handValue(C("AS", "6H", "10D"))).toEqual({ total: 17, soft: false });
    expect(bj.handValue(C("AS", "AH", "9D"))).toEqual({ total: 21, soft: true });
    expect(bj.handValue(C("KS", "QH", "2D"))).toEqual({ total: 22, soft: false });
    expect(bj.isBlackjack(C("AS", "KD"))).toBe(true);
    expect(bj.isBlackjack(C("AS", "5D", "5H"))).toBe(false);
  });
});

describe("basic strategy (6 decks, S17, DAS, late surrender)", () => {
  const cases: [string[], string, string][] = [
    [["AS", "AH"], "6D", "split"],
    [["8S", "8H"], "AD", "split"],
    [["9S", "9H"], "7D", "stand"],
    [["9S", "9H"], "6D", "split"],
    [["10S", "KH"], "6D", "stand"],
    [["5S", "5H"], "6D", "dbl"],
    [["4S", "4H"], "5D", "split"],
    [["10S", "6H"], "10D", "sur"],
    [["10S", "6H"], "9D", "sur"],
    [["10S", "5H"], "10D", "sur"],
    [["10S", "5H"], "9D", "hit"],
    [["AS", "7H"], "2D", "stand"],
    [["AS", "7H"], "6D", "dbl"],
    [["AS", "7H"], "9D", "hit"],
    [["6S", "5H"], "10D", "dbl"],
    [["6S", "5H"], "AD", "hit"],
    [["10S", "2H"], "3D", "hit"],
    [["10S", "2H"], "4D", "stand"],
    [["5S", "4H"], "2D", "hit"],
    [["5S", "4H"], "3D", "dbl"],
  ];
  for (const [hand, up, want] of cases) {
    it(`${hand.join(",")} vs ${up} → ${want}`, () => {
      expect(bj.basicStrategy(C(...hand), parseCardText(up), legalAll)).toBe(want);
    });
  }
  it("falls back when an option is not legal", () => {
    expect(bj.basicStrategy(C("10S", "6H"), parseCardText("10D"), { dbl: true, split: false, sur: false })).toBe("hit");
    expect(bj.basicStrategy(C("6S", "3H", "2D"), parseCardText("5D"), { dbl: false, split: false, sur: false })).toBe("hit");
  });
});

describe("side bets", () => {
  it("pays pairs 25/12/6", () => {
    expect(bj.pairsSideBet(parseCardText("7H"), parseCardText("7H"))).toBe(25);
    expect(bj.pairsSideBet(parseCardText("7H"), parseCardText("7D"))).toBe(12);
    expect(bj.pairsSideBet(parseCardText("7H"), parseCardText("7S"))).toBe(6);
    expect(bj.pairsSideBet(parseCardText("7H"), parseCardText("8H"))).toBe(0);
  });
  it("pays 21+3 100/40/30/10/5", () => {
    const t = (...x: string[]) => bj.twentyOnePlusThree(C(...x) as [number, number, number]);
    expect(t("QH", "QH", "QH")).toBe(100);
    expect(t("9C", "10C", "JC")).toBe(40);
    expect(t("QC", "KC", "AC")).toBe(40);
    expect(t("AC", "2C", "3C")).toBe(40);
    expect(t("QH", "QS", "QD")).toBe(30);
    expect(t("4H", "5S", "6D")).toBe(10);
    expect(t("2H", "9H", "KH")).toBe(5);
    expect(t("2H", "9S", "KH")).toBe(0);
    expect(t("KH", "AS", "2D")).toBe(0);
  });
});

describe("settlement", () => {
  const hand = (cards: string[], extra: Partial<{ split: boolean; surrendered: boolean; evenMoney: boolean }> = {}) => ({
    cards: C(...cards),
    split: false,
    surrendered: false,
    evenMoney: false,
    ...extra,
  });
  it("resolves every outcome", () => {
    expect(bj.settleHand(hand(["AS", "KH"]), C("10S", "9H"))).toBe("bj");
    expect(bj.settleHand(hand(["AS", "KH"]), C("AD", "KD"))).toBe("push");
    expect(bj.settleHand(hand(["10S", "KH"]), C("AD", "KD"))).toBe("lose");
    expect(bj.settleHand(hand(["10S", "KH", "5D"]), C("10D", "7D"))).toBe("bust");
    expect(bj.settleHand(hand(["10S", "8H"]), C("10D", "6D", "9C"))).toBe("win");
    expect(bj.settleHand(hand(["10S", "7H"]), C("10D", "7D"))).toBe("push");
    expect(bj.settleHand(hand(["AS", "KH"], { split: true }), C("10D", "10C"))).toBe("win");
    expect(bj.settleHand(hand(["AS", "KH"], { evenMoney: true }), C("AD", "KD"))).toBe("em");
    expect(bj.settleHand(hand(["10S", "6H"], { surrendered: true }), C("10D", "7D"))).toBe("sur");
  });
  it("returns the right amount per result and mode", () => {
    expect(bj.handReturn("bj", 1000, false, "fast")).toBe(2500);
    expect(bj.handReturn("win", 1000, false, "fast")).toBe(2000);
    expect(bj.handReturn("em", 1000, true, "fast")).toBe(2000);
    expect(bj.handReturn("push", 1000, false, "fast")).toBe(1000);
    expect(bj.handReturn("sur", 1000, false, "fast")).toBe(500);
    expect(bj.handReturn("sur", 1000, true, "real")).toBe(0);
    expect(bj.handReturn("lose", 1000, false, "fast")).toBe(0);
  });
});

describe("expected value", () => {
  it("matches known infinite-deck dealer bust rates", () => {
    expect(bj.dealerDistribution(6, true)[5]).toBeCloseTo(0.4232, 3);
    expect(bj.dealerDistribution(5, true)[5]).toBeCloseTo(0.4164, 3);
    expect(bj.dealerDistribution(10, true)[5]).toBeCloseTo(0.2298, 3);
  });
  it("gives a house edge near 0.4% with peek and higher without hole card", () => {
    const fast = bj.roundExpectation("fast");
    const real = bj.roundExpectation("real");
    expect(fast).toBeGreaterThan(-0.006);
    expect(fast).toBeLessThan(-0.003);
    expect(real).toBeLessThan(fast);
  });
  it("grades decisions by EV loss", () => {
    const g = bj.gradeDecision({ cards: C("10S", "6H"), upcard: parseCardText("10D"), afterSplit: false, hands: 1, mode: "fast" }, "stand");
    expect(g.best).toBe("sur");
    expect(g.evLoss).toBeGreaterThan(0.03);
    const ok = bj.gradeDecision({ cards: C("10S", "KH"), upcard: parseCardText("6D"), afterSplit: false, hands: 1, mode: "fast" }, "stand");
    expect(ok.evLoss).toBe(0);
  });
});
