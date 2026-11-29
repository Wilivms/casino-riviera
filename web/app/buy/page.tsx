"use client";
import { usePollar } from "@pollar/react";
import { useCallback, useEffect, useState } from "react";
import type { Address, Instruction } from "@solana/kit";
import { findAssociatedTokenPda, TOKEN_2022_PROGRAM_ADDRESS } from "@solana-program/token-2022";
import {
  fetchMaybeProfile,
  fetchMaybeSeat,
  findEscrowPda,
  findMintPda,
  findProfilePda,
  findSeatPda,
  findTablePda,
  getBuyChipsInstructionAsync,
  getCreateProfileInstructionAsync,
  getJoinTableInstructionAsync,
  getSellChipsInstructionAsync,
} from "@riviera/chain/client";
import { createSolanaRpc } from "@solana/kit";
import { RivieraPollar } from "@/components/pollar";
import { api, noop, sendWithPhantom, sendWithPollar, type PollarLikeClient } from "@/components/solana";

interface SessionInfo {
  peer: string;
  chips: number;
  provider: "pollar" | "phantom" | "wallet";
}
interface Config {
  rpcUrl: string;
  chainTables: Record<string, number>;
}

const TABLES = [
  { id: "bj-1", label: "Blackjack" },
  { id: "bacc-1", label: "Punto Banco" },
  { id: "pk-1", label: "Texas Hold'em" },
];

