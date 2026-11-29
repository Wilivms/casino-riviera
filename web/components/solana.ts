"use client";
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createSolanaRpc,
  createTransactionMessage,
  getBase58Decoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
} from "@solana/kit";

export const noop = (a: string) => createNoopSigner(a as Address);

export type CallOutcome = { status: "success" | "pending"; hash: string } | { status: "cosign_pending" } | { status: "error"; details?: string; resultCode?: string };

export interface PollarLikeClient {
  solana: { callProgram(params: { instructions: ReturnType<typeof toPollarInstruction>[] }, opts?: { idempotencyKey?: string }): Promise<CallOutcome> };
}

export function toPollarInstruction(ix: Instruction) {
  return {
    programId: ix.programAddress,
    accounts: (ix.accounts ?? []).map((a) => ({ pubkey: a.address, isSigner: a.role >= 2, isWritable: a.role % 2 === 1 })),
    data: ix.data ? new Uint8Array(ix.data) : new Uint8Array(),
  };
}

export async function sendWithPollar(client: PollarLikeClient, ixs: Instruction[]): Promise<string> {
  const out = await client.solana.callProgram({ instructions: ixs.map(toPollarInstruction) }, { idempotencyKey: crypto.randomUUID() });
  if (out.status === "success" || out.status === "pending") return out.hash;
  if (out.status === "cosign_pending") throw new Error("Approve the request on your device, then try again.");
  const err = out as { details?: string; resultCode?: string };
  throw new Error(err.details ?? err.resultCode ?? "Pollar refused the call.");
}

interface PhantomProvider {
  publicKey?: { toString(): string };
  connect(): Promise<{ publicKey: { toString(): string } }>;
  signMessage(msg: Uint8Array, enc?: string): Promise<{ signature: Uint8Array }>;
  request(args: { method: string; params: unknown }): Promise<{ signature: string }>;
}

export function phantom(): PhantomProvider | null {
  const w = window as unknown as { phantom?: { solana?: PhantomProvider } };
  return w.phantom?.solana ?? null;
}

export async function sendWithPhantom(rpcUrl: string, wallet: string, ixs: Instruction[]): Promise<string> {
  const p = phantom();
  if (!p) throw new Error("Phantom is not installed.");
  const rpc = createSolanaRpc(rpcUrl);
  const { value: latest } = await rpc.getLatestBlockhash().send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(wallet as Address, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  const tx = compileTransaction(message);
  const wire = getTransactionEncoder().encode(tx);
  const res = await p.request({ method: "signAndSendTransaction", params: { message: getBase58Decoder().decode(new Uint8Array(wire)) } });
  return res.signature;
}

export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? { credentials: "include" } : { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export const hexToBytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/.{2}/g) ?? [], (h) => parseInt(h, 16));
export const bytesToBase64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
