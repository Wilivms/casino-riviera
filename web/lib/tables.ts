import "server-only";
import type { Frame } from "@riviera/engine";
import { poker, cardsChars } from "@riviera/engine";
import type { AnyState, AnyView, Envelope, TableService } from "@riviera/runtime";
import type { Session } from "./session";
import { chipsFor } from "./human";

export async function buildEnvelope(tables: TableService, id: string, state: AnyState, frame: Frame<AnyView> | null, session: Session | null): Promise<Envelope> {
  const talk = (await tables.store.lrange(`t:${id}:talk`, 0, 4)).map((t) => JSON.parse(t) as { name: string; text: string });
  const env = tables.envelope(id, state, frame, Date.now(), extraFor(state, talk));
  if (session) {
    const me: Envelope["me"] = { peer: session.wallet, chips: await chipsFor(session.wallet) };
    if (state.game === "poker") {
      const hole = poker.holeOf(state, session.wallet);
      if (hole) me.hole = cardsChars(hole);
    }
    env.me = me;
  }
  return env;
}

function extraFor(state: AnyState, talk: { name: string; text: string }[]): Record<string, unknown> {
  const quality = Object.fromEntries(Object.entries(state.game === "poker" ? {} : state.q).map(([k, [ok, total]]) => [k, { ok, total, score: total ? Math.round((ok / total) * 1000) / 10 : null }]));
  const out: Record<string, unknown> = { grader: quality, talk };
  if (state.game === "bj") {
    const left = state.shoe ? state.shoe.cards.length - state.shoe.pos : state.config.decks * 52;
    out.count = { running: state.rc, true: Math.round((state.rc / Math.max(0.5, left / 52)) * 10) / 10, decksLeft: Math.round((left / 52) * 10) / 10 };
  }
  if (state.game === "poker") {
    out.equity = Object.fromEntries(state.seats.flatMap((s, i) => (s.eq !== null && s.o ? [[String(i), s.eq]] : [])));
  }
  return out;
}
