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
 *
 * Usage totals (no names or meeting codes, just sums) are kept for the home
 * page: addStats() adds to them, setLive() tracks meetings in progress and
 * getStats() reads both.
 *
 * A meeting's whiteboard shapes, AI-notes transcript and summary live next to
 * the room and are deleted with it.
 */
import crypto from 'node:crypto';
import { redisUrl } from './config.js';

const MAX_MESSAGES = 500;
const SEEN_TTL = 48 * 3600;
const LIVE_STALE_MS = 2 * 60_000; // no heartbeat from a meeting for this long: it's over
const STAT_FIELDS = ['meetings', 'meetingMs', 'personMs'];
export const MAX_SHAPES = 3000; // per whiteboard
const MAX_NOTES = 4000; // transcript lines per meeting
const byZ = (a, b) => a.z - b.z;

/** Sums the in-progress meetings, ignoring any that stopped sending heartbeats. */
function liveTotals(live, liveAt, now) {
  const out = { meetingsNow: 0, peopleNow: 0, liveMeetingMs: 0, livePersonMs: 0, stale: [] };
  for (const [code, v] of Object.entries(live)) {
    const { people, since, joined } = typeof v === 'string' ? JSON.parse(v) : v;
    if (now - Number(liveAt[code] || 0) > LIVE_STALE_MS || !people || !since) {
      out.stale.push(code);
      continue;
    }
    out.meetingsNow += 1;
    out.peopleNow += people;
    out.liveMeetingMs += Math.max(0, now - since);
    out.livePersonMs += Math.max(0, people * now - (joined || since * people));
  }
  return out;
}

let shared = null;
/** One store per process, so the meeting server and the stats endpoint share it. */
export function createStore() {
  const url = redisUrl();
  return (shared ||= url ? redisStore(url) : memoryStore());
}

/** Usage totals for the home page, or null when the store can't be reached. */
export async function readStats() {
  try {
    return await createStore().getStats();
  } catch (e) {
    console.warn('[stats]', e?.message || e);
    return null;
  }
}

/* ----------------------------------------------------------------- memory */

function memoryStore() {
  const rooms = new Map(); // code -> { json, exp }
  const seen = new Map(); // code -> Map(pid -> ts)
  const msgs = new Map(); // code -> []
  const chains = new Map();
  const stats = { meetings: 0, meetingMs: 0, personMs: 0, longestMs: 0 };
  const liveRooms = {}; // code -> { people, since, joined }
  const liveAt = {}; // code -> last heartbeat
  const boards = new Map(); // code -> Map(id -> shape)
  const notes = new Map(); // code -> [line]
  const summaries = new Map(); // code -> summary
  const writing = new Map(); // code -> until (a summary is being written)

  const drop = (code) => {
    rooms.delete(code);
    seen.delete(code);
    msgs.delete(code);
    boards.delete(code);
    notes.delete(code);
    summaries.delete(code);
  };
  const board = (code) => {
    if (!boards.has(code)) boards.set(code, new Map());
    return boards.get(code);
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
      if (liveRooms[code]) liveAt[code] = Date.now();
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
    async addShapes(code, shapes) {
      const b = board(code);
      if (b.size + shapes.length > MAX_SHAPES) return false;
      for (const sh of shapes) b.set(sh.id, sh);
      return true;
    },
    async delShapes(code, ids) {
      const b = boards.get(code);
      for (const id of ids) b?.delete(id);
    },
    async clearShapes(code) {
      boards.delete(code);
    },
    async getShapes(code) {
      return [...(boards.get(code)?.values() || [])].sort(byZ);
    },
    async addNote(code, line) {
      const l = notes.get(code) || [];
      l.push(line);
      if (l.length > MAX_NOTES) l.splice(0, l.length - MAX_NOTES);
      notes.set(code, l);
    },
    async getNotes(code) {
      return [...(notes.get(code) || [])];
    },
    async setSummary(code, summary) {
      summaries.set(code, summary);
    },
    async getSummary(code) {
      return summaries.get(code) || null;
    },
    async claimSummary(code, secs) {
      if ((writing.get(code) || 0) > Date.now()) return false;
      writing.set(code, Date.now() + secs * 1000);
      return true;
    },
    async releaseSummary(code) {
      writing.delete(code);
    },
    async addStats(add) {
      for (const f of STAT_FIELDS) stats[f] += Math.round(add[f] || 0);
      if (add.longestMs > stats.longestMs) stats.longestMs = Math.round(add.longestMs);
    },
    async setLive(code, info) {
      if (info?.people) {
        liveRooms[code] = info;
        liveAt[code] = Date.now();
      } else {
        delete liveRooms[code];
        delete liveAt[code];
      }
    },
    async liveCodes() {
      return Object.keys(liveRooms);
    },
    async getStats(now = Date.now()) {
      const t = liveTotals(liveRooms, liveAt, now);
      for (const c of t.stale) delete liveRooms[c];
      delete t.stale;
      return { ...stats, ...t, at: now };
    },
  };
}

/* ------------------------------------------------------------------ redis */

