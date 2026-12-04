/*
 * Where meeting rooms live.
 *
 * - Memory: one Node process holds every room (local dev, `npm start`).
 * - Redis: on Vercel, people in the same meeting can be connected to different
 *   function instances, so rooms, chat history and presence are kept in Redis
 *   and every instance sees the same state.
 *
 * update(code, fn) runs fn(room) with the room locked. fn returns
 * [save, result]: save is undefined (no change), null (delete the room) or
 * { room, ttl } (write it, expiring after ttl seconds).
 */
import crypto from 'node:crypto';
import { redisUrl } from './config.js';

const MAX_MESSAGES = 500;
const SEEN_TTL = 48 * 3600;

export function createStore() {
  const url = redisUrl();
  return url ? redisStore(url) : memoryStore();
}

/* ----------------------------------------------------------------- memory */

function memoryStore() {
  const rooms = new Map(); // code -> { json, exp }
  const seen = new Map(); // code -> Map(pid -> ts)
  const msgs = new Map(); // code -> []
  const chains = new Map();

  const drop = (code) => {
    rooms.delete(code);
    seen.delete(code);
    msgs.delete(code);
  };
  const live = (code) => {
    const r = rooms.get(code);
    if (r && r.exp < Date.now()) {
      drop(code);
      return null;
    }
    return r;
  };

  return {
    kind: 'memory',
    async get(code) {
      const r = live(code);
      return r ? JSON.parse(r.json) : null;
    },
    update(code, fn) {
      const prev = chains.get(code) || Promise.resolve();
      const run = prev.then(() => {
        const r = live(code);
        const [save, result] = fn(r ? JSON.parse(r.json) : null);
        if (save === null) drop(code);
        else if (save) rooms.set(code, { json: JSON.stringify(save.room), exp: Date.now() + save.ttl * 1000 });
        return result;
      });
      chains.set(code, run.catch(() => {}));
      return run;
    },
    async touch(code, pid, ts = Date.now()) {
      if (!seen.has(code)) seen.set(code, new Map());
      seen.get(code).set(pid, ts);
    },
    async unseen(code, pid) {
      seen.get(code)?.delete(pid);
    },
    async seen(code) {
      return Object.fromEntries(seen.get(code) || []);
    },
    async refresh() {},
    async addMessage(code, msg) {
      const l = msgs.get(code) || [];
      l.push(msg);
      if (l.length > MAX_MESSAGES) l.splice(0, l.length - MAX_MESSAGES);
      msgs.set(code, l);
    },
    async getMessages(code, n = 200) {
      return (msgs.get(code) || []).slice(-n);
    },
  };
}

/* ------------------------------------------------------------------ redis */

const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function redisStore(url) {
  let client;
  const redis = async () => {
    if (!client) {
      const { Redis } = await import('ioredis');
      client = new Redis(url, { maxRetriesPerRequest: 3, lazyConnect: false });
      client.on('error', (e) => console.warn('[redis]', e?.message || e));
    }
    return client;
  };
  const K = {
    room: (c) => `or:room:${c}`,
    lock: (c) => `or:lock:${c}`,
    seen: (c) => `or:seen:${c}`,
    msgs: (c) => `or:msgs:${c}`,
  };

  async function lock(r, code) {
    const token = crypto.randomUUID();
    for (let i = 0; i < 120; i++) {
      if (await r.set(K.lock(code), token, 'PX', 4000, 'NX')) return token;
      await sleep(25 + Math.random() * 25);
    }
    throw new Error(`room ${code} is busy`);
  }

  return {
    kind: 'redis',
    redis,
    async get(code) {
      const r = await redis();
      const json = await r.get(K.room(code));
      return json ? JSON.parse(json) : null;
    },
    async update(code, fn) {
      const r = await redis();
      const token = await lock(r, code);
      try {
        const json = await r.get(K.room(code));
        const [save, result] = fn(json ? JSON.parse(json) : null);
        if (save === null) await r.del(K.room(code), K.seen(code), K.msgs(code));
        else if (save) {
          await r
            .multi()
            .set(K.room(code), JSON.stringify(save.room), 'EX', save.ttl)
            .expire(K.seen(code), save.ttl)
            .expire(K.msgs(code), save.ttl)
            .exec();
        }
        return result;
      } finally {
        await r.eval(RELEASE, 1, K.lock(code), token).catch(() => {});
      }
    },
    async touch(code, pid, ts = Date.now()) {
      const r = await redis();
      await r.multi().hset(K.seen(code), pid, ts).expire(K.seen(code), SEEN_TTL).exec();
    },
    async unseen(code, pid) {
      const r = await redis();
      await r.hdel(K.seen(code), pid);
    },
    async seen(code) {
      const r = await redis();
      const h = await r.hgetall(K.seen(code));
      return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, Number(v)]));
    },
    // Long meetings with no changes still need their keys kept alive.
    async refresh(code, ttl) {
      const r = await redis();
      await r.multi().expire(K.room(code), ttl).expire(K.seen(code), ttl).expire(K.msgs(code), ttl).exec();
    },
    async addMessage(code, msg) {
      const r = await redis();
      await r.multi().rpush(K.msgs(code), JSON.stringify(msg)).ltrim(K.msgs(code), -MAX_MESSAGES, -1).exec();
    },
    async getMessages(code, n = 200) {
      const r = await redis();
      return (await r.lrange(K.msgs(code), -n, -1)).map((s) => JSON.parse(s));
    },
  };
}
