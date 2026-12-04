const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const CODE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function generateCode() {
  const part = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => LETTERS[b % 26]).join('');
  return `${part(3)}-${part(4)}-${part(3)}`;
}

/** Accepts a code ("abc-defg-hij", "abcdefghij") or a full meeting link. */
export function parseCode(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  try {
    if (/^https?:\/\//i.test(s)) s = new URL(s).pathname.split('/').filter(Boolean).pop() || '';
  } catch {
    /* not a url */
  }
  s = s.toLowerCase().replace(/\s+/g, '');
  if (/^[a-z]{10}$/.test(s)) s = `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}`;
  return s.length <= 40 && CODE_RE.test(s) ? s : null;
}

export const isValidCode = (code) => !!code && code.length <= 40 && CODE_RE.test(code);
export const meetingLink = (code) => `${window.location.origin}/${code}`;

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function hueFor(name = '') {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

export const formatTime = (d = new Date()) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const formatDay = (d = new Date()) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

export function getClientId() {
  // Per tab, so two tabs of the same browser are two participants.
  let id = sessionStorage.getItem('openroom.clientId');
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem('openroom.clientId', id);
  }
  return id;
}

export const getStoredName = () => localStorage.getItem('openroom.name') || '';
export const setStoredName = (n) => localStorage.setItem('openroom.name', n.trim());

export function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
export const writeJSON = (key, v) => localStorage.setItem(key, JSON.stringify(v));

export function addRecent(code) {
  const list = readJSON('openroom.recent', []).filter((r) => r.code !== code);
  list.unshift({ code, at: Date.now() });
  writeJSON('openroom.recent', list.slice(0, 30));
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** Short soft chime used for join requests. */
export function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g).connect(ctx.destination);
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {
    /* ignore */
  }
}

export const DEFAULT_ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
export const REACTIONS = ['💖', '👍', '🎉', '👏', '😂', '😮', '😢', '🤔', '👎'];
