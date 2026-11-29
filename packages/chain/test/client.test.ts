import { getAddressEncoder, getProgramDerivedAddress, getU32Encoder, getU64Encoder, none, some, type Address } from "@solana/kit";
import { describe, expect, it } from "vitest";
import {
  findEscrowPda,
  findGlobalPda,
  findMintPda,
  findSeatPda,
  findShoePda,
  findTablePda,
  getRevealAndSettleInstructionDataDecoder,
  getRevealAndSettleInstructionDataEncoder,
  RIVIERA_PROGRAM_ADDRESS,
} from "../src/index.js";

const utf8 = (s: string) => new TextEncoder().encode(s);
const pda = async (...seeds: Uint8Array[]) => (await getProgramDerivedAddress({ programAddress: RIVIERA_PROGRAM_ADDRESS, seeds }))[0];

describe("generated riviera client", () => {
  it("targets the deployed program id", () => {
    expect(RIVIERA_PROGRAM_ADDRESS).toBe("5ufpVWpRqqbW4TWV7opq9mctpNEyKhMBFDCTB9NoS8TG");
  });

  it("derives the same PDAs as the Rust program seeds", async () => {
    expect((await findGlobalPda())[0]).toBe(await pda(utf8("global")));
    expect((await findMintPda())[0]).toBe(await pda(utf8("chip")));
    const table = (await findTablePda({ tableId: 7 }))[0];
    expect(table).toBe(await pda(utf8("table"), new Uint8Array(getU32Encoder().encode(7))));
    const player = "G32cmBv8VifgSBkpjEw6fDneqf7yE2cBYDh7tH5UDHkU" as Address;
    expect((await findEscrowPda({ table }))[0]).toBe(await pda(utf8("escrow"), new Uint8Array(getAddressEncoder().encode(table))));
    expect((await findSeatPda({ table, player }))[0]).toBe(
      await pda(utf8("seat"), new Uint8Array(getAddressEncoder().encode(table)), new Uint8Array(getAddressEncoder().encode(player))),
    );
    expect((await findShoePda({ table, shoeId: 12n }))[0]).toBe(
      await pda(utf8("shoe"), new Uint8Array(getAddressEncoder().encode(table)), new Uint8Array(getU64Encoder().encode(12n))),
    );
  });

  it("round-trips the settlement arguments", () => {
    const args = {
      roundId: 42n,
      deltas: [2500n, -5000n],
      houseDelta: 2500n,
      rake: 0n,
      firstCard: 10,
      lastCard: 22,
      cards: new Uint8Array([1, 2, 51]),
      summaryHash: new Uint8Array(32).fill(7),
      reveal: some(new Uint8Array(32).fill(9)),
    };
    const bytes = getRevealAndSettleInstructionDataEncoder().encode(args);
    const back = getRevealAndSettleInstructionDataDecoder().decode(bytes);
    expect(back.roundId).toBe(42n);
    expect(back.deltas).toEqual([2500n, -5000n]);
    expect([...back.cards]).toEqual([1, 2, 51]);
    expect(back.reveal).toEqual(some(new Uint8Array(32).fill(9)));
    const noReveal = getRevealAndSettleInstructionDataDecoder().decode(getRevealAndSettleInstructionDataEncoder().encode({ ...args, reveal: none() }));
    expect(noReveal.reveal).toEqual(none());
  });
});
