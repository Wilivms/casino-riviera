import { RedisStore } from "@riviera/runtime";

const store = RedisStore.fromEnv();
const dead = await store.lrange("outbox:dead", 0, -1);
const jobs = dead.map((d) => (JSON.parse(d) as { job: Record<string, unknown> }).job).map((j) => JSON.stringify({ ...j, attempts: 0 }));
if (jobs.length) await store.lpush("outbox", ...jobs.reverse());
await store.del("outbox:dead");
console.log(`requeued ${jobs.length} dead jobs`);
