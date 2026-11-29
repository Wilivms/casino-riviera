import { bj, bjValue, type Card, type Cents } from "@riviera/engine";
import { BJ_PERSONAS, personaByPeer, type BjPersona } from "./personas.js";
import { decisionRng } from "./rng.js";

const persona = (peer: string): BjPersona => personaByPeer(BJ_PERSONAS, peer) ?? (BJ_PERSONAS[0] as BjPersona);

export function illustrious18(cards: readonly Card[], up: Card, tc: number, legal: bj.LegalOptions): bj.BjDecision | null {
  const { total: t, soft } = bj.handValue(cards);
  const u = bjValue(up);
  if (soft || cards.length !== 2) return null;
  if (legal.split && bjValue(cards[0] as Card) === bjValue(cards[1] as Card)) {
    if (bjValue(cards[0] as Card) === 10 && u === 5 && tc >= 5) return "split";
    if (bjValue(cards[0] as Card) === 10 && u === 6 && tc >= 4) return "split";
    return null;
  }
  if (t === 16 && u === 10) return tc >= 0 ? "stand" : legal.sur ? "sur" : "hit";
  if (t === 15 && u === 10 && tc >= 4) return "stand";
  if (t === 16 && u === 9 && tc >= 5) return "stand";
  if (t === 13 && u === 2 && tc <= -1) return "hit";
  if (t === 12 && u === 3 && tc >= 2) return "stand";
  if (t === 12 && u === 2 && tc >= 3) return "stand";
  if (t === 12 && u === 4 && tc < 0) return "hit";
  if (t === 12 && u === 5 && tc <= -2) return "hit";
  if (t === 12 && u === 6 && tc <= -1) return "hit";
  if (t === 13 && u === 3 && tc <= -2) return "hit";
  if (t === 11 && u === 11 && tc >= 1 && legal.dbl) return "dbl";
  if (t === 10 && u === 10 && tc >= 4 && legal.dbl) return "dbl";
  if (t === 10 && u === 11 && tc >= 4 && legal.dbl) return "dbl";
  if (t === 9 && u === 2 && tc >= 1 && legal.dbl) return "dbl";
  if (t === 9 && u === 7 && tc >= 3 && legal.dbl) return "dbl";
  return null;
}

export const bjBotHooks: Omit<bj.BjHooks, "provideShoe"> = {
  botBet(st, peer): [Cents, Cents, Cents] | null {
    const p = persona(peer);
    const part = st.participants[peer];
    if (!part) return null;
    const memo = (part.memo ??= {});
    const rng = decisionRng(st.config.tableId, st.round, peer, "bet");
    const tc = bj.trueCount(st);
    let main = p.unit;
    let pairs = 0;
    let t213 = 0;
    switch (p.style) {
      case "counter":
        main = tc >= 2 ? Math.min(p.maxBet, p.unit * 4 * Math.floor(tc)) : p.unit;
        break;
      case "gambler":
        main = rng.pick([p.unit, p.unit, p.unit * 4]);
        pairs = rng.chance(0.5) ? 500 : 0;
        t213 = rng.chance(0.33) ? 500 : 0;
        break;
      case "martingale": {
        const lastStack = memo.lastStack ?? part.stack;
        const lastBet = memo.lastBet ?? p.unit;
        main = part.stack < lastStack ? Math.min(p.maxBet, lastBet * 2) : p.unit;
        break;
      }
      default:
        main = p.unit;
    }
    main = Math.max(st.config.minBet, Math.min(main, st.config.maxBet));
    memo.lastStack = part.stack;
    memo.lastBet = main;
    return [main, pairs, t213];
  },
  botPlay(st, peer, seat, hand) {
    const p = persona(peer);
    const s = st.seats[seat] as bj.BjSeatState;
    const h = s.h[hand] as bj.BjHandState;
    const up = st.dealer[0] as Card;
    const lg = bj.legalOf(s, h);
    const best = bj.basicStrategy(h.c, up, lg);
    if (p.style === "gambler") {
      const rng = decisionRng(st.config.tableId, st.round, peer, seat, hand, h.c.length);
      if (rng.int(4) === 0) return rng.pick<bj.BjDecision>(lg.dbl ? ["hit", "stand", "dbl"] : ["hit", "stand"]);
      return best;
    }
    if (p.style === "counter") return illustrious18(h.c, up, bj.trueCount(st), lg) ?? best;
    return best;
  },
  botInsurance(st, peer, seat) {
    const p = persona(peer);
    const s = st.seats[seat] as bj.BjSeatState;
    const natural = s.h[0] ? bj.isBlackjack(s.h[0].c) : false;
    const take = p.style === "gambler" || (p.style === "counter" && bj.trueCount(st) >= 3);
    return take ? (natural ? "even" : "ins") : "noins";
  },
};
