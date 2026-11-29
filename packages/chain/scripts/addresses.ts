import { chainEnvFrom, createHouse } from "../src/ops.js";
import { fetchGlobalConfig, findEscrowPda, findVaultPda } from "../src/index.js";

const h = await createHouse(chainEnvFrom());
const g = await fetchGlobalConfig(h.client.rpc, h.global);
const out: Record<string, string> = {
  program: h.programId,
  houseAuthority: h.house.address,
  globalConfig: h.global,
  chipMint: h.mint,
  vault: (await findVaultPda())[0],
  houseReserve: h.reserve,
  badgeCollection: g.data.badgeCollection,
};
for (const [name, id] of [["bj-1", 1], ["bacc-1", 2], ["pk-1", 3]] as const) {
  const t = await h.tablePda(id);
  out[`table ${name}`] = t;
  out[`escrow ${name}`] = (await findEscrowPda({ table: t }))[0];
}
console.log(JSON.stringify(out, null, 2));
