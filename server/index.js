// Openroom signaling server.
// Media flows peer-to-peer over WebRTC; this server only relays signaling,
// chat, reactions and room state. There are no time limits on meetings:
// a room lives for as long as anyone is in it.
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClerkClient, verifyToken } from '@clerk/backend';

// Load .env.local / .env if present (never overrides real environment variables).
for (const f of ['.env.local', '.env']) {
  try {
    process.loadEnvFile?.(f);
  } catch {
    /* file not present */
  }
}

const PORT = Number(process.env.PORT) || 3001;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');
const EMPTY_ROOM_TTL = 5 * 60 * 1000; // keep an empty room's settings briefly so people can rejoin
const MAX_MESSAGES = 500;
const CODE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REACTIONS = ['💖', '👍', '🎉', '👏', '😂', '😮', '😢', '🤔', '👎'];
const SETTING_KEYS = ['quickAccess', 'chat', 'screenshare', 'reactions', 'mic', 'video'];

/* ------------------------------------------------------------------- auth */
// With CLERK_SECRET_KEY set, every participant must be signed in: the server
// verifies their Clerk session token and takes name + photo from Clerk itself.
const CLERK_SECRET_KEY = process.env.CLERK_SECRET_KEY || '';
const AUTH_REQUIRED = !!CLERK_SECRET_KEY;
const clerk = AUTH_REQUIRED ? createClerkClient({ secretKey: CLERK_SECRET_KEY }) : null;
const userCache = new Map(); // userId -> { at, profile }

async function verifyUser(token) {
  if (!token || typeof token !== 'string') return null;
  const { data, errors } = await verifyToken(token, { secretKey: CLERK_SECRET_KEY });
  if (errors || !data?.sub) return null;
  const hit = userCache.get(data.sub);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.profile;
  const u = await clerk.users.getUser(data.sub);
  const email = u.emailAddresses?.find((e) => e.id === u.primaryEmailAddressId)?.emailAddress || '';
  const profile = {
    userId: u.id,
    name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username || email.split('@')[0] || 'User',
    avatar: u.hasImage ? u.imageUrl : '',
  };
  userCache.set(u.id, { at: Date.now(), profile });
  return profile;
}

const app = express();
const server = createServer(app);
const io = new Server(server, {
  // Generous heartbeat so background tabs and flaky networks don't get dropped.
  pingInterval: 20000,
  pingTimeout: 60000,
  maxHttpBufferSize: 1e6,
  cors: { origin: true },
});

function iceServers() {
  const stun = (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const list = [{ urls: stun }];
  if (process.env.TURN_URLS) {
    list.push({
      urls: process.env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  return list;
}

// Let a separately hosted site (e.g. Vercel) call the API.
app.use('/api', (req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET');
  next();
});

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.size, authRequired: AUTH_REQUIRED }));
app.get('/api/ice', (_req, res) => res.json({ iceServers: iceServers() }));

// Serve the built client in production.
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(DIST, 'index.html'));
  });
}

/* ------------------------------------------------------------------ rooms */

const rooms = new Map();

function getRoom(code) {
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      participants: new Map(), // socketId -> participant
      waiting: new Map(), // socketId -> { id, name, clientId, audio, video }
      admitted: new Set(), // clientIds allowed back in without knocking
      hostId: null,
      hostClientId: null,
      settings: { quickAccess: true, chat: true, screenshare: true, reactions: true, mic: true, video: true },
      messages: [],
      createdAt: Date.now(),
      deleteTimer: null,
    };
    rooms.set(code, room);
  }
  clearTimeout(room.deleteTimer);
  room.deleteTimer = null;
  return room;
}

