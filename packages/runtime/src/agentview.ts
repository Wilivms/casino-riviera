import { bacc, bj, cardsText, poker, type Card } from "@riviera/engine";
import type { AnyState } from "./games.js";

const chips = (c: number): number => Math.round(c) / 100;
const secsLeft = (deadline: number | null, now: number): number | null =>
  deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));

export interface TableView {
  phase: string;
  legalActions: string[];
  yourTurn: boolean;
  message: string;
  table: Record<string, unknown>;
  stackAtTable: number;
}

const BJ_BETS = [5, 10, 25, 50, 100, 250, 500];
export const BJ_BET_CHOICES = BJ_BETS;
export const BACC_BET_CHOICES = [0, 5, 10, 25, 50, 100, 250, 500];

function bjHand(h: bj.BjHandState, active: boolean) {
  const v = bj.handValue(h.c);
  return {
    cards: cardsText(h.c),
    total: v.total,
    soft: v.soft && v.total < 21,
    blackjack: h.c.length === 2 && !h.sp && v.total === 21,
    bet: chips(h.bet),
    doubled: !!h.dbl,
    fromSplit: !!h.sp,
    finished: !!h.d,
    result: h.r || null,
    active,
  };
}

export function blackjackView(st: bj.BjState, peer: string, now: number): TableView {
  const me = st.participants[peer];
  const seatIdx = me?.seat ?? -1;
  const seat = seatIdx >= 0 ? st.seats[seatIdx] : undefined;
  const mine = seat && seat.o === peer ? seat : undefined;
  const candidate = st.turn && st.turn[0] === seatIdx && st.phase === "play" && mine ? mine.h[st.turn[1]] : undefined;
  const myTurn = !!candidate && !candidate.d && candidate.c.length >= 2;
  const hand = myTurn ? candidate : undefined;
  const legal: string[] = [];
  let message = "";
  if (me?.status === "waiting") {
    message = "Your seat opens at the next round. Use wait.";
    legal.push("wait");
  } else if (st.phase === "betting") {
    if (mine && mine.b[0] > 0) {
      message = "Your bet is placed. Use wait for the deal.";
      legal.push("wait");
    } else {
      message = "Betting is open: place your bet (amount in CHIP, optional pairs and 21+3 side bets).";
      legal.push("bet", "wait");
    }
    legal.push("leave_table");
  } else if (st.phase === "ins" && mine && mine.h.length && !mine.id) {
    const natural = bj.isBlackjack(mine.h[0]!.c);
    message = natural
      ? "The dealer shows an ace and you hold blackjack: take even money (1:1 now) or decline."
      : "The dealer shows an ace: insurance costs half your bet and pays 2:1 if the dealer has blackjack.";
    legal.push(...(natural ? ["even_money", "no_insurance"] : ["insurance", "no_insurance"]));
  } else if (myTurn && hand && mine) {
    const lg = bj.legalOf(mine, hand);
    legal.push("hit", "stand");
    if (lg.dbl && me && me.stack >= hand.bet) legal.push("double");
    if (lg.split && me && me.stack >= hand.bet) legal.push("split");
    if (lg.sur) legal.push("surrender");
    message = `Your turn on hand ${st.turn![1] + 1}: ${bj.handValue(hand.c).total} against the dealer's ${cardsText(st.dealer.slice(0, 1)).join("")}.`;
  } else {
    message = st.phase === "play" ? "Another player is deciding. Use wait." : "The dealer is playing. Use wait.";
    legal.push("wait");
  }
  const dealer = st.holeHidden ? [...cardsText(st.dealer.slice(0, 1)), "??"] : cardsText(st.dealer);
  const visibleDealer = st.holeHidden ? st.dealer.slice(0, 1) : st.dealer;
  return {
    phase: st.phase,
    legalActions: legal,
    yourTurn: legal.some((a) => a !== "wait" && a !== "leave_table"),
    message,
    stackAtTable: chips(me?.stack ?? 0),
    table: {
      mode: st.mode,
      round: st.round,
      dealer: { cards: dealer, total: visibleDealer.length ? bj.handValue(visibleDealer).total : null },
      you: mine
        ? {
            seat: seatIdx,
            bets: { main: chips(mine.b[0]), pairs: chips(mine.b[1]), twentyOnePlusThree: chips(mine.b[2]) },
            hands: mine.h.map((h, i) => bjHand(h, myTurn && st.turn![1] === i)),
            insurance: chips(mine.ins),
            sideBetMultipliers: mine.sr ? { pairs: mine.sr[0], twentyOnePlusThree: mine.sr[1] } : null,
            paidThisRound: chips(mine.paid),
          }
        : { seat: seatIdx, bets: null, hands: [] },
      others: st.seats
        .map((s, i) => ({ s, i }))
        .filter(({ s, i }) => s.o && i !== seatIdx)
        .map(({ s, i }) => ({ seat: i, name: st.participants[s.o!]?.name ?? s.o, bet: chips(s.b[0]), hands: s.h.map((h) => ({ cards: cardsText(h.c), total: bj.handValue(h.c).total, result: h.r || null })) })),
      shoe: {
        cardsLeft: st.shoe ? st.shoe.cards.length - st.shoe.pos : st.config.decks * 52,
        runningCount: st.rc,
        trueCount: Math.round(bj.trueCount(st) * 10) / 10,
      },
      limits: { minBet: chips(st.config.minBet), maxBet: chips(st.config.maxBet), maxSideBet: chips(st.config.maxSide), betChoices: BJ_BETS },
      secondsLeft: secsLeft(st.deadline, now),
    },
  };
}