const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
const MAX_FIELD =
  "local c = tonumber(redis.call('hget', KEYS[1], ARGV[1]) or '0') if tonumber(ARGV[2]) > c then redis.call('hset', KEYS[1], ARGV[1], ARGV[2]) end return 1";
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
    board: (c) => `or:board:${c}`,
    notes: (c) => `or:notes:${c}`,
    summary: (c) => `or:summary:${c}`,
    writing: (c) => `or:writing:${c}`,
    stats: 'or:stats',
    live: 'or:live',
    liveAt: 'or:live-at',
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
        if (save === null) await r.del(K.room(code), K.seen(code), K.msgs(code), K.board(code), K.notes(code), K.summary(code));
        else if (save) {
          await r
            .multi()
            .set(K.room(code), JSON.stringify(save.room), 'EX', save.ttl)
            .expire(K.seen(code), save.ttl)
            .expire(K.msgs(code), save.ttl)
            .expire(K.board(code), save.ttl)
            .expire(K.notes(code), save.ttl)
            .expire(K.summary(code), save.ttl)
            .exec();
        }
        return result;
      } finally {
        await r.eval(RELEASE, 1, K.lock(code), token).catch(() => {});
      }
    },
    async touch(code, pid, ts = Date.now()) {
      const r = await redis();
      await r
        .multi()
        .hset(K.seen(code), pid, ts)
        .expire(K.seen(code), SEEN_TTL)
        .hset(K.liveAt, code, Date.now())
        .exec();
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
      await r
        .multi()
        .expire(K.room(code), ttl)
        .expire(K.seen(code), ttl)
        .expire(K.msgs(code), ttl)
        .expire(K.board(code), ttl)
        .expire(K.notes(code), ttl)
        .expire(K.summary(code), ttl)
        .exec();
    },
    async addMessage(code, msg) {
      const r = await redis();
      await r.multi().rpush(K.msgs(code), JSON.stringify(msg)).ltrim(K.msgs(code), -MAX_MESSAGES, -1).exec();
    },
    async getMessages(code, n = 200) {
      const r = await redis();
      return (await r.lrange(K.msgs(code), -n, -1)).map((s) => JSON.parse(s));
    },
    async addShapes(code, shapes) {
      const r = await redis();
      if ((await r.hlen(K.board(code))) + shapes.length > MAX_SHAPES) return false;
      const m = r.multi();
      for (const sh of shapes) m.hset(K.board(code), sh.id, JSON.stringify(sh));
      await m.expire(K.board(code), SEEN_TTL).exec();
      return true;
    },
    async delShapes(code, ids) {
      const r = await redis();
      if (ids.length) await r.hdel(K.board(code), ...ids);
    },
    async clearShapes(code) {
      const r = await redis();
      await r.del(K.board(code));
    },
    async getShapes(code) {
      const r = await redis();
      return Object.values(await r.hgetall(K.board(code)))
        .map((v) => JSON.parse(v))
        .sort(byZ);
    },
    async addNote(code, line) {
      const r = await redis();
      await r
        .multi()
        .rpush(K.notes(code), JSON.stringify(line))
        .ltrim(K.notes(code), -MAX_NOTES, -1)
        .expire(K.notes(code), SEEN_TTL)
        .exec();
    },
    async getNotes(code) {
      const r = await redis();
      return (await r.lrange(K.notes(code), 0, -1)).map((v) => JSON.parse(v));
    },
    async setSummary(code, summary) {
      const r = await redis();
      await r.set(K.summary(code), JSON.stringify(summary), 'EX', SEEN_TTL);
    },
    async getSummary(code) {
      const r = await redis();
      const v = await r.get(K.summary(code));
      return v ? JSON.parse(v) : null;
    },
    async claimSummary(code, secs) {
      const r = await redis();
      return !!(await r.set(K.writing(code), '1', 'EX', secs, 'NX'));
    },
    async releaseSummary(code) {
      const r = await redis();
      await r.del(K.writing(code));
    },
    async addStats(add) {
      const r = await redis();
      const m = r.multi();
      for (const f of STAT_FIELDS) if (add[f]) m.hincrby(K.stats, f, Math.round(add[f]));
      await m.exec();
      if (add.longestMs) await r.eval(MAX_FIELD, 1, K.stats, 'longestMs', Math.round(add.longestMs));
    },
    async setLive(code, info) {
      const r = await redis();
      if (info?.people) await r.multi().hset(K.live, code, JSON.stringify(info)).hset(K.liveAt, code, Date.now()).exec();
      else await r.multi().hdel(K.live, code).hdel(K.liveAt, code).exec();
    },
    async liveCodes() {
      const r = await redis();
      return r.hkeys(K.live);
    },
    async getStats(now = Date.now()) {
      const r = await redis();
      const [[, totals], [, live], [, liveAt]] = await r.multi().hgetall(K.stats).hgetall(K.live).hgetall(K.liveAt).exec();
      const t = liveTotals(live || {}, liveAt || {}, now);
      // Heartbeats from rooms that aren't live (someone waiting to be let in, say).
      for (const [code, at] of Object.entries(liveAt || {})) if (!live?.[code] && now - Number(at) > LIVE_STALE_MS) t.stale.push(code);
      if (t.stale.length) await r.multi().hdel(K.live, ...t.stale).hdel(K.liveAt, ...t.stale).exec().catch(() => {});
      delete t.stale;
      const n = (k) => Number(totals?.[k] || 0);
      return { meetings: n('meetings'), meetingMs: n('meetingMs'), personMs: n('personMs'), longestMs: n('longestMs'), ...t, at: now };
    },
  };
}
