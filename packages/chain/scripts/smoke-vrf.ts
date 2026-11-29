import { commitmentHex, randomServerSeed, recomputeShoe, toHex } from "@riviera/fair";
import { chainEnvFrom, createHouse } from "../src/ops.js";

const house = await createHouse(chainEnvFrom());
const reserve = await house.client.rpc.getTokenAccountBalance(house.reserve).send();
console.log(`reserve ${reserve.value.uiAmountString} CHIP`);
const shoeId = Number(process.argv[2] ?? Date.now() % 1_000_000);
const seed = randomServerSeed();
const t0 = Date.now();
const commit = await house.commitShoe(2, shoeId, commitmentHex(seed), 8);
console.log(`commit shoe ${shoeId} vrf=${commit.vrf} slot=${commit.slot} ${commit.sig}`);
const lock = await house.lockShoe(2, shoeId, 120_000);
console.log(`locked after ${Date.now() - t0}ms source=${lock.source} slot=${lock.slot} seed=${lock.publicSeedHex.slice(0, 16)}… ${lock.sig}`);
const shoe = recomputeShoe({ serverSeedHex: toHex(seed), publicSeedHex: lock.publicSeedHex, nonce: shoeId, decks: 8 });
console.log(`first cards ${shoe.slice(0, 6).join(",")}`);
const reveal = await house.revealShoe(2, shoeId, toHex(seed), true);
console.log(`revealed + closed ${reveal}`);
