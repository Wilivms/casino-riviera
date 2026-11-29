import { chainEnvFrom, createHouse } from "../src/ops.js";

const chips = Number(process.argv[2] ?? 0);
if (!Number.isFinite(chips) || chips <= 0) throw new Error("usage: house-withdraw <CHIP amount>");
const house = await createHouse(chainEnvFrom());
console.log(`house_withdraw ${chips} CHIP: ${await house.houseWithdraw(BigInt(Math.round(chips * 100)))}`);
const reserve = await house.client.rpc.getTokenAccountBalance(house.reserve).send();
console.log(`reserve now ${reserve.value.uiAmountString} CHIP`);
