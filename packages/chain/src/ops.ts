import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  address,
  createClient,
  createKeyPairSignerFromBytes,
  getAddressEncoder,
  getBase58Decoder,
  getProgramDerivedAddress,
  lamports,
  none,
  some,
  type Address,
  type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import { solanaRpc } from "@solana/kit-plugin-rpc";
import { signer } from "@solana/kit-plugin-signer";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstructionAsync,
  TOKEN_2022_PROGRAM_ADDRESS,
} from "@solana-program/token-2022";
import { toHex } from "@riviera/fair";
import {
  fetchMaybeGlobalConfig,
  fetchMaybeSeat,
  fetchMaybeTable,
  fetchShoe,
  findAgentPda,
  findEscrowPda,
  findGlobalPda,
  findMintPda,
  findProfilePda,
  findReservePda,
  findSeatPda,
  findShoePda,
  findStartSeasonSeasonBoardPda,
  findTablePda,
  getAwardBadgeInstructionAsync,
  getCashoutPlayerInstructionAsync,
  getCloseShoeInstructionAsync,
  getCommitShuffleInstructionAsync,
  getCommitShuffleVrfInstructionAsync,
  getCreateBadgeCollectionInstructionAsync,
  getFundAgentInstructionAsync,
  getFundHouseInstructionAsync,
  getHouseWithdrawInstructionAsync,
  getInitGlobalInstructionAsync,
  getJoinTableAgentInstructionAsync,
  getLeaveTableAgentInstructionAsync,
  getLockEntropyInstruction,
  getOpenTableInstructionAsync,
  getRecordQualityInstructionAsync,
  getRegisterAgentInstructionAsync,
  getRevealAndSettleInstructionAsync,
  getRevealShuffleInstructionAsync,
  getSweepAgentInstructionAsync,
  getUpdateChipUriInstructionAsync,
  RIVIERA_PROGRAM_ADDRESS,
} from "./generated/index.js";

export const ORAO_VRF = address("VRFzZoJdhFWL8rkvu87LpKM3RbcVezpMEc6X5GVDr7y");
export const ORAO_NETWORK_STATE = address("5ER1oENnV4srxYdAynUfRzWeQCPQaqMiAp4VqyMbSqnK");
export const MPL_CORE = address("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d");
export const GAME_IDS = { bj: 0, bacc: 1, poker: 2 } as const;

export interface ChainEnv {
  rpcUrl: string;
  wsUrl?: string | undefined;
  keypairJson?: string | undefined;
  keypairPath?: string | undefined;
  oraoEnabled: boolean;
}

export function chainEnvFrom(env: Record<string, string | undefined> = process.env): ChainEnv {
  return {
    rpcUrl: env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    wsUrl: env.SOLANA_WS_URL,
    keypairJson: env.HOUSE_KEYPAIR,
    keypairPath: env.HOUSE_KEYPAIR_PATH,
    oraoEnabled: env.ORAO_VRF_ENABLED !== "false",
  };
}

async function loadSigner(env: ChainEnv): Promise<KeyPairSigner> {
  const raw = env.keypairJson?.trim()
    ? env.keypairJson
    : readFileSync((env.keypairPath ?? "~/.config/solana/house.json").replace(/^~/, homedir()), "utf8");
  return createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(raw) as number[]));
}

export function errorText(e: unknown, depth = 0): string {
  if (e === null || e === undefined || depth > 6) return "";
  if (typeof e !== "object") return String(e);
  const o = e as { message?: unknown; cause?: unknown; context?: { logs?: unknown; cause?: unknown } ; logs?: unknown };
  const logs = [o.logs, o.context?.logs].filter(Array.isArray).flat().join("\n");
  return [String(o.message ?? ""), logs, errorText(o.cause, depth + 1), errorText(o.context?.cause, depth + 1)].filter(Boolean).join("\n");
}

const isRetryable = (e: unknown): boolean => {
  const m = errorText(e);
  if (/custom program error|AnchorError/i.test(m)) return false;
  return /429|Too Many Requests|rate limit|blockhash|Blockhash|timed out|ECONNRESET|fetch failed|503|502/i.test(m);
};

export async function withRetry<T>(fn: () => Promise<T>, tries = 5, baseMs = 400): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!isRetryable(e) || i === tries - 1) throw e;
      await new Promise((r) => setTimeout(r, baseMs * 2 ** i + Math.random() * baseMs));
    }
  }
  throw last;
}

export const agentKeyHash = (agentId: string): Uint8Array => new Uint8Array(createHash("sha256").update(agentId).digest());
const bytes = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, "hex"));
const le64 = (n: number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};

