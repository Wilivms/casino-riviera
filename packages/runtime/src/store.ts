import { Redis } from "@upstash/redis";

export interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts?: { px?: number; nx?: boolean }): Promise<boolean>;
  del(key: string): Promise<void>;
  incrby(key: string, by: number): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  rpush(key: string, ...values: string[]): Promise<number>;
  lpush(key: string, ...values: string[]): Promise<number>;
  lpop(key: string, count: number): Promise<string[]>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  ltrim(key: string, start: number, stop: number): Promise<void>;
  llen(key: string): Promise<number>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zremrangebyscore(key: string, min: number, max: number): Promise<void>;
  zcard(key: string): Promise<number>;
  zrem(key: string, member: string): Promise<void>;
  sadd(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  srem(key: string, member: string): Promise<void>;
}

export class RedisStore implements Store {
  private readonly r: Redis;

  constructor(url: string, token: string) {
    this.r = new Redis({ url, token, automaticDeserialization: false });
  }

  static fromEnv(env: Record<string, string | undefined> = process.env): RedisStore {
    const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
    const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) throw new Error("KV_REST_API_URL and KV_REST_API_TOKEN must be set");
    return new RedisStore(url, token);
  }

  async get(key: string): Promise<string | null> {
    return (await this.r.get<string>(key)) ?? null;
  }
  async set(key: string, value: string, opts: { px?: number; nx?: boolean } = {}): Promise<boolean> {
    const res = opts.px !== undefined
      ? opts.nx
        ? await this.r.set(key, value, { px: opts.px, nx: true })
        : await this.r.set(key, value, { px: opts.px })
      : opts.nx
        ? await this.r.set(key, value, { nx: true })
        : await this.r.set(key, value);
    return res === "OK";
  }
  async del(key: string): Promise<void> {
    await this.r.del(key);
  }
  async incrby(key: string, by: number): Promise<number> {
    return this.r.incrby(key, by);
  }
  async expire(key: string, seconds: number): Promise<void> {
    await this.r.expire(key, seconds);
  }
  async rpush(key: string, ...values: string[]): Promise<number> {
    return values.length ? this.r.rpush(key, ...values) : this.llen(key);
  }
  async lpush(key: string, ...values: string[]): Promise<number> {
    return values.length ? this.r.lpush(key, ...values) : this.llen(key);
  }
  async lpop(key: string, count: number): Promise<string[]> {
    if (count <= 0) return [];
    const res = await this.r.lpop<string[] | string>(key, count);
    if (res === null) return [];
    return Array.isArray(res) ? res : [res];
  }
  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.r.lrange<string>(key, start, stop);
  }
  async ltrim(key: string, start: number, stop: number): Promise<void> {
    await this.r.ltrim(key, start, stop);
  }
  async llen(key: string): Promise<number> {
    return this.r.llen(key);
  }
  async zadd(key: string, score: number, member: string): Promise<void> {
    await this.r.zadd(key, { score, member });
  }
  async zremrangebyscore(key: string, min: number, max: number): Promise<void> {
    await this.r.zremrangebyscore(key, min, max);
  }
  async zcard(key: string): Promise<number> {
    return this.r.zcard(key);
  }
  async zrem(key: string, member: string): Promise<void> {
    await this.r.zrem(key, member);
  }
  async sadd(key: string, member: string): Promise<void> {
    await this.r.sadd(key, member);
  }
  async smembers(key: string): Promise<string[]> {
    return this.r.smembers(key);
  }
  async srem(key: string, member: string): Promise<void> {
    await this.r.srem(key, member);
  }
}

export class MemoryStore implements Store {
  private readonly kv = new Map<string, { v: string; exp: number | null }>();
  private readonly lists = new Map<string, string[]>();
  private readonly zsets = new Map<string, Map<string, number>>();
  private readonly sets = new Map<string, Set<string>>();
  constructor(private readonly clock: () => number = Date.now) {}

