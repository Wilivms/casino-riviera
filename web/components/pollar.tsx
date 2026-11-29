"use client";
import { PollarProvider } from "@pollar/react";
import { solanaWalletStandardAdapters } from "@pollar/solana-wallet-standard-adapter";
import { useMemo } from "react";

export function RivieraPollar({ children }: { children: React.ReactNode }) {
  const adapters = useMemo(() => solanaWalletStandardAdapters(), []);
  const apiKey = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY;
  if (!apiKey) return <main><p className="bad">Pollar is not configured: NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY is missing.</p></main>;
  return (
    <PollarProvider client={{ apiKey, walletAdapters: adapters }} appConfig={{ application: { name: "Casino Riviera", network: "testnet", chains: ["SOLANA"] }, styles: { theme: "dark", accentColor: "#d9aa52" } }}>
      {children}
    </PollarProvider>
  );
}