export interface SettleInput {
  chainTableId: number;
  shoeId: number;
  roundId: number;
  players: Address[];
  deltas: bigint[];
  houseDelta: bigint;
  rake: bigint;
  firstCard: number;
  lastCard: number;
  cards: Uint8Array;
  summaryHash: Uint8Array;
  revealSeedHex: string | null;
}

export async function createHouse(env: ChainEnv) {
  const house = await loadSigner(env);
  const client = createClient()
    .use(signer(house))
    .use(solanaRpc({ rpcUrl: env.rpcUrl, ...(env.wsUrl ? { rpcSubscriptionsUrl: env.wsUrl } : {}), transactionConfig: { version: 1, priorityFeeLamports: lamports(5_000n) } }));
  const [global] = await findGlobalPda();
  const [mint] = await findMintPda();
  const [reserve] = await findReservePda();
  let oraoTreasury: Address | null = null;

  const send = async (ixs: Instruction[]): Promise<string> =>
    withRetry(async () => {
      const res = await client.sendTransaction(ixs);
      return res.context.signature;
    });

  const tablePda = async (chainTableId: number) => (await findTablePda({ tableId: chainTableId }))[0];
  const ata = async (owner: Address) => (await findAssociatedTokenPda({ owner, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS }))[0];
  const seasonBoard = async () => {
    const g = await fetchMaybeGlobalConfig(client.rpc, global);
    const season = g.exists ? g.data.season : 1;
    return (await findStartSeasonSeasonBoardPda({ season }))[0];
  };
  const treasury = async (): Promise<Address> => {
    if (oraoTreasury) return oraoTreasury;
    const info = await withRetry(() => client.rpc.getAccountInfo(ORAO_NETWORK_STATE, { encoding: "base64" }).send());
    if (!info.value) throw new Error("ORAO network state not found on this cluster");
    const raw = Buffer.from(info.value.data[0], "base64");
    oraoTreasury = address(getBase58Decoder().decode(raw.subarray(40, 72)));
    return oraoTreasury;
  };

  return {
    client,
    house,
    global,
    mint,
    reserve,
    programId: RIVIERA_PROGRAM_ADDRESS,
    send,
    tablePda,
    ata,

    async ensureGlobal(uri: string, fundLamports: bigint): Promise<string | null> {
      const g = await fetchMaybeGlobalConfig(client.rpc, global);
      if (g.exists) return null;
      const init = await getInitGlobalInstructionAsync({ admin: house, name: "Riviera Chip", symbol: "CHIP", uri, seasonBoard: (await findStartSeasonSeasonBoardPda({ season: 1 }))[0] });
      const sig = await send([init]);
      if (fundLamports > 0n) await send([await getFundHouseInstructionAsync({ admin: house, mint, reserve, lamports: fundLamports })]);
      return sig;
    },

    async updateChipUri(uri: string): Promise<string> {
      return send([await getUpdateChipUriInstructionAsync({ admin: house, mint, uri })]);
    },

    async houseWithdraw(amount: bigint): Promise<string> {
      return send([await getHouseWithdrawInstructionAsync({ admin: house, mint, reserve, amount })]);
    },

    async fundHouse(lamportsAmount: bigint): Promise<string> {
      return send([await getFundHouseInstructionAsync({ admin: house, mint, reserve, lamports: lamportsAmount })]);
    },

    async ensureBadgeCollection(uri: string): Promise<string | null> {
      const g = await fetchMaybeGlobalConfig(client.rpc, global);
      if (g.exists && g.data.badgeCollection !== address("11111111111111111111111111111111")) return null;
      return send([await getCreateBadgeCollectionInstructionAsync({ admin: house, mplCore: MPL_CORE, name: "Riviera Badges", uri })]);
    },

    async ensureTable(chainTableId: number, game: keyof typeof GAME_IDS, housePlays: boolean): Promise<string | null> {
      const table = await tablePda(chainTableId);
      const t = await fetchMaybeTable(client.rpc, table);
      if (t.exists) return null;
      const [escrow] = await findEscrowPda({ table });
      const ix = await getOpenTableInstructionAsync({
        admin: house,
        table,
        mint,
        escrow,
        tableId: chainTableId,
        game: GAME_IDS[game],
        maxSeats: game === "poker" ? 6 : 5,
        minBuyIn: 100n,
        maxBuyIn: 100_000_000n,
        rakeBps: game === "poker" ? 500 : 0,
        rakeCap: game === "poker" ? 600n : 0n,
        housePlays,
      });
      return send([ix]);
    },

    async commitShoe(chainTableId: number, shoeId: number, commitmentHex: string, decks: number, useVrf = true): Promise<{ sig: string; slot: number; vrf: boolean }> {
      const table = await tablePda(chainTableId);
      const commitment = bytes(commitmentHex);
      let vrf = env.oraoEnabled && useVrf;
      let ix: Instruction;
      if (vrf) {
        const seed = createHash("sha256").update(Buffer.concat([Buffer.from("riviera"), Buffer.from(getAddressEncoder().encode(table)), le64(shoeId), Buffer.from(commitment)])).digest();
        const [request] = await getProgramDerivedAddress({ programAddress: ORAO_VRF, seeds: [Buffer.from("orao-vrf-randomness-request"), seed] });
        try {
          ix = await getCommitShuffleVrfInstructionAsync({ admin: house, table, vrfNetworkState: ORAO_NETWORK_STATE, vrfTreasury: await treasury(), vrfRequest: request, vrfProgram: ORAO_VRF, shoeId, commitment, decks });
        } catch {
          vrf = false;
          ix = await getCommitShuffleInstructionAsync({ admin: house, table, shoeId, commitment, decks });
        }
      } else {
        ix = await getCommitShuffleInstructionAsync({ admin: house, table, shoeId, commitment, decks });
      }
      const sig = await send([ix]);
      const [shoe] = await findShoePda({ table, shoeId });
      const s = await withRetry(() => fetchShoe(client.rpc, shoe));
      return { sig, slot: Number(s.data.commitSlot), vrf };
    },

    async lockShoe(chainTableId: number, shoeId: number, maxWaitMs = 60_000): Promise<{ sig: string; publicSeedHex: string; slot: number; source: number }> {
      const table = await tablePda(chainTableId);
      const [shoe] = await findShoePda({ table, shoeId });
      const s = await withRetry(() => fetchShoe(client.rpc, shoe));
      let request: Address | undefined;
      if (s.data.entropySource === 1) {
        [request] = await getProgramDerivedAddress({ programAddress: ORAO_VRF, seeds: [Buffer.from("orao-vrf-randomness-request"), new Uint8Array(s.data.oraoSeed)] });
      }
      const end = Date.now() + maxWaitMs;
      for (;;) {
        try {
          const sig = await send([getLockEntropyInstruction({ cranker: house, table, shoe, ...(request ? { vrfRequest: request } : {}) })]);
          const locked = await withRetry(() => fetchShoe(client.rpc, shoe));
          return { sig, publicSeedHex: toHex(new Uint8Array(locked.data.publicSeed)), slot: Number(locked.data.publicSeedSlot), source: locked.data.entropySource };
        } catch (e) {
          const m = errorText(e);
          if (Date.now() > end || !/EntropyTooEarly|RandomnessPending/.test(m)) throw e;
          await new Promise((r) => setTimeout(r, 1_500));
        }
      }
    },

    async settle(input: SettleInput): Promise<string> {
      const table = await tablePda(input.chainTableId);
      const [escrow] = await findEscrowPda({ table });
      const [shoe] = await findShoePda({ table, shoeId: input.shoeId });
      const ix = await getRevealAndSettleInstructionAsync({
        admin: house,
        table,
        escrow,
        reserve,
        mint,
        shoe,
        seasonBoard: await seasonBoard(),
        roundId: input.roundId,
        deltas: input.deltas,
        houseDelta: input.houseDelta,
        rake: input.rake,
        firstCard: input.firstCard,
        lastCard: input.lastCard,
        cards: input.cards,
        summaryHash: input.summaryHash,
        reveal: input.revealSeedHex ? some(bytes(input.revealSeedHex)) : none(),
      });
      const extra = [];
      for (const player of input.players) {
        extra.push({ address: (await findSeatPda({ table, player }))[0], role: 1 as const });
        extra.push({ address: (await findProfilePda({ player }))[0], role: 1 as const });
      }
      return send([{ ...ix, accounts: [...ix.accounts, ...extra] }]);
    },

    async revealShoe(chainTableId: number, shoeId: number, seedHex: string, close: boolean): Promise<string> {
      const table = await tablePda(chainTableId);
      const [shoe] = await findShoePda({ table, shoeId });
      const ixs: Instruction[] = [await getRevealShuffleInstructionAsync({ admin: house, table, shoe, seed: bytes(seedHex) })];
      if (close) ixs.push(await getCloseShoeInstructionAsync({ admin: house, table, shoe }));
      return send(ixs);
    },

    async closeShoe(chainTableId: number, shoeId: number): Promise<string> {
      const table = await tablePda(chainTableId);
      const [shoe] = await findShoePda({ table, shoeId });
      return send([await getCloseShoeInstructionAsync({ admin: house, table, shoe })]);
    },

    async agentAddress(agentId: string): Promise<Address> {
      return (await findAgentPda({ keyHash: agentKeyHash(agentId) }))[0];
    },

    async startAgent(agentId: string, chainTableId: number, amount: bigint): Promise<string[]> {
      const keyHash = agentKeyHash(agentId);
      const [agent] = await findAgentPda({ keyHash });
      const table = await tablePda(chainTableId);
      const [escrow] = await findEscrowPda({ table });
      const agentToken = await ata(agent);
      const sigs: string[] = [];
      const exists = await withRetry(() => client.rpc.getAccountInfo(agent, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }).send());
      if (!exists.value) sigs.push(await send([await getRegisterAgentInstructionAsync({ admin: house, mint, agentToken, agentId, keyHash })]));
      sigs.push(
        await send([
          await getFundAgentInstructionAsync({ admin: house, agent, mint, reserve, agentToken, amount }),
          await getJoinTableAgentInstructionAsync({ admin: house, table, agent, mint, agentToken, escrow, amount }),
        ]),
      );
      return sigs;
    },

    async endAgent(agentId: string, chainTableId: number): Promise<string | null> {
      const [agent] = await findAgentPda({ keyHash: agentKeyHash(agentId) });
      const table = await tablePda(chainTableId);
      const [seat] = await findSeatPda({ table, player: agent });
      const s = await fetchMaybeSeat(client.rpc, seat);
      if (!s.exists) return null;
      const [escrow] = await findEscrowPda({ table });
      const agentToken = await ata(agent);
      return send([
        await getLeaveTableAgentInstructionAsync({ admin: house, table, agent, mint, agentToken, escrow }),
        await getSweepAgentInstructionAsync({ admin: house, agent, mint, reserve, agentToken }),
      ]);
    },

    async cashoutPlayer(chainTableId: number, player: Address): Promise<string | null> {
      const table = await tablePda(chainTableId);
      const [seat] = await findSeatPda({ table, player });
      const s = await fetchMaybeSeat(client.rpc, seat);
      if (!s.exists) return null;
      const [escrow] = await findEscrowPda({ table });
      const playerToken = await ata(player);
      const ixs: Instruction[] = [];
      const tokenInfo = await withRetry(() => client.rpc.getAccountInfo(playerToken, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }).send());
      if (!tokenInfo.value) ixs.push(await getCreateAssociatedTokenIdempotentInstructionAsync({ payer: house, owner: player, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS }));
      ixs.push(await getCashoutPlayerInstructionAsync({ admin: house, table, player, seat, mint, playerToken, escrow }));
      return send(ixs);
    },

    async recordQuality(player: Address, good: number, total: number, evLossCents: bigint): Promise<string> {
      const [profile] = await findProfilePda({ player });
      return send([await getRecordQualityInstructionAsync({ admin: house, profile, good, total, evLossCents })]);
    },

    async awardBadge(player: Address, badgeId: number, name: string, uri: string): Promise<{ sig: string; asset: Address }> {
      const [profile] = await findProfilePda({ player });
      const g = await fetchMaybeGlobalConfig(client.rpc, global);
      if (!g.exists) throw new Error("global config missing");
      const [asset] = await getProgramDerivedAddress({ programAddress: RIVIERA_PROGRAM_ADDRESS, seeds: [Buffer.from("badge"), getAddressEncoder().encode(player), new Uint8Array([badgeId])] });
      const sig = await send([await getAwardBadgeInstructionAsync({ admin: house, profile, player, asset, collection: g.data.badgeCollection, mplCore: MPL_CORE, badgeId, name, uri })]);
      return { sig, asset };
    },

    async seatBalance(chainTableId: number, player: Address): Promise<bigint> {
      const table = await tablePda(chainTableId);
      const [seat] = await findSeatPda({ table, player });
      const s = await fetchMaybeSeat(client.rpc, seat);
      return s.exists ? s.data.balance : 0n;
    },

    async chipBalance(owner: Address): Promise<bigint> {
      const account = await ata(owner);
      try {
        const res = await withRetry(() => client.rpc.getTokenAccountBalance(account).send());
        return BigInt(res.value.amount);
      } catch {
        return 0n;
      }
    },

    async createAtaIx(owner: Address): Promise<Instruction> {
      return getCreateAssociatedTokenIdempotentInstructionAsync({ payer: house, owner, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
    },
  };
}

export type House = Awaited<ReturnType<typeof createHouse>>;
