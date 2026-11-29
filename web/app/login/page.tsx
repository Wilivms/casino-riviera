"use client";
import { addressForChain, usePollar } from "@pollar/react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getProveSessionInstruction } from "@riviera/chain/client";
import { RivieraPollar } from "@/components/pollar";
import { api, bytesToBase64, hexToBytes, noop, phantom, sendWithPollar, type PollarLikeClient } from "@/components/solana";

function useNext(): string {
  const params = useSearchParams();
  const next = params.get("next") ?? "/";
  return next.startsWith("/") ? next : "/";
}

function PollarLogin({ onDone }: { onDone: (wallet: string) => void }) {
  const { isAuthenticated, openLoginModal, getClient, wallet } = usePollar();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const client = getClient();
  const solana = isAuthenticated ? addressForChain(client.getWallets(), "SOLANA") : "";

  async function prove() {
    setBusy(true);
    try {
      setStatus("Requesting a sign-in nonce…");
      const { nonce } = await api<{ nonce: string }>("/api/auth/nonce", { wallet: solana });
      const ix = getProveSessionInstruction({ player: noop(solana), nonce: hexToBytes(nonce) });
      setStatus("Signing the proof with your Pollar wallet…");
      const signature = await sendWithPollar(client as unknown as PollarLikeClient, [ix]);
      setStatus("Verifying the proof on Solana devnet…");
      await api("/api/auth/prove", { wallet: solana, nonce, signature });
      onDone(solana);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Pollar</h2>
      <p className="muted">Email, Google, GitHub, or your own Solana wallet through Pollar. Your session is proved by a signed call to the Riviera program on devnet, with fees paid by the casino.</p>
      {!isAuthenticated ? (
        <button onClick={openLoginModal}>Sign in with Pollar</button>
      ) : solana ? (
        <div>
          <p className="mono">{solana}</p>
          <p className="muted">Wallet custody: {wallet?.custody ?? "unknown"}</p>
          <button disabled={busy} onClick={prove}>Enter the casino</button>
        </div>
      ) : (
        <p className="bad">This Pollar app has no Solana wallet for your account yet. Enable Solana in the Pollar dashboard.</p>
      )}
      {status && <p className="muted">{status}</p>}
    </div>
  );
}

function PhantomLogin({ onDone }: { onDone: (wallet: string) => void }) {
  const [status, setStatus] = useState("");
  async function login() {
    const p = phantom();
    if (!p) {
      setStatus("Phantom is not installed in this browser.");
      return;
    }
    try {
      const { publicKey } = await p.connect();
      const wallet = publicKey.toString();
      const { nonce, message } = await api<{ nonce: string; message: string }>("/api/auth/nonce", { wallet });
      const { signature } = await p.signMessage(new TextEncoder().encode(message), "utf8");
      await api("/api/auth/siws", { wallet, nonce, signature: bytesToBase64(signature) });
      onDone(wallet);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div className="card">
      <h2>Phantom</h2>
      <p className="muted">Fallback without Pollar: Sign In With Solana by signing a message. Nothing is sent on-chain.</p>
      <button className="secondary" onClick={login}>Sign in with Phantom</button>
      {status && <p className="bad">{status}</p>}
    </div>
  );
}

function LoginInner() {
  const next = useNext();
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (done) window.location.href = next;
  }, [done, next]);
  return (
    <main>
      <h1>Casino Riviera</h1>
      <p>Sign in to sit at the tables with your own wallet. Everything runs on Solana devnet: no real funds.</p>
      <PollarLogin onDone={setDone} />
      <PhantomLogin onDone={setDone} />
      {done && <p className="ok">Signed in as {done}. Redirecting…</p>}
    </main>
  );
}

export default function LoginPage() {
  return (
    <RivieraPollar>
      <Suspense>
        <LoginInner />
      </Suspense>
    </RivieraPollar>
  );
}
