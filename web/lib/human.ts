import "server-only";
import { address } from "@solana/kit";
import type { AnyAction, AnyState, TableMeta } from "@riviera/runtime";
import { house, svc } from "./server";

const CACHE_MS = 8_000;

export async function chipsFor(wallet: string): Promise<number> {
  const key = `chips:${wallet}`;
  const store = svc().tables.store;
  const cached = await store.get(key);
  if (cached !== null) return Number(cached);
  const h = await house();
  let cents = 0;
  if (h) {
    try {
      const owner = address(wallet);
      cents = Number(await h.chipBalance(owner));
      for (const meta of await svc().tables.listTables()) {
        if (meta.status === "finished") continue;
        cents += Number(await h.seatBalance(meta.chainTableId, owner));
      }
    } catch {
      cents = 0;
    }
  }
  const chips = cents / 100;
  await store.set(key, String(chips), { px: CACHE_MS });
  return chips;
}

export async function invalidateChips(wallet: string): Promise<void> {
  await svc().tables.store.del(`chips:${wallet}`);
}

export async function seatBalanceCents(meta: TableMeta, wallet: string): Promise<number> {
  const h = await house();
  if (!h) return 0;
  return Number(await h.seatBalance(meta.chainTableId, address(wallet)));
}

export class HumanError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const shortName = (wallet: string): string => `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

function seated(state: AnyState, wallet: string): boolean {
  const p = state.participants[wallet];
  return !!p && (p.status === "seated" || p.status === "waiting");
}

export async function ensureSeated(meta: TableMeta, state: AnyState, wallet: string, buyInChips?: number): Promise<void> {
  if (seated(state, wallet)) return;
  const balance = await seatBalanceCents(meta, wallet);
  if (balance <= 0) throw new HumanError("Deposit CHIP at this table first: open /buy and choose this table.", 409);
  const buyIn = buyInChips !== undefined ? Math.min(balance, Math.round(buyInChips * 100)) : balance;
  await svc().tables.seat(meta.id, { peer: wallet, kind: "human", name: shortName(wallet), stack: balance, maxHands: null, botId: null }, buyIn, Date.now());
}

export function toEngineAction(game: TableMeta["game"], raw: Record<string, unknown>): AnyAction | { a: "sit"; amt: number } | { a: "stand" } {
  const a = String(raw.a ?? "");
  const cents = (v: unknown) => Math.round(Number(v) * 100);
  if (game === "bj") {
    if (a === "bet") return { a: "bet", s: Number(raw.s), k: Number(raw.k) as 0 | 1 | 2, amt: cents(raw.amt) };
    if (a === "mode") return { a: "mode", m: raw.m === "real" ? "real" : "fast" };
    if (["clr", "deal", "hit", "stand", "dbl", "split", "sur", "ins", "noins", "even"].includes(a)) return { a } as AnyAction;
  }
  if (game === "bacc") {
    if (a === "bet") return { a: "bet", s: Number(raw.s), k: Number(raw.k), amt: cents(raw.amt) };
    if (a === "comm") return { a: "comm", nc: raw.nc ? 1 : 0 };
    if (a === "clr" || a === "deal") return { a };
  }
  if (game === "poker") {
    if (a === "sit") return { a: "sit", amt: Number(raw.amt) };
    if (a === "stand") return { a: "stand" };
    if (a === "raise") return { a: "raise", to: cents(raw.to) };
    if (["fold", "check", "call", "allin"].includes(a)) return { a } as AnyAction;
  }
  throw new HumanError(`Unknown action "${a}" for this game.`);
}
