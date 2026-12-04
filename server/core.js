/*
 * Openroom signaling.
 *
 * Media flows peer-to-peer over WebRTC; this only relays signaling, chat,
 * reactions and room state. Meetings have no time limit: a room lives for as
 * long as anyone is in it.
 *
 * Each person in a meeting has a participant id (pid) that outlives any single
 * connection. On Vercel a WebSocket is closed after a few minutes, so the client
 * opens a new one and "resumes" with its pid and secret key; nobody else in the
 * call notices. Every socket of a participant is in the Socket.IO room `p:<pid>`,
 * and participants of a meeting are in `r:<code>`.
 *
 * Every event sent to clients is wrapped as 'm' { i, e, d } so the client can
 * drop duplicates while two of its sockets overlap.
 */
import { Server } from 'socket.io';
import crypto from 'node:crypto';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { createStore } from './store.js';
import { cleanLive, cleanShapes } from './board.js';
import { isPro, proUntil } from './pro.js';

// Exactly the Vercel Function's route (api/socket.js), with no trailing slash:
// Vercel serves a function only at its own path, not paths below it.
export const SOCKET_PATH = '/api/socket';

const ROOM_TTL = 48 * 3600; // seconds; refreshed while the meeting is in use
const EMPTY_TTL = 5 * 60; // keep an empty room's settings briefly so people can rejoin
const STALE_MS = 60_000; // no heartbeat for this long: the person is gone
const GONE_MS = 15_000; // a closed tab disappears after about this long
const CODE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REACTIONS = ['💖', '👍', '🎉', '👏', '😂', '😮', '😢', '🤔', '👎'];
const SETTING_KEYS = ['quickAccess', 'chat', 'screenshare', 'reactions', 'mic', 'video', 'whiteboard', 'notes'];
const AVATAR_RE = /^https:\/\/(img\.clerk\.com|images\.clerk\.dev|lh3\.googleusercontent\.com)\/[^\s"'<>]{1,600}$/;

const rid = (n = 12) => crypto.randomBytes(n).toString('base64url');
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const cleanAvatar = (v) => (typeof v === 'string' && AVATAR_RE.test(v) ? v : '');
const R = (code) => `r:${code}`;
const P = (pid) => `p:${pid}`;

/* ------------------------------------------------------------------- auth */

let clerk = null;
const userCache = new Map(); // userId -> { at, profile }

async function verifyUser(token) {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!token || typeof token !== 'string') return null;
  const { data, errors } = await verifyToken(token, { secretKey });
  if (errors || !data?.sub) return null;
  const hit = userCache.get(data.sub);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.profile;
  clerk ||= createClerkClient({ secretKey });
  const u = await clerk.users.getUser(data.sub);
  const email = u.emailAddresses?.find((e) => e.id === u.primaryEmailAddressId)?.emailAddress || '';
  const profile = {
    userId: u.id,
    name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username || email.split('@')[0] || 'User',
    avatar: u.hasImage ? u.imageUrl : '',
    proUntil: proUntil(u.publicMetadata),
  };
  userCache.set(u.id, { at: Date.now(), profile });
  return profile;
}

/* ------------------------------------------------------------ room logic */
// Pure functions over a plain room object. Side effects (emits, joining
// Socket.IO rooms) are collected in `fx` and run after the room is saved.

const newRoom = (code) => ({
  code,
  participants: {},
  waiting: {},
  admitted: [],
  hostId: null,
  hostClientId: null,
  settings: { quickAccess: true, chat: true, screenshare: true, reactions: true, mic: true, video: true, whiteboard: true, notes: true },
  board: { open: false },
  notes: { on: false },
  createdAt: Date.now(),
});
/** Hosts can do anything; others only what the host allows (new settings default to allowed). */
const allowed = (room, pid, key) => room.hostId === pid || room.settings[key] !== false;
const isEmpty = (room) => !Object.keys(room.participants).length && !Object.keys(room.waiting).length;

function publicInfo(p) {
  const { id, name, avatar, audio, video, hand, handAt, presenting, sharingAudio, cc, rec, joinedAt } = p;
  return { id, name, avatar, audio, video, hand, handAt, presenting, sharingAudio, cc, rec: !!rec, joinedAt, pro: isPro(p) };
}
const waitingList = (room) => Object.values(room.waiting).map(({ id, name, avatar, at }) => ({ id, name, avatar, at }));