// Only https image URLs from the auth provider are passed along as profile photos.
const AVATAR_RE = /^https:\/\/(img\.clerk\.com|images\.clerk\.dev|lh3\.googleusercontent\.com)\/[^\s"'<>]{1,600}$/;
const cleanAvatar = (v) => (typeof v === 'string' && AVATAR_RE.test(v) ? v : '');

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function publicInfo(p) {
  const { id, name, avatar, audio, video, hand, handAt, presenting, cc, joinedAt } = p;
  return { id, name, avatar, audio, video, hand, handAt, presenting, cc, joinedAt };
}

function waitingList(room) {
  return [...room.waiting.values()].map(({ id, name, avatar, at }) => ({ id, name, avatar, at }));
}

function sendWaiting(room) {
  if (room.hostId) io.to(room.hostId).emit('lobby:update', waitingList(room));
}

function joinPayload(room, self) {
  return {
    status: 'joined',
    self: publicInfo(self),
    peers: [...room.participants.values()].filter((p) => p.id !== self.id).map(publicInfo),
    hostId: room.hostId,
    settings: room.settings,
    messages: room.messages.slice(-200),
    waiting: room.hostId === self.id ? waitingList(room) : [],
    createdAt: room.createdAt,
  };
}

function addParticipant(socket, room, info) {
  const wasHost = room.hostClientId === info.clientId;
  // A tab that reconnects gets a new socket id: drop its stale entry first.
  for (const [id, p] of room.participants) {
    if (p.clientId === info.clientId && id !== socket.id) {
      removeParticipant(room, id);
      io.sockets.sockets.get(id)?.leave(room.code);
    }
  }
  const self = {
    id: socket.id,
    clientId: info.clientId,
    name: info.name,
    avatar: info.avatar || '',
    audio: !!info.audio,
    video: !!info.video,
    hand: false,
    handAt: 0,
    presenting: false,
    cc: false,
    joinedAt: Date.now(),
  };
  if (!room.hostId) {
    room.hostId = socket.id;
    room.hostClientId = info.clientId;
  } else if (wasHost) {
    room.hostClientId = info.clientId;
    room.hostId = socket.id; // host came back
    io.to(room.code).emit('host:changed', { hostId: socket.id });
  }
  room.admitted.add(info.clientId);
  room.participants.set(socket.id, self);
  socket.join(room.code);
  socket.data.code = room.code;
  socket.data.waiting = false;
  socket.to(room.code).emit('peer:joined', publicInfo(self));
  return joinPayload(room, self);
}

function removeParticipant(room, id) {
  const p = room.participants.get(id);
  if (!p) return;
  room.participants.delete(id);
  io.to(room.code).emit('peer:left', { id });

  if (room.hostId === id) {
    const next = room.participants.values().next().value;
    room.hostId = next?.id ?? null;
    room.hostClientId = next?.clientId ?? room.hostClientId;
    if (next) {
      io.to(room.code).emit('host:changed', { hostId: next.id });
      sendWaiting(room);
    }
  }

  if (room.participants.size === 0) {
    // Nobody left to admit people: let anyone waiting straight in.
    for (const w of [...room.waiting.values()]) admit(room, w.id);
    if (room.participants.size === 0) scheduleDelete(room);
  }
}

function scheduleDelete(room) {
  clearTimeout(room.deleteTimer);
  room.deleteTimer = setTimeout(() => {
    if (room.participants.size === 0 && room.waiting.size === 0) rooms.delete(room.code);
  }, EMPTY_ROOM_TTL);
}

function admit(room, waitingId) {
  const w = room.waiting.get(waitingId);
  if (!w) return;
  room.waiting.delete(waitingId);
  const s = io.sockets.sockets.get(waitingId);
  if (!s) return;
  const payload = addParticipant(s, room, w);
  s.emit('lobby:admitted', payload);
}

function leave(socket) {
  const code = socket.data.code;
  if (!code) return;
  const room = rooms.get(code);
  socket.leave(code);
  socket.data.code = null;
  if (!room) return;
  if (room.waiting.delete(socket.id)) {
    sendWaiting(room);
    if (room.participants.size === 0 && room.waiting.size === 0) scheduleDelete(room);
  } else {
    removeParticipant(room, socket.id);
  }
}

/* --------------------------------------------------------------- sockets */

io.on('connection', (socket) => {
  const roomOf = () => (socket.data.code ? rooms.get(socket.data.code) : null);
  const meIn = (room) => room?.participants.get(socket.id);
  const isHost = (room) => room && room.hostId === socket.id;

  socket.on('room:peek', (rawCode, cb) => {
    if (typeof cb !== 'function') return;
    const code = clean(rawCode, 40).toLowerCase();
    const room = rooms.get(code);
    const people = room ? [...room.participants.values()] : [];
    cb({
      count: people.length,
      names: people.slice(0, 4).map((p) => p.name),
      avatars: people.slice(0, 4).map((p) => p.avatar || ''),
      quickAccess: room ? room.settings.quickAccess : true,
    });
  });

  socket.on('room:join', async (payload, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const code = clean(payload?.code, 40).toLowerCase();
    if (!CODE_RE.test(code)) return reply({ error: 'Invalid meeting code' });

    let profile = null;
    if (AUTH_REQUIRED) {
      try {
        profile = await verifyUser(payload?.token);
      } catch (e) {
        console.warn('[auth] verification failed:', e?.message || e);
      }
      if (!profile) return reply({ error: 'Please sign in with Google to join this meeting', code: 'auth' });
    }
    leave(socket);

    const room = getRoom(code);
    const info = {
      id: socket.id,
      clientId: clean(payload?.clientId, 80) || socket.id,
      name: profile ? clean(profile.name, 60) : clean(payload?.name, 60) || 'Guest',
      avatar: profile ? profile.avatar : cleanAvatar(payload?.avatar),
      userId: profile?.userId || '',
      audio: !!payload?.audio,
      video: !!payload?.video,
      at: Date.now(),
    };

    const mustKnock =
      !room.settings.quickAccess &&
      room.participants.size > 0 &&
      info.clientId !== room.hostClientId &&
      !(payload?.rejoin && room.admitted.has(info.clientId));

    if (mustKnock) {
      room.waiting.set(socket.id, info);
      socket.data.code = code;
      socket.data.waiting = true;
      sendWaiting(room);
      return reply({ status: 'waiting' });
    }
    reply(addParticipant(socket, room, info));
  });

  socket.on('room:leave', () => leave(socket));
  socket.on('disconnect', () => leave(socket));

  socket.on('signal', (msg) => {
    const room = roomOf();
    if (!meIn(room) || !msg || !room.participants.has(msg.to)) return;
    io.to(msg.to).emit('signal', { from: socket.id, data: msg.data });
  });

  socket.on('state', (patch) => {
    const room = roomOf();
    const me = meIn(room);
    if (!me || !patch || typeof patch !== 'object') return;
    const out = {};
    for (const k of ['audio', 'video', 'hand', 'presenting', 'cc']) {
      if (k in patch) out[k] = me[k] = !!patch[k];
    }
    if ('name' in patch) out.name = me.name = clean(patch.name, 60) || me.name;
    if (out.hand) out.handAt = me.handAt = Date.now();
    io.to(room.code).emit('peer:state', { id: socket.id, patch: out });
  });

  socket.on('chat', (text) => {
    const room = roomOf();
    const me = meIn(room);
    const body = clean(text, 2000);
    if (!me || !body || (!room.settings.chat && !isHost(room))) return;
    const msg = { id: crypto.randomUUID(), from: socket.id, name: me.name, text: body, ts: Date.now() };
    room.messages.push(msg);
    if (room.messages.length > MAX_MESSAGES) room.messages.splice(0, room.messages.length - MAX_MESSAGES);
    io.to(room.code).emit('chat', msg);
  });

  socket.on('reaction', (emoji) => {
    const room = roomOf();
    const me = meIn(room);
    if (!me || !REACTIONS.includes(emoji) || (!room.settings.reactions && !isHost(room))) return;
    io.to(room.code).emit('reaction', { id: crypto.randomUUID(), from: socket.id, name: me.name, emoji });
  });

  socket.on('caption', (c) => {
    const room = roomOf();
    if (!meIn(room) || !c) return;
    socket.to(room.code).emit('caption', { from: socket.id, text: clean(c.text, 500), final: !!c.final });
  });

  /* ---- host controls ---- */

  socket.on('host:admit', ({ id, allow } = {}) => {
    const room = roomOf();
    if (!isHost(room) || !room.waiting.has(id)) return;
    if (allow) admit(room, id);
    else {
      room.waiting.delete(id);
      const s = io.sockets.sockets.get(id);
      if (s) {
        s.leave(room.code);
        s.data.code = null;
        s.emit('lobby:denied');
      }
    }
    sendWaiting(room);
  });

  socket.on('host:settings', (patch) => {
    const room = roomOf();
    if (!isHost(room) || !patch) return;
    for (const k of SETTING_KEYS) if (k in patch) room.settings[k] = !!patch[k];
    io.to(room.code).emit('settings', room.settings);
    if (room.settings.quickAccess) {
      for (const w of [...room.waiting.values()]) admit(room, w.id);
      sendWaiting(room);
    }
  });

  socket.on('host:mute', (id) => {
    const room = roomOf();
    if (isHost(room) && room.participants.has(id)) io.to(id).emit('force:mute', { by: meIn(room).name });
  });

  socket.on('host:remove', (id) => {
    const room = roomOf();
    if (!isHost(room) || id === socket.id || !room.participants.has(id)) return;
    const target = io.sockets.sockets.get(id);
    const p = room.participants.get(id);
    room.admitted.delete(p.clientId);
    target?.emit('removed');
    if (target) leave(target);
    else removeParticipant(room, id);
  });

  socket.on('host:transfer', (id) => {
    const room = roomOf();
    const p = room?.participants.get(id);
    if (!isHost(room) || !p) return;
    room.hostId = p.id;
    room.hostClientId = p.clientId;
    io.to(room.code).emit('host:changed', { hostId: p.id });
    sendWaiting(room);
  });

  socket.on('host:lower-hands', () => {
    const room = roomOf();
    if (!isHost(room)) return;
    for (const p of room.participants.values()) {
      if (p.hand) {
        p.hand = false;
        io.to(room.code).emit('peer:state', { id: p.id, patch: { hand: false } });
      }
    }
  });

  socket.on('host:end', () => {
    const room = roomOf();
    if (!isHost(room)) return;
    io.to(room.code).emit('ended');
    for (const w of room.waiting.keys()) io.to(w).emit('lobby:denied');
    for (const id of [...room.participants.keys(), ...room.waiting.keys()]) {
      const s = io.sockets.sockets.get(id);
      if (s) {
        s.leave(room.code);
        s.data.code = null;
      }
    }
    clearTimeout(room.deleteTimer);
    rooms.delete(room.code);
  });
});

server.listen(PORT, () => {
  console.log(`Openroom server listening on http://localhost:${PORT}`);
  console.log(AUTH_REQUIRED ? 'Sign-in required to join (Clerk)' : 'Guests can join (set CLERK_SECRET_KEY to require sign-in)');
});
