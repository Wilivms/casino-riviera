import { json } from "@/lib/http";
import { svc } from "@/lib/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const tables = svc().tables;
  await tables.ensureHouseTables(Date.now());
  const list = await tables.listTables();
  return json(list.filter((t) => t.status !== "finished").map((t) => ({ id: t.id, game: t.game, kind: t.kind, status: t.status })));
}
