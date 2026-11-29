"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { recomputeShoe, verifyCommitment } from "@riviera/fair";
import { cardText } from "@riviera/engine";

interface FairData {
  tableId: string;
  game: string;
  shoeId: number;
  nonce: number;
  decks: number;
  commitment: string | null;
  commitSlot: number | null;
  commitTx: string | null;
  publicSeed: string | null;
  publicSeedSlot: number | null;
  lockTx: string | null;
  entropySource: string | null;
  serverSeed: string | null;
  revealTx: string | null;
  offline: boolean;
  cardsDealt: number | null;
  hands: { round: number; firstCard: number; lastCard: number; settleTx: string | null; deltas: Record<string, number>; rake: number }[];
  algorithm: string;
}

const explorer = (sig: string | null) => (sig ? `https://explorer.solana.com/tx/${sig}?cluster=devnet` : null);

function Tx({ sig, label }: { sig: string | null; label: string }) {
  const url = explorer(sig);
  return url ? <a href={url} target="_blank" rel="noopener">{label} ↗</a> : <span className="muted">{label}: none</span>;
}

function VerifyInner() {
  const params = useSearchParams();
  const [table, setTable] = useState(params.get("table") ?? "bj-1");
  const [shoe, setShoe] = useState(params.get("shoe") ?? "");
  const [data, setData] = useState<FairData | null>(null);
  const [error, setError] = useState("");
  const [cards, setCards] = useState<number[] | null>(null);
  const [commitOk, setCommitOk] = useState<boolean | null>(null);

  async function load() {
    setError("");
    setData(null);
    setCards(null);
    setCommitOk(null);
    try {
      const res = await fetch(`/api/fair/${encodeURIComponent(table)}/${encodeURIComponent(shoe)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      const d = json as FairData;
      setData(d);
      if (d.serverSeed && d.commitment) setCommitOk(verifyCommitment(d.serverSeed, d.commitment));
      if (d.serverSeed && d.publicSeed) setCards(recomputeShoe({ serverSeedHex: d.serverSeed, publicSeedHex: d.publicSeed, nonce: d.nonce, decks: d.decks }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (shoe) void load();
  }, []);

  return (
    <main>
      <h1>Verify a shuffle</h1>
      <p className="muted">Every shoe (or poker hand) is committed on Solana before it is dealt: the server publishes sha256(seed), then a public seed is locked on-chain from ORAO VRF or a later slot hash. After play the seed is revealed and anyone can recompute the cards here, in your browser.</p>
      <div className="card row">
        <input value={table} onChange={(e) => setTable(e.target.value)} placeholder="table id" />
        <input value={shoe} onChange={(e) => setShoe(e.target.value)} placeholder="shoe / hand number" />
        <button onClick={load}>Verify</button>
      </div>
      {error && <p className="bad">{error}</p>}
      {data && (
        <div className="card">
          <h2>{data.game.toUpperCase()} · {data.tableId} · #{data.shoeId}</h2>
          <table>
            <tbody>
              <tr><td>Commitment</td><td className="mono">{data.commitment}</td></tr>
              <tr><td>Commit slot</td><td>{data.commitSlot ?? "—"} <Tx sig={data.commitTx} label="commit tx" /></td></tr>
              <tr><td>Public seed</td><td className="mono">{data.publicSeed ?? "pending"}</td></tr>
              <tr><td>Entropy</td><td>{data.entropySource ?? (data.offline ? "offline fallback" : "—")} · slot {data.publicSeedSlot ?? "—"} <Tx sig={data.lockTx} label="lock tx" /></td></tr>
              <tr><td>Server seed</td><td className="mono">{data.serverSeed ?? "not revealed yet (revealed when the shoe ends)"}</td></tr>
              <tr><td>Reveal</td><td><Tx sig={data.revealTx} label="reveal tx" /></td></tr>
              <tr><td>sha256(seed) = commitment</td><td>{commitOk === null ? "—" : commitOk ? <span className="ok">✔ matches</span> : <span className="bad">✘ mismatch</span>}</td></tr>
            </tbody>
          </table>
          {data.offline && <p className="bad">This shoe was dealt while the on-chain commitment service was unavailable, so it is not provably fair.</p>}
          {cards && (
            <>
              <h2 style={{ marginTop: 20 }}>Recomputed cards</h2>
              <p className="mono">{cards.slice(0, data.cardsDealt ?? 60).map(cardText).join(" ")}</p>
              <h2>Hands settled with this shuffle</h2>
              <table>
                <thead><tr><th>Round</th><th>Cards</th><th>Result</th><th>Settlement</th></tr></thead>
                <tbody>
                  {data.hands.map((h) => (
                    <tr key={h.round}>
                      <td>{h.round}</td>
                      <td className="mono">{cards.slice(h.firstCard, h.lastCard).map(cardText).join(" ")}</td>
                      <td className="mono">{Object.entries(h.deltas).map(([p, d]) => `${p.replace(/^agent:/, "").slice(0, 10)} ${d > 0 ? "+" : ""}${d / 100}`).join(", ")}{h.rake ? ` · rake ${h.rake / 100}` : ""}</td>
                      <td><Tx sig={h.settleTx} label="settle" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <p className="muted" style={{ marginTop: 16 }}>{data.algorithm}</p>
        </div>
      )}
    </main>
  );
}

export default function VerifyPage() {
  return (
    <Suspense>
      <VerifyInner />
    </Suspense>
  );
}
