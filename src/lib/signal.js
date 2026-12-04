import { io } from 'socket.io-client';
import { SIGNAL_URL } from './config';

const PATH = '/api/socket'; // must match server/core.js
const HEARTBEAT_MS = 20_000;

let sharedSignal = null;

/** Start the signaling connection early so opening a meeting doesn't have to wait for it. */
export function warmSignal() {
  return (sharedSignal ||= new Signal());
}

/** Reuse the warmed connection in the room, then release it when that room closes. */
export function closeSignal(signal) {
  if (sharedSignal === signal) sharedSignal = null;
  signal.close();
}

/**
 * The connection to the Openroom signaling server, with a socket.io-like API
 * (on / off / emit / connected / connect / disconnect).
 *
 * Some hosts (Vercel) close a WebSocket after a few minutes, and networks drop.
 * This keeps the meeting going across that:
 * - When the server says so, it opens a second connection, resumes the same
 *   participant on it, then closes the old one. Nobody in the call notices.
 * - After an unexpected drop it reconnects and resumes ('resumed' event). If
 *   the server no longer knows us, it fires 'connect' so the app rejoins.
 * Events arrive wrapped with an id, so duplicates from overlapping
 * connections are dropped.
 */
export class Signal {
  constructor() {
    this.handlers = new Map();
    this.session = null; // { code, pid, key } while in a meeting or waiting room
    this.connected = false;
    this.next = null;
    this.ids = new Set();
    this.idQueue = [];
    this.current = this._open();
    this.hb = setInterval(() => {
      if (this.session && this.current.connected) this.current.emit('hb');
    }, HEARTBEAT_MS);
    this._onHide = () => {
      if (this.session) this.current.emit('room:leave');
    };
    window.addEventListener('pagehide', this._onHide);
  }

  _open() {
    const opts = { path: PATH, addTrailingSlash: false, transports: ['websocket'], reconnectionDelayMax: 5000 };
    const s = SIGNAL_URL ? io(SIGNAL_URL, opts) : io(opts);
    s.on('m', (env) => this._deliver(env));
    s.on('connect', () => this._onConnect(s));
    s.on('hello', (h) => {
      clearTimeout(s._rotate);
      if (h?.rotateAfter > 0) s._rotate = setTimeout(() => s === this.current && this._rotate(), h.rotateAfter);
    });
    s.on('disconnect', (reason) => {
      clearTimeout(s._rotate);
      if (s !== this.current) return;
      this.connected = false;
      this._fire('disconnect', reason);
    });
    return s;
  }

  _onConnect(s) {
    if (s === this.next) {
      // Planned switch to a fresh connection.
      if (!this.session) return this._swap(s);
      s.emit('room:resume', this.session, (res) => {
        if (res?.status === 'resumed' || res?.status === 'waiting') this._swap(s);
        else this._dropNext();
      });
      return;
    }
    if (s !== this.current) return;
    if (!this.session) {
      this.connected = true;
      this._fire('connect');
      return;
    }
    s.emit('room:resume', this.session, (res) => {
      this.connected = true;
      if (res?.status === 'resumed' || res?.status === 'waiting') this._fire('resumed', res);
      else {
        this.session = null;
        this._fire('connect');
      }
    });
  }

  _rotate() {
    if (this.next || !this.current.connected) return;
    const n = (this.next = this._open());
    setTimeout(() => this.next === n && this._dropNext(), 15_000);
  }

  _swap(s) {
    const old = this.current;
    this.current = s;
    this.next = null;
    this.connected = true;
    old.disconnect();
  }

  _dropNext() {
    this.next?.disconnect();
    this.next = null;
  }

  _deliver(env) {
    if (!env?.e || this.ids.has(env.i)) return;
    this.ids.add(env.i);
    this.idQueue.push(env.i);
    if (this.idQueue.length > 2000) this.ids.delete(this.idQueue.shift());
    if (env.e === 'removed' || env.e === 'ended' || env.e === 'lobby:denied') this.session = null;
    this._fire(env.e, env.d);
  }

  _fire(ev, data) {
    for (const fn of [...(this.handlers.get(ev) || [])]) {
      try {
        fn(data);
      } catch (e) {
        console.error(`[signal] ${ev} handler`, e);
      }
    }
  }

  on(ev, fn) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, new Set());
    this.handlers.get(ev).add(fn);
    return this;
  }

  off(ev, fn) {
    this.handlers.get(ev)?.delete(fn);
    return this;
  }

  emit(ev, data, cb) {
    if (ev === 'room:leave') this.session = null;
    if (ev === 'room:join') {
      const done = cb;
      cb = (res) => {
        if (res?.status === 'joined') this.session = { code: data.code, pid: res.self.id, key: res.key };
        else if (res?.status === 'waiting') this.session = { code: data.code, pid: res.pid, key: res.key };
        done?.(res);
      };
    }
    if (cb) this.current.emit(ev, data, cb);
    else if (data !== undefined) this.current.emit(ev, data);
    else this.current.emit(ev);
    return this;
  }

  disconnect() {
    this.connected = false;
    this.current.disconnect();
    return this;
  }

  connect() {
    this.current.connect();
    return this;
  }

  close() {
    clearInterval(this.hb);
    window.removeEventListener('pagehide', this._onHide);
    this._dropNext();
    this.current.disconnect();
    this.handlers.clear();
  }
}
