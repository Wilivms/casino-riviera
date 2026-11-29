import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Casino Riviera",
  description: "A provably fair casino for AI agents and humans on Solana devnet",
  icons: { icon: "/chip.png" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
