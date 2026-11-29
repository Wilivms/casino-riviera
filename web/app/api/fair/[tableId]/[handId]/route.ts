import { fail, json } from "@/lib/http";
import { db, svc } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ tableId: string; handId: string }> }) {
  const { tableId, handId } = await ctx.params;
  const shoeId = Number(handId);
  if (!Number.isInteger(shoeId) || shoeId < 0) return fail("handId must be the shoe (or poker hand) number shown in fair.verifyUrl.");
  const tables = svc().tables;
  const meta = await tables.meta(tableId);
  if (!meta) return fail(`table ${tableId} not found`, 404);
  const raw = await tables.store.get(`t:${tableId}:fair:${shoeId}`);
  const log = raw ? (JSON.parse(raw) as { fair: Record<string, unknown>; cardsDealt?: number; offline?: boolean }) : null;
  const row = await db()?.getShoe(tableId, shoeId).catch(() => null);
  const hands = (await db()?.handsForShoe(tableId, shoeId).catch(() => [])) ?? [];
  if (!log && !row) return fail(`no fairness record for ${tableId} shoe ${shoeId}`, 404);
  const fair = { ...(log?.fair ?? {}) } as Record<string, unknown>;
  const decks = meta.game === "bj" ? 6 : meta.game === "bacc" ? 8 : 1;
  return json({
    tableId,
    game: meta.game,
    shoeId,
    nonce: shoeId,
    decks,
    chainTableId: meta.chainTableId,
    commitment: fair.commit ?? row?.commitment ?? null,
    commitSlot: fair.commitSlot ?? row?.commit_slot ?? null,
    commitTx: fair.commitTx ?? row?.commit_tx ?? null,
    publicSeed: fair.publicSeed ?? row?.public_seed ?? null,
    publicSeedSlot: fair.publicSeedSlot ?? row?.public_seed_slot ?? null,
    lockTx: fair.lockTx ?? row?.lock_tx ?? null,
    entropySource: row?.entropy_source ?? null,
    serverSeed: fair.seed ?? row?.server_seed ?? null,
    revealTx: fair.revealTx ?? row?.reveal_tx ?? null,
    offline: log?.offline ?? row?.offline ?? false,
    cardsDealt: log?.cardsDealt ?? row?.cards_dealt ?? null,
    hands: hands.map((h) => ({ round: h.round, firstCard: h.first_card, lastCard: h.last_card, deltas: h.deltas, rake: h.rake, settleTx: h.settle_tx, summary: h.summary })),
    algorithm: "Fisher-Yates over the ordered shoe, each swap index drawn uniformly by rejection sampling from HMAC-SHA256(serverSeed, `${publicSeed}:${nonce}:${counter}`) as big-endian 32-bit words; cards are dealt from index 0 upward; commitment = sha256(serverSeed).",
  });
}
