/*
 * Whiteboard shapes, checked before they're stored or relayed.
 *
 * Coordinates are on a fixed 1600 x 900 board, so everyone sees the same
 * drawing whatever their screen size. A shape is
 *   { id, t, c, w, p, text?, z }
 * t: pen | hl (highlighter) | line | arrow | rect | ellipse | text
 * c: colour (#rrggbb), w: stroke width, p: flat [x0, y0, x1, y1, ...],
 * z: when it was drawn (for stacking order).
 */
export const BOARD_W = 1600;
export const BOARD_H = 900;
const TYPES = new Set(['pen', 'hl', 'line', 'arrow', 'rect', 'ellipse', 'text']);
const ID_RE = /^[A-Za-z0-9_-]{6,24}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_POINTS = 4000; // numbers per shape (2000 points)
const MAX_BATCH = 300;

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

function cleanPoints(p, max) {
  if (!Array.isArray(p) || p.length < 2 || p.length % 2 || p.length > max) return null;
  const out = new Array(p.length);
  for (let i = 0; i < p.length; i++) {
    const v = num(p[i], -400, (i % 2 ? BOARD_H : BOARD_W) + 400);
    if (v === null) return null;
    out[i] = Math.round(v * 10) / 10;
  }
  return out;
}

export function cleanShape(s, by) {
  if (!s || typeof s !== 'object' || !TYPES.has(s.t) || !ID_RE.test(s.id ?? '') || !COLOR_RE.test(s.c ?? '')) return null;
  const w = num(s.w, 1, 64);
  const p = cleanPoints(s.p, s.t === 'pen' || s.t === 'hl' ? MAX_POINTS : 4);
  if (w === null || !p) return null;
  const out = { id: s.id, t: s.t, c: s.c, w, p, z: num(s.z, 0, 9e15) ?? Date.now(), by };
  if (s.t === 'text') {
    const text = String(s.text ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, 500);
    if (!text.trim()) return null;
    out.text = text;
  }
  return out;
}

/** One shape or a list (re-adding shapes on undo); invalid ones are dropped. */
export function cleanShapes(raw, by) {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_BATCH) : [raw];
  return list.map((s) => cleanShape(s, by)).filter(Boolean);
}

/** A stroke being drawn ({ s, o: offset of these points }) and/or a pointer ({ x, y }). */
export function cleanLive(m) {
  if (!m || typeof m !== 'object') return null;
  const out = {};
  if (m.gone) out.gone = true;
  const x = num(m.x, -50, BOARD_W + 50);
  const y = num(m.y, -50, BOARD_H + 50);
  if (x !== null && y !== null) {
    out.x = Math.round(x);
    out.y = Math.round(y);
  }
  if (m.s && typeof m.s === 'object' && TYPES.has(m.s.t) && m.s.t !== 'text' && ID_RE.test(m.s.id ?? '') && COLOR_RE.test(m.s.c ?? '')) {
    const p = cleanPoints(m.s.p, 800);
    const w = num(m.s.w, 1, 64);
    if (p && w !== null) out.s = { id: m.s.id, t: m.s.t, c: m.s.c, w, p, o: Math.round(num(m.s.o, 0, MAX_POINTS) ?? 0) };
  }
  if (m.end && ID_RE.test(m.end)) out.end = m.end;
  return Object.keys(out).length ? out : null;
}
