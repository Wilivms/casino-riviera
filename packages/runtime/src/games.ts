import { commitmentHex, randomServerSeed, toHex } from "@riviera/fair";
import {
  bacc,
  bj,
  poker,
  rngFromHex,
  type Frame,
  type GameKind,
  type OutboxItem,
  type Participant,
  type SealedShoe,
  type ShoeSupply,
} from "@riviera/engine";
import {
  BACC_PERSONAS,
  baccBotHooks,
  BJ_PERSONAS,
  bjBotHooks,
  llmAllowed,
  personaByPeer,
  POKER_PERSONAS,
  rulePokerDecision,
  type LlmGate,
} from "@riviera/bots";

export type AnyState = bj.BjState | bacc.BcState | poker.PkState;
export type AnyView = bj.BjView | bacc.BcView | poker.PkView;
export type AnyAction = bj.BjAction | bacc.BcAction | poker.PkAction | { a: "sit"; amt: number } | { a: "stand" };

export interface ArenaLobby {
  sb: number;
  bb: number;
  startStack: number;
  seats: number;
  toStart: number;
  bots: boolean;
  hands: number;
}

export interface TableMeta {
  id: string;
  game: GameKind;
  kind: "house" | "arena";
  chainTableId: number;
  createdAt: number;
  status: "open" | "waiting" | "running" | "finished";
  lobby: ArenaLobby | null;
  bjMode?: bj.BjMode;
}

export type NewParticipant = Omit<
  Participant,
  "seat" | "status" | "joinedAt" | "lastActionAt" | "leaving" | "handsPlayed" | "idleRounds" | "endReason" | "startStack"
>;

export interface StepOut {
  state: AnyState;
  frames: Frame<AnyView>[];
}

export interface SupplyResult {
  supply: ShoeSupply;
  consumed: () => number;
  offlineUsed: () => SealedShoe[];
}

export const OFFLINE_NOTE = "Shuffle not committed on-chain: the commitment service was unavailable";

export function offlineShoe(tableId: string, decks: number, id: number): SealedShoe {
  const seed = randomServerSeed();
  return {
    id,
    decks,
    serverSeedHex: toHex(seed),
    fair: {
      commit: commitmentHex(seed),
      commitSlot: null,
      commitTx: null,
      publicSeed: toHex(randomServerSeed()),
      publicSeedSlot: null,
      lockTx: null,
      seed: null,
      revealTx: null,
    },
  };
}

export function makeSupply(ready: SealedShoe[], allowOffline: boolean, nextOfflineId: () => number): SupplyResult {
  let used = 0;
  const offline: SealedShoe[] = [];
  return {
    supply: {
      provideShoe(tableId: string, decks: number): SealedShoe | null {
        const next = ready[used];
        if (next && next.decks === decks) {
          used += 1;
          return next;
        }
        if (!allowOffline) return null;
        const s = offlineShoe(tableId, decks, nextOfflineId());
        offline.push(s);
        return s;
      },
    },
    consumed: () => used,
    offlineUsed: () => offline,
  };
}

export function humansAt(state: AnyState): boolean {
  return Object.values(state.participants).some((p) => p.kind === "human" && p.status === "seated");
}

export function agentsAt(state: AnyState): boolean {
  return Object.values(state.participants).some((p) => p.kind === "agent" && (p.status === "seated" || p.status === "waiting"));
}

export function pokerHooks(supply: ShoeSupply, gate: LlmGate): poker.PkHooks {
  const allowed = llmAllowed(gate);
  return {
    provideShoe: supply.provideShoe,
    botDecide: (st, ctx) => {
      const persona = personaByPeer(POKER_PERSONAS, ctx.peer);
      if (persona?.llm && allowed) return null;
      return rulePokerDecision(st, ctx);
    },
    botFallback: (st, ctx) => rulePokerDecision(st, ctx),
  };
}

export function advanceGame(state: AnyState, now: number, supply: ShoeSupply, gate: LlmGate): StepOut {
  switch (state.game) {
    case "bj":
      return bj.bjAdvance(state, now, { ...bjBotHooks, provideShoe: supply.provideShoe });
    case "bacc":
      return bacc.bcAdvance(state, now, { ...baccBotHooks, provideShoe: supply.provideShoe });
    case "poker":
      return poker.pkAdvance(state, now, pokerHooks(supply, gate));
  }
}

export function actGame(state: AnyState, peer: string, action: AnyAction, now: number): StepOut {
  switch (state.game) {
    case "bj":
      return bj.bjAct(state, peer, action as bj.BjAction, now);
    case "bacc":
      return bacc.bcAct(state, peer, action as bacc.BcAction, now);
    case "poker":
      return poker.pkAct(state, peer, action as poker.PkAction, now);
  }
}