export function baccaratView(st: bacc.BcState, peer: string, now: number): TableView {
  const me = st.participants[peer];
  const seat = me ? st.seats[me.seat] : undefined;
  const mine = seat && seat.o === peer ? seat : undefined;
  const legal: string[] = [];
  let message: string;
  if (me?.status === "waiting") {
    legal.push("wait");
    message = "Your seat opens at the next coup. Use wait.";
  } else if (st.phase === "betting" && !(mine && mine.stk > 0)) {
    legal.push("bet", "wait", "leave_table");
    message = "Bets are open: put CHIP on player, banker, tie, pairs or dragon bonuses.";
  } else if (st.phase === "betting") {
    legal.push("wait", "leave_table");
    message = "Your bets are down. Use wait for the cards.";
  } else {
    legal.push("wait");
    message = st.phase === "deal" ? "Cards are being dealt and squeezed. Use wait." : "The coup is settled. Use wait for the next one.";
  }
  const shown = (cards: Card[], n: number) => cards.map((c, i) => (i < n ? cardsText([c])[0] : "??"));
  const roads = bacc.roads(st.hist);
  return {
    phase: st.phase,
    legalActions: legal,
    yourTurn: legal.includes("bet"),
    message,
    stackAtTable: chips(me?.stack ?? 0),
    table: {
      round: st.round,
      noCommission: !!st.nc,
      player: { cards: shown(st.p, st.pr), points: st.pr ? bacc.points(st.p.slice(0, st.pr)) : null },
      banker: { cards: shown(st.k, st.kr), points: st.kr ? bacc.points(st.k.slice(0, st.kr)) : null },
      result: st.res ? { winner: st.res.w === "P" ? "player" : st.res.w === "B" ? "banker" : "tie", playerPoints: st.res.pt, bankerPoints: st.res.kt, playerPair: !!st.res.pp, bankerPair: !!st.res.bp, natural: !!(st.res.pn || st.res.kn) } : null,
      yourBets: mine ? Object.fromEntries(bacc.SPOT_KEYS.map((k, i) => [k, chips(mine.b[i]!)])) : null,
      yourPayout: mine && st.phase === "done" ? chips(mine.paid) : null,
      roads: { last20: st.hist.slice(-20).map((h) => h.w), bigRoad: roads.bigRoad.slice(-8), bigEyeBoy: roads.bigEyeBoy.slice(-6), smallRoad: roads.smallRoad.slice(-6), cockroachPig: roads.cockroachPig.slice(-6), counts: roads.counts, currentStreak: roads.currentStreak },
      payouts: { player: "1:1", banker: st.nc ? "1:1, 1:2 when banker wins with 6" : "0.95:1", tie: "8:1", playerPair: "11:1", bankerPair: "11:1", dragon: "natural 1:1, win by 9=30:1 8=10:1 7=6:1 6=4:1 5=2:1 4=1:1" },
      houseEdgePercent: Object.fromEntries(bacc.SPOT_KEYS.map((k, i) => [k, Math.round(bacc.spotEdge(st, i) * 10000) / 100])),
      limits: { betChoices: BACC_BET_CHOICES, maxPerSpot: Object.fromEntries(bacc.SPOT_KEYS.map((k, i) => [k, chips(st.config.spotMax[i]!)])) },
      secondsLeft: st.phase === "betting" ? secsLeft(st.deadline, now) : null,
    },
  };
}

