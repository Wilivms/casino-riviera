import { chainEnvFrom, createHouse } from "../src/ops.js";

const uri = process.argv[2];
if (!uri) throw new Error("usage: update-uri <https uri>");
const house = await createHouse(chainEnvFrom());
console.log(`update_chip_uri ${uri}: ${await house.updateChipUri(uri)}`);
