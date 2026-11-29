import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export function GET() {
  return json({
    programId: process.env.RIVIERA_PROGRAM_ID ?? "5ufpVWpRqqbW4TWV7opq9mctpNEyKhMBFDCTB9NoS8TG",
    cluster: process.env.SOLANA_CLUSTER ?? "devnet",
    rpcUrl: process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    chainTables: { "bj-1": 1, "bacc-1": 2, "pk-1": 3 },
  });
}
