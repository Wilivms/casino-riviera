import { chainEnvFrom, createHouse } from "../src/ops.js";

const RAW = process.env.ASSET_BASE_URL ?? "https://raw.githubusercontent.com/Wilivms/casino-riviera/main/web/public";
const house = await createHouse(chainEnvFrom());
console.log(`house ${house.house.address}`);
console.log(`program ${house.programId}`);
const init = await house.ensureGlobal(`${RAW}/chip.json`, 3_000_000_000n);
console.log(init ? `init_global + fund_house ${init}` : "global already initialized");
const col = await house.ensureBadgeCollection(`${RAW}/badges/collection.json`);
console.log(col ? `badge collection ${col}` : "badge collection already set");
for (const [id, game, housePlays] of [[1, "bj", true], [2, "bacc", true], [3, "poker", true]] as const) {
  const sig = await house.ensureTable(id, game, housePlays);
  console.log(sig ? `open_table ${id} (${game}) ${sig}` : `table ${id} already open`);
}
console.log(`mint ${house.mint}`);
console.log(`reserve ${house.reserve} balance ${await house.chipBalance(house.global).catch(() => 0n)}`);