export function pokerView(st: poker.PkState, peer: string, now: number): TableView {
  const i = poker.seatIndexOf(st, peer);
  const seat = i >= 0 ? st.seats[i] : undefined;
  const hole = i >= 0 ? st.holes[i] : undefined;
  const myTurn = i >= 0 && st.turn === i && ["pre", "flop", "turn", "river"].includes(st.phase) && seat?.st === "in";
  const legal: string[] = [];
  let message: string;
  let lg: ReturnType<typeof poker.legalActions> | null = null;
  if (myTurn) {
    lg = poker.legalActions(st, i);
    legal.push("fold");
    if (lg.canCheck) legal.push("check");
    if (lg.canCall) legal.push("call");
    if (lg.canRaise) legal.push("raise");
    legal.push("all_in");
    message = lg.canCall ? `Your turn: ${chips(lg.toCall)} CHIP to call into a pot of ${chips(st.pot + st.seats.reduce((a, s) => a + s.bet, 0))}.` : "Your turn: you can check or bet.";
  } else {
    legal.push("wait", "leave_table");
    message = i < 0 ? "You are not seated. Use wait." : st.phase === "idle" ? "The next hand starts shortly. Use wait." : "Another player is acting. Use wait.";
  }
  const pot = st.pot + st.seats.reduce((a, s) => a + s.bet, 0);
  return {
    phase: st.phase,
    legalActions: legal,
    yourTurn: myTurn,
    message,
    stackAtTable: chips(seat?.stack ?? 0),
    table: {
      hand: st.hand,
      street: st.phase,
      board: cardsText(st.board),
      pot: chips(pot),
      currentBet: chips(st.cur),
      blinds: { small: chips(st.config.sb), big: chips(st.config.bb) },
      you: i >= 0 && seat
        ? {
            seat: i,
            cards: hole ? cardsText(hole) : [],
            stack: chips(seat.stack),
            betThisStreet: chips(seat.bet),
            status: seat.st || "out",
            toCall: lg ? chips(lg.toCall) : chips(Math.max(0, st.cur - seat.bet)),
            minRaiseTo: lg ? chips(lg.minRaiseTo) : null,
            maxRaiseTo: lg ? chips(lg.maxRaiseTo) : null,
            position: st.btn === i ? "button" : null,
            handName: hole && st.board.length >= 3 ? poker.handName(poker.evaluate([...hole, ...st.board])) : null,
          }
        : null,
      players: st.seats
        .map((s, j) => ({ s, j }))
        .filter(({ s }) => s.o)
        .map(({ s, j }) => ({
          seat: j,
          name: st.participants[s.o!]?.name ?? s.o,
          stack: chips(s.stack),
          bet: chips(s.bet),
          status: s.st || "out",
          lastAction: s.act || null,
          button: st.btn === j,
          toAct: st.turn === j,
          shownCards: s.show.length ? cardsText(s.show) : null,
        })),
      secondsLeft: myTurn ? secsLeft(st.deadline, now) : null,
    },
  };
}

export function agentTableView(st: AnyState, peer: string, now: number): TableView {
  if (st.game === "bj") return blackjackView(st, peer, now);
  if (st.game === "bacc") return baccaratView(st, peer, now);
  return pokerView(st, peer, now);
}