function snapshot(room, self) {
  return {
    self: publicInfo(self),
    peers: Object.values(room.participants).filter((p) => p.id !== self.id).map(publicInfo),
    hostId: room.hostId,
    settings: room.settings,
    board: room.board || { open: false },
    notes: room.notes || { on: false },
    waiting: room.hostId === self.id ? waitingList(room) : [],
    createdAt: room.createdAt,
  };
}

function sendWaiting(room, fx) {
  if (room.hostId) fx.push(['emit', P(room.hostId), 'lobby:update', waitingList(room)]);
}

function addParticipant(room, info, fx) {
  const wasHost = room.hostClientId === info.clientId;
  // A tab that rejoins from scratch gets a new pid: drop its old entry first.
  for (const p of Object.values(room.participants)) {
    if (p.clientId === info.clientId && p.id !== info.id) removeParticipant(room, p.id, fx, { rejoin: true });
  }
  room.liveSince ||= Date.now(); // the meeting starts when the first person is in
  const self = {
    id: info.id,
    key: info.key,
    clientId: info.clientId,
    userId: info.userId || '',
    name: info.name,
    avatar: info.avatar || '',
    audio: !!info.audio,
    video: !!info.video,
    hand: false,
    handAt: 0,
    presenting: false,
    sharingAudio: false,
    cc: false,
    joinedAt: Date.now(),
    proUntil: info.proUntil || 0, // see pro.js
  };
  if (!room.hostId) {
    room.hostId = info.id;
    room.hostClientId = info.clientId;
  } else if (wasHost) {
    room.hostId = info.id; // host came back
    fx.push(['emit', R(room.code), 'host:changed', { hostId: info.id }]);
  }
  if (!room.admitted.includes(info.clientId)) room.admitted.push(info.clientId);
  room.participants[info.id] = self;
  fx.push(['join', info.id, room.code]);
  fx.push(['emitExcept', R(room.code), P(info.id), 'peer:joined', publicInfo(self)]);
  return { status: 'joined', ...snapshot(room, self) };
}

/*
 * Usage totals for the home page: anonymous sums only (how many meetings,
 * how long they ran, how long people spent in them). No names or codes.
 */
const MIN_MEETING_MS = 60_000; // shorter than this isn't counted as a meeting

function endMeeting(room, fx, at = Date.now()) {
  if (!room.liveSince) return;
  const ms = Math.max(0, at - room.liveSince);
  room.liveSince = null;
  fx.push(['stat', ms >= MIN_MEETING_MS ? { meetings: 1, meetingMs: ms, longestMs: ms } : { meetingMs: ms }]);
}

function removeParticipant(room, id, fx, { at = Date.now(), rejoin = false } = {}) {
  const gone = room.participants[id];
  if (!gone) return;
  delete room.participants[id];
  fx.push(['stat', { personMs: Math.max(0, at - gone.joinedAt) }]);
  fx.push(['emit', R(room.code), 'peer:left', { id }]);
  fx.push(['leave', id, room.code]);
  fx.push(['unseen', id]);

  if (room.hostId === id) {
    const next = Object.values(room.participants)[0];
    room.hostId = next?.id ?? null;
    room.hostClientId = next?.clientId ?? room.hostClientId;
    if (next) {
      fx.push(['emit', R(room.code), 'host:changed', { hostId: next.id }]);
      sendWaiting(room, fx);
    }
  }
  // Nobody left to let people in: admit everyone who's waiting.
  if (!Object.keys(room.participants).length) {
    for (const w of Object.keys(room.waiting)) admit(room, w, fx);
  }
  if (!rejoin && !Object.keys(room.participants).length) endMeeting(room, fx, at);
}

function admit(room, id, fx) {
  const w = room.waiting[id];
  if (!w) return;
  delete room.waiting[id];
  fx.push(['admitted', id, addParticipant(room, w, fx)]);
}

