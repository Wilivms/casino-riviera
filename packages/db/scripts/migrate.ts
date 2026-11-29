import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";

const url = process.env.DIRECT_URL;
if (!url) throw new Error("DIRECT_URL is required to run migrations");
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => undefined });
const dir = resolve(import.meta.dirname, "../../../supabase/migrations");
await sql`create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())`;
const done = new Set((await sql<{ version: string }[]>`select version from schema_migrations`).map((r) => r.version));
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(file)) {
    console.log(`skip ${file}`);
    continue;
  }
  await sql.begin(async (tx) => {
    await tx.unsafe(readFileSync(resolve(dir, file), "utf8"));
    await tx`insert into schema_migrations (version) values (${file})`;
  });
  console.log(`applied ${file}`);
}
await sql.end();