export function drainGame(state: AnyState): { state: AnyState; items: OutboxItem[] } {
  switch (state.game) {
    case "bj":
      return bj.bjDrainOutbox(state);
    case "bacc":
      return bacc.bcDrainOutbox(state);
    case "poker":
      return poker.pkDrainOutbox(state);
  }
}

export function viewGame(state: AnyState, now: number): AnyView {
  switch (state.game) {
    case "bj":
      return bj.bjView(state, now);
    case "bacc":
      return bacc.bcView(state, now);
    case "poker":
      return poker.pkView(state, now);
  }
}

export function seatGame(state: AnyState, p: NewParticipant, now: number, buyIn: number, preferredSeat?: number): StepOut {
  switch (state.game) {
    case "bj":
      return bj.seatParticipant(state, p, now, preferredSeat);
    case "bacc":
      return bacc.bcSeatParticipant(state, p, now, preferredSeat);
    case "poker":
      return poker.pkSit(state, p, buyIn, now);
  }
}

export function leaveGame(state: AnyState, peer: string, now: number, reason: string): StepOut {
  switch (state.game) {
    case "bj":
      return bj.requestLeave(state, peer, now, reason);
    case "bacc":
      return bacc.bcRequestLeave(state, peer, now, reason);
    case "poker":
      return poker.pkRequestLeave(state, peer, now, reason);
  }
}

const seedHex = (id: string, now: number): string => {
  let h = 0x811c9dc5;
  const text = `${id}:${now}`;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0").repeat(4);
};

export interface CreateOptions {
  bjMode?: bj.BjMode;
  lobby?: ArenaLobby | null;
  fillBots?: boolean;
}

export function createGameState(meta: TableMeta, now: number, opts: CreateOptions = {}): AnyState {
  const rng = rngFromHex(seedHex(meta.id, now));
  let out: { state: AnyState } = { state: null as unknown as AnyState };
  if (meta.game === "bj") {
    out = { state: bj.createBjTable({ tableId: meta.id }, opts.bjMode ?? "fast", rng, now) };
    if (opts.fillBots !== false) {
      for (const p of BJ_PERSONAS) {
        out = bj.seatParticipant(out.state as bj.BjState, { peer: p.peer, kind: "bot", name: p.name, stack: 100_000_000, maxHands: null, botId: p.id }, now, p.seat);
      }
    }
  } else if (meta.game === "bacc") {
    out = { state: bacc.createBcTable({ tableId: meta.id }, rng, now) };
    if (opts.fillBots !== false) {
      for (const p of BACC_PERSONAS) {
        out = bacc.bcSeatParticipant(out.state as bacc.BcState, { peer: p.peer, kind: "bot", name: p.name, stack: 100_000_000, maxHands: null, botId: p.id }, now, p.seat);
      }
    }
  } else {
    const lobby = opts.lobby ?? null;
    const cfg: Partial<poker.PkConfig> & { tableId: string } = { tableId: meta.id };
    if (lobby) {
      cfg.sb = lobby.sb;
      cfg.bb = lobby.bb;
      cfg.minBuyIn = Math.min(lobby.startStack, lobby.bb * 20);
    }
    out = { state: poker.createPkTable(cfg, rng, now) };
    if (opts.fillBots !== false && !lobby) {
      for (const p of POKER_PERSONAS) {
        out = poker.pkSit(out.state as poker.PkState, { peer: p.peer, kind: "bot", name: p.name, stack: 100_000_000, maxHands: null, botId: p.id }, p.buyIn, now);
      }
    }
  }
  return out.state;
}

export function fillArenaBots(state: poker.PkState, lobby: ArenaLobby, now: number): poker.PkState {
  let st = state;
  const taken = new Set(Object.keys(st.participants));
  const seated = () => st.seats.filter((s) => s.o && s.st !== "leave").length;
  for (const p of POKER_PERSONAS) {
    if (seated() >= lobby.seats) break;
    if (taken.has(p.peer)) continue;
    st = poker.pkSit(st, { peer: p.peer, kind: "bot", name: p.name, stack: 100_000_000, maxHands: null, botId: p.id }, lobby.startStack, now).state;
  }
  return st;
}

export function refillBots(state: AnyState, now: number): AnyState {
  if (state.game === "poker") {
    const free = state.seats.filter((s) => !s.o).length;
    const humansOrAgents = Object.values(state.participants).filter((p) => p.kind !== "bot" && p.status === "seated").length;
    if (free === 0 || state.phase !== "idle") return state;
    let st = state;
    for (const p of POKER_PERSONAS) {
      if (st.seats.filter((s) => !s.o).length <= (humansOrAgents > 0 ? 1 : 0)) break;
      if (st.participants[p.peer]) continue;
      st = poker.pkSit(st, { peer: p.peer, kind: "bot", name: p.name, stack: 100_000_000, maxHands: null, botId: p.id }, p.buyIn, now).state;
    }
    return st;
  }
  return state;
}