function pruneStale(room, seen, fx) {
  const cutoff = Date.now() - STALE_MS;
  for (const [id, w] of Object.entries(room.waiting)) {
    if ((seen[id] || w.at) < cutoff) {
      delete room.waiting[id];
      fx.push(['unseen', id]);
      sendWaiting(room, fx);
    }
  }
  for (const [id, p] of Object.entries(room.participants)) {
    // They were last heard from at seen[id]: count their time up to then.
    if ((seen[id] || p.joinedAt) < cutoff) removeParticipant(room, id, fx, { at: Math.max(seen[id] || 0, p.joinedAt) });
  }
}

/* ---------------------------------------------------------------- server */

export async function attachSignaling(httpServer, { rotateAfter = 0 } = {}) {
  const io = new Server(httpServer, {
    path: SOCKET_PATH,
    addTrailingSlash: false,
    pingInterval: 20000,
    pingTimeout: 30000,
    maxHttpBufferSize: 1e6,
    cors: { origin: true },
  });
  const store = createStore();
  if (store.kind === 'redis') {
    const { createAdapter } = await import('@socket.io/redis-adapter');
    const pub = await store.redis();
    const sub = pub.duplicate();
    sub.on('error', (e) => console.warn('[redis sub]', e?.message || e));
    io.adapter(createAdapter(pub, sub));
  } else if (process.env.VERCEL) {
    console.warn('[openroom] No REDIS_URL: rooms are kept in memory, so people on different instances will not see each other.');
  }

  const env = (e, d) => ({ i: rid(9), e, d });

  async function runFx(fx, code) {
    for (const f of fx) {
      const [type, a, b, c, d] = f;
      if (type === 'emit') io.to(a).emit('m', env(b, c));
      else if (type === 'emitExcept') io.to(a).except(b).emit('m', env(c, d));
      else if (type === 'join') io.in(P(a)).socketsJoin(R(b));
      else if (type === 'leave') io.in(P(a)).socketsLeave(R(b));
      else if (type === 'unseen') await store.unseen(code, a).catch(() => {});
      else if (type === 'stat') await store.addStats(a).catch((e) => console.warn('[stats]', e?.message || e));
      else if (type === 'live') await store.setLive(code, a).catch(() => {});
      else if (type === 'admitted') {
        b.messages = await store.getMessages(code).catch(() => []);
        io.to(P(a)).emit('m', env('lobby:admitted', b));
      }
    }
  }

  /** Lock the room, drop people who have gone quiet, apply fn, save, run effects. */
  async function withRoom(code, fn, { create = false } = {}) {
    const seen = await store.seen(code);
    const fx = [];
    const result = await store.update(code, (room) => {
      if (!room && !create) return [undefined, fn(null, fx)];
      const fresh = !room;
      room ||= newRoom(code);
      const before = fresh ? '' : JSON.stringify(room);
      const liveKey = (r, gone) => {
        const ps = gone ? [] : Object.values(r.participants);
        return { people: ps.length, since: (!gone && r.liveSince) || 0, joined: ps.reduce((t, p) => t + p.joinedAt, 0) };
      };
      const was = JSON.stringify(liveKey(room));
      pruneStale(room, seen, fx);
      const out = fn(room, fx);
      // Keep the list of meetings in progress current (for the live totals).
      const deleted = fx.some((f) => f[0] === 'delete');
      const now = liveKey(room, deleted);
      if (JSON.stringify(now) !== was) fx.push(['live', now]);
      if (deleted) return [null, out];
      const after = JSON.stringify(room);
      return [after === before ? undefined : { room, ttl: isEmpty(room) ? EMPTY_TTL : ROOM_TTL }, out];
    });
    await runFx(fx, code);
    return result;
  }

  // Sweep rooms this instance has people in, so someone whose tab vanished
  // is removed even when nothing else happens in the meeting.
  const sweep = setInterval(async () => {
    const codes = new Set();
    for (const s of io.of('/').sockets.values()) if (s.data.code) codes.add(s.data.code);
    // Also meetings whose last tab vanished, which no instance has a socket for.
    for (const code of await store.liveCodes().catch(() => [])) codes.add(code);
    for (const code of codes) {
      try {
        const seen = await store.seen(code);
        const times = Object.values(seen);
        if (!times.length || times.some((ts) => ts < Date.now() - STALE_MS)) await withRoom(code, () => null);
      } catch (e) {
        console.warn('[sweep]', e?.message || e);
      }
    }
  }, 30_000);
  sweep.unref?.();

  io.on('connection', (socket) => {
    socket.emit('hello', { rotateAfter });
    const me = () => socket.data; // { code, pid, key, role, hb }

    async function leaveCurrent() {
      const { code, pid } = me();
      if (!pid) return;
      socket.data = {};
      socket.leave(P(pid));
      socket.leave(R(code));
      await withRoom(code, (room, fx) => {
        if (!room) return;
        if (room.waiting[pid]) {
          delete room.waiting[pid];
          sendWaiting(room, fx);
        } else removeParticipant(room, pid, fx);
        fx.push(['unseen', pid]);
      });
    }

    /** True if this socket belongs to someone in the meeting (they may have been admitted elsewhere). */
    async function inMeeting() {
      const d = me();
      if (!d.pid) return false;
      if (d.role === 'participant') return true;
      const room = await store.get(d.code);
      if (!room?.participants[d.pid]) return false;
      d.role = 'participant';
      socket.join(R(d.code));
      return true;
    }

    // Runs a host-only change.
    const asHost = (fn) => async (...args) => {
      const { code, pid } = me();
      if (!pid) return;
      await withRoom(code, (room, fx) => {
        if (!room || room.hostId !== pid) return;
        fn(room, fx, ...args);
      }).catch((e) => console.warn('[host]', e?.message || e));
    };

    socket.on('room:peek', async (rawCode, cb) => {
      if (typeof cb !== 'function') return;
      const code = clean(rawCode, 40).toLowerCase();
      try {
        const [room, seen] = await Promise.all([store.get(code), store.seen(code)]);
        const cutoff = Date.now() - STALE_MS;
        const people = room ? Object.values(room.participants).filter((p) => (seen[p.id] || p.joinedAt) >= cutoff) : [];
        cb({
          count: people.length,
          names: people.slice(0, 4).map((p) => p.name),
          avatars: people.slice(0, 4).map((p) => p.avatar || ''),
          quickAccess: room ? room.settings.quickAccess : true,
        });
      } catch (e) {
        console.warn('[peek]', e?.message || e);
      }
    });

    socket.on('room:join', async (payload, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      const code = clean(payload?.code, 40).toLowerCase();
      if (!CODE_RE.test(code)) return reply({ error: 'Invalid meeting code' });

      let profile = null;
      if (process.env.CLERK_SECRET_KEY && payload?.token) {
        try {
          profile = await verifyUser(payload?.token);
        } catch (e) {
          console.warn('[auth] verification failed:', e?.message || e);
        }
      }

      try {
        await leaveCurrent();
        const pid = rid();
        const key = rid(18);
        const info = {
          id: pid,
          key,
          clientId: clean(payload?.clientId, 80) || pid,
          name: profile ? clean(profile.name, 60) : clean(payload?.name, 60) || 'Guest',
          avatar: profile ? profile.avatar : cleanAvatar(payload?.avatar),
          userId: profile?.userId || '',
          proUntil: profile?.proUntil || 0,
          audio: !!payload?.audio,
          video: !!payload?.video,
          at: Date.now(),
        };
        socket.join(P(pid));
        await store.touch(code, pid);

        const res = await withRoom(
          code,
          (room, fx) => {
            const mustKnock =
              !room.settings.quickAccess &&
              Object.keys(room.participants).length > 0 &&
              info.clientId !== room.hostClientId &&
              !(payload?.rejoin && room.admitted.includes(info.clientId));
            if (mustKnock) {
              room.waiting[pid] = info;
              sendWaiting(room, fx);
              return { status: 'waiting', pid, key };
            }
            return addParticipant(room, info, fx);
          },
          { create: true },
        );

        socket.data = { code, pid, key, role: res.status === 'joined' ? 'participant' : 'waiting', hb: 0 };
        if (res.status === 'joined') {
          socket.join(R(code));
          res.messages = await store.getMessages(code);
          res.key = key;
        }
        reply(res);
      } catch (e) {
        console.warn('[join]', e?.message || e);
        reply({ error: "Couldn't join the meeting. Please try again." });
      }
    });

    // A new connection taking over for the same person (see top of file).
    socket.on('room:resume', async (s, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      const code = clean(s?.code, 40).toLowerCase();
      const pid = clean(s?.pid, 40);
      const key = clean(s?.key, 40);
      if (!CODE_RE.test(code) || !pid || !key) return reply({ status: 'gone' });
      try {
        const room = await store.get(code);
        const p = room?.participants[pid];
        const w = room?.waiting[pid];
        if ((p && p.key === key) || (w && w.key === key)) await store.touch(code, pid);
        const res = await withRoom(code, (r) => {
          const pp = r?.participants[pid];
          if (pp && pp.key === key) return { status: 'resumed', ...snapshot(r, pp) };
          const ww = r?.waiting[pid];
          if (ww && ww.key === key) return { status: 'waiting' };
          return { status: 'gone' };
        });
        if (res.status === 'gone') return reply(res);
        socket.data = { code, pid, key, role: res.status === 'resumed' ? 'participant' : 'waiting', hb: 0 };
        socket.join(P(pid));
        if (res.status === 'resumed') {
          socket.join(R(code));
          res.messages = await store.getMessages(code, 50);
        }
        reply(res);
      } catch (e) {
        console.warn('[resume]', e?.message || e);
        reply({ status: 'error' });
      }
    });

    socket.on('room:leave', () => leaveCurrent().catch((e) => console.warn('[leave]', e?.message || e)));

    socket.on('hb', () => {
      const d = me();
      if (!d.pid) return;
      store.touch(d.code, d.pid).catch(() => {});
      if (++d.hb % 60 === 0) store.refresh(d.code, ROOM_TTL).catch(() => {});
    });

    socket.on('disconnect', (reason) => {
      const { code, pid } = me();
      // A closed tab or lost network: let the person go after a short grace
      // period unless a new connection resumes for them. Client-side closes
      // (switching to a fresh connection, leaving) need nothing here.
      if (!pid || reason === 'client namespace disconnect' || reason === 'server namespace disconnect') return;
      store.touch(code, pid, Date.now() - STALE_MS + GONE_MS).catch(() => {});
    });

    socket.on('signal', async (msg) => {
      if (!msg || typeof msg.to !== 'string' || msg.to.length > 40) return;
      if (!(await inMeeting())) return;
      io.to(P(msg.to)).emit('m', env('signal', { from: me().pid, data: msg.data }));
    });

    socket.on('state', async (patch) => {
      const { code, pid } = me();
      if (!pid || !patch || typeof patch !== 'object') return;
      await withRoom(code, (room, fx) => {
        const p = room?.participants[pid];
        if (!p) return;
        const out = {};
        for (const k of ['audio', 'video', 'hand', 'presenting', 'sharingAudio', 'cc', 'rec']) {
          if (k in patch) out[k] = p[k] = !!patch[k];
        }
        if ('name' in patch && !p.userId) out.name = p.name = clean(patch.name, 60) || p.name;
        if (out.hand) out.handAt = p.handAt = Date.now();
        fx.push(['emit', R(code), 'peer:state', { id: pid, patch: out }]);
      }).catch((e) => console.warn('[state]', e?.message || e));
    });

    socket.on('chat', async (text) => {
      const { code, pid } = me();
      const body = clean(text, 2000);
      if (!pid || !body) return;
      const room = await store.get(code);
      const p = room?.participants[pid];
      if (!p || (!room.settings.chat && room.hostId !== pid)) return;
      const msg = { id: crypto.randomUUID(), from: pid, name: p.name, text: body, ts: Date.now() };
      await store.addMessage(code, msg);
      io.to(R(code)).emit('m', env('chat', msg));
    });

    socket.on('reaction', async (emoji) => {
      const { code, pid } = me();
      if (!pid || !REACTIONS.includes(emoji)) return;
      const room = await store.get(code);
      const p = room?.participants[pid];
      if (!p || (!room.settings.reactions && room.hostId !== pid)) return;
      io.to(R(code)).emit('m', env('reaction', { id: crypto.randomUUID(), from: pid, name: p.name, emoji }));
    });

    socket.on('caption', async (c) => {
      if (!c || !(await inMeeting())) return;
      const { code, pid } = me();
      io.to(R(code)).except(P(pid)).emit('m', env('caption', { from: pid, text: clean(c.text, 500), final: !!c.final }));
    });

    /* ---- whiteboard ----
     * A Pro member opens it for the whole meeting; then everyone the host
     * allows can draw. Finished shapes are stored with the room; strokes in
     * progress are only relayed, so others watch them being drawn. */

    const warn = (tag) => (e) => console.warn(`[${tag}]`, e?.message || e);
    /** The room and this person, if they're in it. */
    async function mine() {
      const { code, pid } = me();
      if (!pid) return {};
      const room = await store.get(code);
      return { code, pid, room, p: room?.participants[pid] };
    }

    socket.on('wb:open', async (_, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      const { code, pid } = me();
      if (!pid) return reply({ error: 'gone' });
      await withRoom(code, (room, fx) => {
        const p = room?.participants[pid];
        if (!p) return reply({ error: 'gone' });
        if (!isPro(p)) return reply({ error: 'pro' });
        if (!allowed(room, pid, 'whiteboard')) return reply({ error: 'off' });
        if (!room.board?.open) {
          room.board = { open: true, by: pid, name: p.name, at: Date.now() };
          fx.push(['emit', R(code), 'board', room.board]);
        }
        reply({ ok: true });
      }).catch(warn('board'));
    });

    socket.on('wb:close', async () => {
      const { code, pid } = me();
      if (!pid) return;
      await withRoom(code, (room, fx) => {
        const p = room?.participants[pid];
        if (!p || !room.board?.open || (room.hostId !== pid && room.board.by !== pid)) return;
        room.board = { open: false, name: p.name };
        fx.push(['emit', R(code), 'board', room.board]);
      }).catch(warn('board'));
    });

    socket.on('wb:get', async (_, cb) => {
      if (typeof cb !== 'function') return;
      if (!(await inMeeting())) return cb({ shapes: [] });
      cb({ shapes: await store.getShapes(me().code).catch(() => []) });
    });

    socket.on('wb:add', async (raw, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      const { code, pid, room, p } = await mine().catch(() => ({}));
      if (!p || !room.board?.open || !allowed(room, pid, 'whiteboard')) return reply({ error: 'off' });
      const shapes = cleanShapes(raw, pid);
      if (!shapes.length) return reply({ ok: true });
      if (!(await store.addShapes(code, shapes))) return reply({ error: 'full' });
      io.to(R(code)).except(P(pid)).emit('m', env('wb:add', shapes));
      reply({ ok: true });
    });

    socket.on('wb:del', async (ids) => {
      const { code, pid, room, p } = await mine().catch(() => ({}));
      if (!p || !room.board?.open || !allowed(room, pid, 'whiteboard') || !Array.isArray(ids)) return;
      const list = ids.filter((id) => typeof id === 'string' && id.length <= 24).slice(0, 1000);
      if (!list.length) return;
      await store.delShapes(code, list);
      io.to(R(code)).except(P(pid)).emit('m', env('wb:del', list));
    });

    socket.on('wb:clear', async () => {
      const { code, pid, room, p } = await mine().catch(() => ({}));
      if (!p || !room.board?.open || (room.hostId !== pid && room.board.by !== pid)) return;
      await store.clearShapes(code);
      io.to(R(code)).emit('m', env('wb:clear', { name: p.name, from: pid }));
    });

    // Strokes in progress and pointers: relayed, never stored, and fine to drop.
    socket.on('wb:live', async (raw) => {
      if (!(await inMeeting())) return;
      const msg = cleanLive(raw);
      if (!msg) return;
      const { code, pid } = me();
      io.to(R(code)).except(P(pid)).volatile.emit('m', env('wb:live', { ...msg, from: pid }));
    });

    /* ---- AI notes ----
     * A Pro member turns them on. Each browser then transcribes its own
     * speaker and sends finished sentences here; a summary is written from the
     * whole transcript on request (see notes.js). */

    socket.on('notes:set', async (on, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      const { code, pid } = me();
      if (!pid) return reply({ error: 'gone' });
      await withRoom(code, (room, fx) => {
        const p = room?.participants[pid];
        if (!p) return reply({ error: 'gone' });
        if (!allowed(room, pid, 'notes')) return reply({ error: 'off' });
        if (on && !isPro(p)) return reply({ error: 'pro' });
        if (!!room.notes?.on !== !!on) {
          room.notes = on ? { on: true, by: pid, name: p.name, since: Date.now() } : { on: false, name: p.name };
          fx.push(['emit', R(code), 'notes', room.notes]);
        }
        reply({ ok: true });
      }).catch(warn('notes'));
    });

    socket.on('notes:line', async (text) => {
      const { code, pid, room, p } = await mine().catch(() => ({}));
      const body = clean(text, 1000);
      if (!p || !room.notes?.on || !body) return;
      const line = { id: rid(9), from: pid, name: p.name, text: body, ts: Date.now() };
      await store.addNote(code, line).catch(warn('notes'));
      io.to(R(code)).emit('m', env('notes:line', line));
    });

    socket.on('notes:get', async (_, cb) => {
      if (typeof cb !== 'function') return;
      if (!(await inMeeting())) return cb({ lines: [], summary: null });
      const { code } = me();
      const [lines, summary] = await Promise.all([store.getNotes(code).catch(() => []), store.getSummary(code).catch(() => null)]);
      cb({ lines, summary });
    });

    // Someone's browser just had a summary written (over HTTP): show it to everyone.
    socket.on('notes:summary', async () => {
      if (!(await inMeeting())) return;
      const { code } = me();
      const summary = await store.getSummary(code).catch(() => null);
      if (summary) io.to(R(code)).emit('m', env('notes:summary', summary));
    });

    /* ---- host controls ---- */

    socket.on(
      'host:admit',
      asHost((room, fx, { id, allow } = {}) => {
        if (!room.waiting[id]) return;
        if (allow) admit(room, id, fx);
        else {
          delete room.waiting[id];
          fx.push(['emit', P(id), 'lobby:denied']);
          fx.push(['unseen', id]);
        }
        sendWaiting(room, fx);
      }),
    );

    socket.on(
      'host:settings',
      asHost((room, fx, patch) => {
        if (!patch || typeof patch !== 'object') return;
        for (const k of SETTING_KEYS) if (k in patch) room.settings[k] = !!patch[k];
        fx.push(['emit', R(room.code), 'settings', room.settings]);
        if (room.settings.quickAccess) {
          for (const w of Object.keys(room.waiting)) admit(room, w, fx);
          sendWaiting(room, fx);
        }
      }),
    );

    socket.on(
      'host:mute',
      asHost((room, fx, id) => {
        if (room.participants[id]) fx.push(['emit', P(id), 'force:mute', { by: room.participants[room.hostId].name }]);
      }),
    );

    socket.on(
      'host:remove',
      asHost((room, fx, id) => {
        const p = room.participants[id];
        if (!p || id === room.hostId) return;
        room.admitted = room.admitted.filter((c) => c !== p.clientId);
        fx.push(['emit', P(id), 'removed']);
        removeParticipant(room, id, fx);
      }),
    );

    socket.on(
      'host:transfer',
      asHost((room, fx, id) => {
        const p = room.participants[id];
        if (!p) return;
        room.hostId = p.id;
        room.hostClientId = p.clientId;
        fx.push(['emit', R(room.code), 'host:changed', { hostId: p.id }]);
        sendWaiting(room, fx);
      }),
    );

    socket.on(
      'host:lower-hands',
      asHost((room, fx) => {
        for (const p of Object.values(room.participants)) {
          if (!p.hand) continue;
          p.hand = false;
          fx.push(['emit', R(room.code), 'peer:state', { id: p.id, patch: { hand: false } }]);
        }
      }),
    );

    socket.on(
      'host:end',
      asHost((room, fx) => {
        fx.push(['emit', R(room.code), 'ended']);
        const now = Date.now();
        for (const p of Object.values(room.participants)) fx.push(['stat', { personMs: Math.max(0, now - p.joinedAt) }]);
        endMeeting(room, fx, now);
        for (const w of Object.keys(room.waiting)) fx.push(['emit', P(w), 'lobby:denied']);
        for (const id of Object.keys(room.participants)) fx.push(['leave', id, room.code]);
        fx.push(['delete']);
      }),
    );
  });

  return io;
}