  private live(key: string): { v: string; exp: number | null } | undefined {
    const e = this.kv.get(key);
    if (e && e.exp !== null && e.exp <= this.clock()) {
      this.kv.delete(key);
      return undefined;
    }
    return e;
  }
  async get(key: string): Promise<string | null> {
    return this.live(key)?.v ?? null;
  }
  async set(key: string, value: string, opts: { px?: number; nx?: boolean } = {}): Promise<boolean> {
    if (opts.nx && this.live(key)) return false;
    this.kv.set(key, { v: value, exp: opts.px !== undefined ? this.clock() + opts.px : null });
    return true;
  }
  async del(key: string): Promise<void> {
    this.kv.delete(key);
    this.lists.delete(key);
    this.zsets.delete(key);
    this.sets.delete(key);
  }
  async incrby(key: string, by: number): Promise<number> {
    const n = Number(this.live(key)?.v ?? 0) + by;
    const exp = this.kv.get(key)?.exp ?? null;
    this.kv.set(key, { v: String(n), exp });
    return n;
  }
  async expire(key: string, seconds: number): Promise<void> {
    const e = this.live(key);
    if (e) e.exp = this.clock() + seconds * 1000;
  }
  private list(key: string): string[] {
    let l = this.lists.get(key);
    if (!l) {
      l = [];
      this.lists.set(key, l);
    }
    return l;
  }
  async rpush(key: string, ...values: string[]): Promise<number> {
    const l = this.list(key);
    l.push(...values);
    return l.length;
  }
  async lpush(key: string, ...values: string[]): Promise<number> {
    const l = this.list(key);
    for (const v of values) l.unshift(v);
    return l.length;
  }
  async lpop(key: string, count: number): Promise<string[]> {
    return this.list(key).splice(0, Math.max(0, count));
  }
  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const l = this.list(key);
    const end = stop < 0 ? l.length + stop + 1 : stop + 1;
    return l.slice(start, end);
  }
  async ltrim(key: string, start: number, stop: number): Promise<void> {
    const l = this.list(key);
    const end = stop < 0 ? l.length + stop + 1 : stop + 1;
    this.lists.set(key, l.slice(start, end));
  }
  async llen(key: string): Promise<number> {
    return this.list(key).length;
  }
  private zset(key: string): Map<string, number> {
    let z = this.zsets.get(key);
    if (!z) {
      z = new Map();
      this.zsets.set(key, z);
    }
    return z;
  }
  async zadd(key: string, score: number, member: string): Promise<void> {
    this.zset(key).set(member, score);
  }
  async zremrangebyscore(key: string, min: number, max: number): Promise<void> {
    const z = this.zset(key);
    for (const [m, s] of z) if (s >= min && s <= max) z.delete(m);
  }
  async zcard(key: string): Promise<number> {
    return this.zset(key).size;
  }
  async zrem(key: string, member: string): Promise<void> {
    this.zset(key).delete(member);
  }
  async sadd(key: string, member: string): Promise<void> {
    let s = this.sets.get(key);
    if (!s) {
      s = new Set();
      this.sets.set(key, s);
    }
    s.add(member);
  }
  async smembers(key: string): Promise<string[]> {
    return [...(this.sets.get(key) ?? [])];
  }
  async srem(key: string, member: string): Promise<void> {
    this.sets.get(key)?.delete(member);
  }
}

export async function withLock<T>(store: Store, key: string, ttlMs: number, fn: () => Promise<T>, waitMs = 3000): Promise<T> {
  const token = `${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const deadline = Date.now() + waitMs;
  for (;;) {
    if (await store.set(key, token, { px: ttlMs, nx: true })) break;
    if (Date.now() > deadline) throw new Error("the table is busy, try again in a moment");
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 60));
  }
  try {
    return await fn();
  } finally {
    if ((await store.get(key)) === token) await store.del(key);
  }
}