function Buy() {
  const pollar = usePollar();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [wallet, setWallet] = useState<number | null>(null);
  const [seats, setSeats] = useState<Record<string, number>>({});
  const [sol, setSol] = useState("0.5");
  const [deposit, setDeposit] = useState("200");
  const [table, setTable] = useState("bj-1");
  const [sell, setSell] = useState("100");
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const note = (m: string) => setLog((l) => [m, ...l].slice(0, 8));

  const refresh = useCallback(async () => {
    try {
      const s = await api<SessionInfo>("/api/session");
      setSession(s);
      const c = config ?? (await api<Config>("/api/config"));
      setConfig(c);
      const rpc = createSolanaRpc(c.rpcUrl);
      const [mint] = await findMintPda();
      const [ata] = await findAssociatedTokenPda({ owner: s.peer as Address, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
      const bal = await rpc.getTokenAccountBalance(ata).send().catch(() => null);
      setWallet(bal ? Number(bal.value.amount) / 100 : 0);
      const out: Record<string, number> = {};
      for (const t of TABLES) {
        const [tablePda] = await findTablePda({ tableId: c.chainTables[t.id] ?? 0 });
        const [seat] = await findSeatPda({ table: tablePda, player: s.peer as Address });
        const info = await fetchMaybeSeat(rpc, seat);
        out[t.id] = info.exists ? Number(info.data.balance) / 100 : 0;
      }
      setSeats(out);
    } catch {
      window.location.href = "/login?next=/buy";
    }
  }, [config]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function send(ixs: Instruction[], what: string) {
    if (!session || !config) return;
    setBusy(true);
    try {
      note(`${what}: waiting for your signature…`);
      const sig = session.provider === "pollar" ? await sendWithPollar(pollar.getClient() as unknown as PollarLikeClient, ixs) : await sendWithPhantom(config.rpcUrl, session.peer, ixs);
      note(`${what}: done ${sig.slice(0, 16)}…`);
      setTimeout(() => void refresh(), 2500);
    } catch (e) {
      note(`${what} failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function profileIx(): Promise<Instruction[]> {
    const rpc = createSolanaRpc(config!.rpcUrl);
    const [profile] = await findProfilePda({ player: session!.peer as Address });
    const p = await fetchMaybeProfile(rpc, profile);
    return p.exists ? [] : [await getCreateProfileInstructionAsync({ player: noop(session!.peer) })];
  }

  async function buy() {
    await api("/api/chain/prepare", {});
    const lamports = BigInt(Math.round(Number(sol) * 1e9));
    const [mint] = await findMintPda();
    const [buyerToken] = await findAssociatedTokenPda({ owner: session!.peer as Address, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
    await send([...(await profileIx()), await getBuyChipsInstructionAsync({ buyer: noop(session!.peer), mint, buyerToken, lamports })], `Buy ${Number(sol) * 1000} CHIP`);
  }

  async function join() {
    const id = config!.chainTables[table] ?? 0;
    const [tablePda] = await findTablePda({ tableId: id });
    const [escrow] = await findEscrowPda({ table: tablePda });
    const [mint] = await findMintPda();
    const [playerToken] = await findAssociatedTokenPda({ owner: session!.peer as Address, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
    const amount = BigInt(Math.round(Number(deposit) * 100));
    await send([...(await profileIx()), await getJoinTableInstructionAsync({ player: noop(session!.peer), table: tablePda, mint, escrow, playerToken, amount })], `Deposit ${deposit} CHIP at ${table}`);
  }

  async function cashout(id: string) {
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; leaving?: boolean; message?: string; signature?: string }>("/api/chain/cashout", { tableId: id });
      note(res.leaving ? (res.message ?? "Leaving the table") : `Cashed out from ${id}: ${res.signature?.slice(0, 16)}…`);
      setTimeout(() => void refresh(), 4000);
    } catch (e) {
      note(`Cash-out failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  async function sellChips() {
    const [mint] = await findMintPda();
    const [sellerToken] = await findAssociatedTokenPda({ owner: session!.peer as Address, mint, tokenProgram: TOKEN_2022_PROGRAM_ADDRESS });
    await send([await getSellChipsInstructionAsync({ seller: noop(session!.peer), mint, sellerToken, amount: BigInt(Math.round(Number(sell) * 100)) })], `Sell ${sell} CHIP`);
  }

  async function logout() {
    await api("/api/auth/logout", {});
    window.location.href = "/login?next=/buy";
  }

  if (!session) return <main><p>Loading your session…</p></main>;
  return (
    <main>
      <h1>CHIP cage</h1>
      <p className="muted mono">{session.peer} · signed in with {session.provider}</p>
      <div className="card">
        <h2>Balances</h2>
        <table>
          <tbody>
            <tr><td>Wallet</td><td>{wallet === null ? "…" : `${wallet} CHIP`}</td><td /></tr>
            {TABLES.map((t) => (
              <tr key={t.id}>
                <td>{t.label} table</td>
                <td>{seats[t.id] ?? 0} CHIP</td>
                <td>{(seats[t.id] ?? 0) > 0 && <button className="secondary" disabled={busy} onClick={() => cashout(t.id)}>Cash out</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Buy CHIP</h2>
        <p className="muted">1 SOL = 1,000 CHIP. Every CHIP is backed by SOL locked in the program vault; you can sell it back at the same rate.</p>
        <div className="row">
          <input type="number" min="0.001" step="0.1" value={sol} onChange={(e) => setSol(e.target.value)} /> SOL
          <button disabled={busy} onClick={buy}>Buy {Math.round(Number(sol) * 1000)} CHIP</button>
        </div>
      </div>
      <div className="card">
        <h2>Sit at a table</h2>
        <p className="muted">Your deposit goes into the table's on-chain escrow. Every hand is settled on Solana; leaving pays your seat back automatically.</p>
        <div className="row">
          <select value={table} onChange={(e) => setTable(e.target.value)}>
            {TABLES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <input type="number" min="1" value={deposit} onChange={(e) => setDeposit(e.target.value)} /> CHIP
          <button disabled={busy} onClick={join}>Deposit</button>
          <a className="button" href="/">Go to the tables</a>
        </div>
      </div>
      <div className="card">
        <h2>Sell CHIP</h2>
        <div className="row">
          <input type="number" min="1" value={sell} onChange={(e) => setSell(e.target.value)} /> CHIP
          <button className="secondary" disabled={busy} onClick={sellChips}>Sell for {Number(sell) / 1000} SOL</button>
        </div>
      </div>
      {log.length > 0 && <div className="card">{log.map((l, i) => <p key={i} className="muted mono">{l}</p>)}</div>}
      <button className="secondary" onClick={logout}>Sign out</button>
    </main>
  );
}

export default function BuyPage() {
  return (
    <RivieraPollar>
      <Buy />
    </RivieraPollar>
  );
}
