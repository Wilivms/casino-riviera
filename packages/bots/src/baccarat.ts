import { bacc } from "@riviera/engine";
import { BACC_PERSONAS, personaByPeer, type BaccPersona } from "./personas.js";
import { decisionRng } from "./rng.js";

const persona = (peer: string): BaccPersona => personaByPeer(BACC_PERSONAS, peer) ?? (BACC_PERSONAS[0] as BaccPersona);

export const baccBotHooks: Omit<bacc.BcHooks, "provideShoe"> = {
  botBet(st, peer) {
    const p = persona(peer);
    const part = st.participants[peer];
    if (!part) return null;
    const memo = (part.memo ??= {});
    const bets: bacc.Bets7 = [0, 0, 0, 0, 0, 0, 0];
    const last = st.hist.at(-1);
    let sinceTie = 0;
    for (let i = st.hist.length - 1; i >= 0 && st.hist[i]!.w !== "T"; i--) sinceTie++;
    const rng = decisionRng(st.config.tableId, st.round, peer);
    if (p.style === "banker") bets[1] = p.unit;
    else if (p.style === "streak") {
      const w = last && last.w !== "T" ? last.w : "B";
      bets[w === "P" ? 0 : 1] = p.unit;
      if (sinceTie >= 8) bets[2] = 500;
      if (rng.int(3) === 0) bets[w === "P" ? 5 : 6] = 500;
    } else {
      const lastStack = memo.lastStack ?? part.stack;
      const lastBet = memo.lastBet ?? p.unit;
      bets[0] = part.stack < lastStack ? Math.min(p.maxBet, lastBet * 2) : p.unit;
      memo.lastBet = bets[0];
    }
    memo.lastStack = part.stack;
    return bets;
  },
};
