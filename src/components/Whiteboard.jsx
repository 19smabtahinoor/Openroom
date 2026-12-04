import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Circle,
  Download,
  Eraser,
  Highlighter,
  Minus,
  MoveUpRight,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  Video,
  X,
} from 'lucide-react';
import { hueFor } from '../lib/utils';

/*
 * The shared whiteboard. Everyone draws on the same 1600 x 900 board (see
 * server/board.js for the shape format). Finished shapes are drawn on one
 * canvas; strokes in progress and other people's pointers on a second one
 * above it, so drawing stays smooth however full the board gets.
 */
const W = 1600;
const H = 900;
const COLORS = [
  { c: '#1f2328', name: 'Black' },
  { c: '#d93036', name: 'Red' },
  { c: '#e8710a', name: 'Orange' },
  { c: '#188038', name: 'Green' },
  { c: '#1a5fd6', name: 'Blue' },
  { c: '#8430ce', name: 'Purple' },
];
const SIZES = [
  { w: 3, name: 'Thin' },
  { w: 6, name: 'Medium' },
  { w: 12, name: 'Thick' },
];
const TOOLS = [
  { id: 'pen', icon: Pencil, name: 'Pen', key: 'p' },
  { id: 'hl', icon: Highlighter, name: 'Highlighter', key: 'h' },
  { id: 'line', icon: Minus, name: 'Line', key: 'l' },
  { id: 'arrow', icon: MoveUpRight, name: 'Arrow', key: 'a' },
  { id: 'rect', icon: Square, name: 'Rectangle', key: 'r' },
  { id: 'ellipse', icon: Circle, name: 'Ellipse', key: 'o' },
  { id: 'text', icon: Type, name: 'Text', key: 't' },
  { id: 'eraser', icon: Eraser, name: 'Eraser', key: 'e' },
];
const LIVE_EVERY = 50; // ms between live updates while drawing
const HOVER_EVERY = 90; // ms between pointer updates while not drawing

const uid = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(9))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
const textSize = (w) => 16 + w * 3;
const strokeWidth = (s) => (s.t === 'hl' ? s.w : s.w);

/* --------------------------------------------------------------- drawing */

function drawShape(ctx, s) {
  const p = s.p;
  ctx.save();
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  ctx.lineWidth = strokeWidth(s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (s.t === 'hl') {
    ctx.globalAlpha = 0.32;
    ctx.lineCap = 'butt';
  }
  ctx.beginPath();
  if (s.t === 'pen' || s.t === 'hl') {
    if (p.length === 2) {
      ctx.arc(p[0], p[1], ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Smooth the stroke: curve through the midpoints between samples.
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length - 2; i += 2) {
        ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
      }
      ctx.lineTo(p[p.length - 2], p[p.length - 1]);
      ctx.stroke();
    }
  } else if (s.t === 'line' || s.t === 'arrow') {
    const [x0, y0, x1 = x0, y1 = y0] = p;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    if (s.t === 'arrow' && (x1 !== x0 || y1 !== y0)) {
      const a = Math.atan2(y1 - y0, x1 - x0);
      const len = Math.max(14, s.w * 3.2);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - len * Math.cos(a - 0.45), y1 - len * Math.sin(a - 0.45));
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - len * Math.cos(a + 0.45), y1 - len * Math.sin(a + 0.45));
    }
    ctx.stroke();
  } else if (s.t === 'rect') {
    const [x0, y0, x1 = x0, y1 = y0] = p;
    ctx.roundRect?.(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), 4) ??
      ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.stroke();
  } else if (s.t === 'ellipse') {
    const [x0, y0, x1 = x0, y1 = y0] = p;
    ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.t === 'text') {
    const size = textSize(s.w);
    ctx.font = `500 ${size}px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textBaseline = 'top';
    s.text.split('\n').forEach((line, i) => ctx.fillText(line, p[0], p[1] + i * size * 1.25));
  }
  ctx.restore();
}

/* ------------------------------------------------------------ hit testing */

function segDist(px, py, x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2)) : 0;
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}

function polyDist(px, py, pts) {
  if (pts.length === 2) return Math.hypot(px - pts[0], py - pts[1]);
  let d = Infinity;
  for (let i = 0; i < pts.length - 2; i += 2) d = Math.min(d, segDist(px, py, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]));
  return d;
}

function hits(s, x, y, r) {
  const p = s.p;
  if (s.t === 'text') {
    const size = textSize(s.w);
    const lines = s.text.split('\n');
    const w = Math.max(...lines.map((l) => l.length)) * size * 0.56;
    return x >= p[0] - r && x <= p[0] + w + r && y >= p[1] - r && y <= p[1] + lines.length * size * 1.25 + r;
  }
  const reach = strokeWidth(s) / 2 + r;
  if (s.t === 'pen' || s.t === 'hl' || s.t === 'line' || s.t === 'arrow') return polyDist(x, y, p) <= reach;
  const [x0, y0, x1 = x0, y1 = y0] = p;
  if (s.t === 'rect') return polyDist(x, y, [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]) <= reach;
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    pts.push((x0 + x1) / 2 + (Math.abs(x1 - x0) / 2) * Math.cos(a), (y0 + y1) / 2 + (Math.abs(y1 - y0) / 2) * Math.sin(a));
  }
  return polyDist(x, y, pts) <= reach;
}

/* ------------------------------------------------------------- component */

export default function Whiteboard({ socket, code, selfId, names, openedBy, canDraw, canClose, onHide, onClose, push }) {
  const wrapRef = useRef(null);
  const baseRef = useRef(null);
  const liveRef = useRef(null);
  const [fit, setFit] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState(COLORS[0].c);
  const [size, setSize] = useState(SIZES[1].w);
  const [draft, setDraft] = useState(null); // text being typed: { x, y, text }
  const [confirmClear, setConfirmClear] = useState(false);
  const [, setHistoryTick] = useState(0);
  const [empty, setEmpty] = useState(true);

  const shapes = useRef(new Map()); // id -> shape
  const hidden = useRef(new Set()); // erased while the eraser is still down
  const drawing = useRef(null); // { s, sent, erased }
  const remote = useRef(new Map()); // pid -> { s, x, y, at }
  const undo = useRef([]);
  const redo = useRef([]);
  const lastLive = useRef(0);
  const frame = useRef({ base: false, live: false, raf: 0 });
  const namesRef = useRef(names);
  namesRef.current = names;

  /* ---- sizing: the largest 16:9 board that fits ---- */
  useLayoutEffect(() => {
    const el = wrapRef.current;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const k = Math.min(width / W, height / H);
      setFit({ w: Math.floor(W * k), h: Math.floor(H * k) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---- rendering ---- */
  const paint = useCallback(() => {
    const f = frame.current;
    f.raf = 0;
    const dpr = window.devicePixelRatio || 1;
    for (const [which, ref] of [
      ['base', baseRef],
      ['live', liveRef],
    ]) {
      if (!f[which]) continue;
      f[which] = false;
      const cv = ref.current;
      if (!cv) continue;
      const ctx = cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform((cv.width / W) * 1, 0, 0, (cv.height / H) * 1, 0, 0);
      if (which === 'base') {
        for (const s of shapes.current.values()) if (!hidden.current.has(s.id)) drawShape(ctx, s);
      } else {
        if (drawing.current?.s) drawShape(ctx, drawing.current.s);
        const now = Date.now();
        for (const [pid, r] of remote.current) {
          if (r.s) drawShape(ctx, r.s);
          if (r.x == null || now - r.at > 4000) continue;
          const name = namesRef.current[pid] || 'Someone';
          const hue = hueFor(name);
          ctx.save();
          ctx.fillStyle = `hsl(${hue} 70% 42%)`;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x + 4, r.y + 17);
          ctx.lineTo(r.x + 8.5, r.y + 11);
          ctx.lineTo(r.x + 16, r.y + 10);
          ctx.closePath();
          ctx.fill();
          ctx.font = `600 13px ${getComputedStyle(document.body).fontFamily}`;
          const tw = ctx.measureText(name).width;
          ctx.beginPath();
          ctx.roundRect?.(r.x + 12, r.y + 18, tw + 14, 22, 11) ?? ctx.rect(r.x + 12, r.y + 18, tw + 14, 22);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.textBaseline = 'middle';
          ctx.fillText(name, r.x + 19, r.y + 29.5);
          ctx.restore();
        }
      }
    }
    void dpr;
  }, []);

  const schedule = useCallback(
    (base = true, live = true) => {
      const f = frame.current;
      f.base ||= base;
      f.live ||= live;
      if (!f.raf) f.raf = requestAnimationFrame(paint);
    },
    [paint],
  );

  const changed = useCallback(() => {
    setEmpty(shapes.current.size === 0);
    schedule(true, false);
  }, [schedule]);

  // Canvas backing size follows the board size and screen density.
  useEffect(() => {
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    for (const ref of [baseRef, liveRef]) {
      if (!ref.current) continue;
      ref.current.width = Math.max(1, Math.round(fit.w * dpr));
      ref.current.height = Math.max(1, Math.round(fit.h * dpr));
    }
    schedule();
  }, [fit, schedule]);

  /* ---- sync with everyone else ---- */
  useEffect(() => {
    const load = () =>
      socket.emit('wb:get', null, (res) => {
        shapes.current = new Map((res?.shapes || []).map((s) => [s.id, s]));
        changed();
      });
    const onAdd = (list) => {
      for (const s of list) {
        shapes.current.set(s.id, s);
        const r = remote.current.get(s.by);
        if (r?.s?.id === s.id) r.s = null;
      }
      changed();
      schedule(false, true);
    };
    const onDel = (ids) => {
      for (const id of ids) shapes.current.delete(id);
      changed();
    };
    const onClear = () => {
      shapes.current.clear();
      undo.current = [];
      redo.current = [];
      setHistoryTick((t) => t + 1);
      changed();
    };
    const onLive = (m) => {
      if (m.gone) {
        remote.current.delete(m.from);
        return schedule(false, true);
      }
      const r = remote.current.get(m.from) || {};
      if (m.x != null) {
        r.x = m.x;
        r.y = m.y;
      }
      if (m.s) {
        if (r.s?.id === m.s.id && m.s.o > 0) r.s = { ...r.s, p: r.s.p.slice(0, m.s.o).concat(m.s.p) };
        else r.s = m.s;
      }
      if (m.end && r.s?.id === m.end) r.s = null;
      r.at = Date.now();
      remote.current.set(m.from, r);
      schedule(false, true);
    };
    load();
    socket.on('wb:add', onAdd);
    socket.on('wb:del', onDel);
    socket.on('wb:clear', onClear);
    socket.on('wb:live', onLive);
    socket.on('resumed', load);
    // Forget pointers that went quiet.
    const t = setInterval(() => {
      const now = Date.now();
      let any = false;
      for (const [pid, r] of remote.current) {
        if (now - r.at > 4000) {
          remote.current.delete(pid);
          any = true;
        }
      }
      if (any) schedule(false, true);
    }, 1000);
    return () => {
      socket.off('wb:add', onAdd);
      socket.off('wb:del', onDel);
      socket.off('wb:clear', onClear);
      socket.off('wb:live', onLive);
      socket.off('resumed', load);
      clearInterval(t);
      socket.emit('wb:live', { gone: true });
    };
  }, [socket, changed, schedule]);

  /* ---- changes made here ---- */
  const send = useCallback(
    (list) => {
      socket.emit('wb:add', list, (res) => {
        if (!res?.error) return;
        for (const s of list) shapes.current.delete(s.id);
        changed();
        push(
          res.error === 'full'
            ? 'The whiteboard is full. Erase something or clear it to keep drawing.'
            : 'The host turned off drawing on the whiteboard.',
        );
      });
    },
    [socket, changed, push],
  );

  const add = useCallback(
    (s) => {
      shapes.current.set(s.id, s);
      changed();
      send([s]);
      undo.current.push({ kind: 'add', shapes: [s] });
      redo.current = [];
      setHistoryTick((t) => t + 1);
    },
    [changed, send],
  );

  const apply = useCallback(
    (step, reverse) => {
      const adding = (step.kind === 'add') !== reverse;
      if (adding) {
        for (const s of step.shapes) shapes.current.set(s.id, s);
        send(step.shapes);
      } else {
        for (const s of step.shapes) shapes.current.delete(s.id);
        socket.emit('wb:del', step.shapes.map((s) => s.id));
      }
      changed();
    },
    [socket, send, changed],
  );

  const doUndo = useCallback(() => {
    const step = undo.current.pop();
    if (!step) return;
    apply(step, true);
    redo.current.push(step);
    setHistoryTick((t) => t + 1);
  }, [apply]);

  const doRedo = useCallback(() => {
    const step = redo.current.pop();
    if (!step) return;
    apply(step, false);
    undo.current.push(step);
    setHistoryTick((t) => t + 1);
  }, [apply]);

  /* ---- pointer input ---- */
  const toBoard = (e) => {
    const r = liveRef.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };

  const sendLive = (force, x, y) => {
    const now = Date.now();
    const d = drawing.current;
    if (!force && now - lastLive.current < (d ? LIVE_EVERY : HOVER_EVERY)) return;
    lastLive.current = now;
    const msg = { x: Math.round(x), y: Math.round(y) };
    if (d?.s) {
      const freehand = d.s.t === 'pen' || d.s.t === 'hl';
      const o = freehand ? d.sent : 0;
      msg.s = { id: d.s.id, t: d.s.t, c: d.s.c, w: d.s.w, p: d.s.p.slice(o, o + 800), o };
      if (freehand) d.sent = Math.min(d.s.p.length, o + 800);
    }
    socket.emit('wb:live', msg);
  };

  const eraseAt = (x, y) => {
    const d = drawing.current;
    const list = [...shapes.current.values()].reverse();
    for (const s of list) {
      if (hidden.current.has(s.id)) continue;
      if (hits(s, x, y, 10)) {
        hidden.current.add(s.id);
        d.erased.push(s);
      }
    }
    schedule(true, false);
  };

  const onPointerDown = (e) => {
    if (!canDraw || e.button > 0) return;
    if (draft) return commitText();
    const [x, y] = toBoard(e);
    if (tool === 'text') {
      e.preventDefault();
      setDraft({ x, y, text: '' });
      return;
    }
    liveRef.current.setPointerCapture(e.pointerId);
    if (tool === 'eraser') {
      drawing.current = { erased: [] };
      eraseAt(x, y);
      return;
    }
    const w = tool === 'hl' ? size * 3 : size;
    const p = tool === 'pen' || tool === 'hl' ? [x, y] : [x, y, x, y];
    drawing.current = { s: { id: uid(), t: tool, c: tool === 'hl' && color === COLORS[0].c ? '#f2c200' : color, w, p }, sent: 0 };
    sendLive(true, x, y);
    schedule(false, true);
  };

  const onPointerMove = (e) => {
    const [x, y] = toBoard(e);
    const d = drawing.current;
    if (d?.erased) eraseAt(x, y);
    else if (d?.s) {
      const p = d.s.p;
      if (d.s.t === 'pen' || d.s.t === 'hl') {
        // Coalesced events give smoother lines on fast pens.
        for (const ev of e.getCoalescedEvents?.() || [e]) {
          const [cx, cy] = toBoard(ev);
          if (Math.hypot(cx - p[p.length - 2], cy - p[p.length - 1]) > 1.5 && p.length < 3990) p.push(cx, cy);
        }
      } else {
        let [x1, y1] = [x, y];
        if (e.shiftKey && (d.s.t === 'rect' || d.s.t === 'ellipse')) {
          const side = Math.max(Math.abs(x - p[0]), Math.abs(y - p[1]));
          x1 = p[0] + Math.sign(x - p[0] || 1) * side;
          y1 = p[1] + Math.sign(y - p[1] || 1) * side;
        }
        p[2] = x1;
        p[3] = y1;
      }
      schedule(false, true);
    }
    sendLive(false, x, y);
  };

  const onPointerUp = (e) => {
    const d = drawing.current;
    drawing.current = null;
    if (!d) return;
    if (d.erased) {
      for (const s of d.erased) {
        shapes.current.delete(s.id);
        hidden.current.delete(s.id);
      }
      if (d.erased.length) {
        socket.emit('wb:del', d.erased.map((s) => s.id));
        undo.current.push({ kind: 'del', shapes: d.erased });
        redo.current = [];
        setHistoryTick((t) => t + 1);
      }
      changed();
      return;
    }
    const s = d.s;
    const [x, y] = toBoard(e);
    sendLive(true, x, y);
    socket.emit('wb:live', { end: s.id });
    const tiny = s.p.length === 4 && Math.hypot(s.p[2] - s.p[0], s.p[3] - s.p[1]) < 3;
    if (!tiny) add({ ...s, z: Date.now() });
    schedule(false, true);
  };

  const onPointerLeave = () => {
    if (!drawing.current) socket.emit('wb:live', { gone: true });
  };

  /* ---- text ---- */
  const commitText = () => {
    const d = draft;
    setDraft(null);
    if (d?.text.trim()) add({ id: uid(), t: 'text', c: color, w: size, p: [d.x, d.y], text: d.text.slice(0, 500), z: Date.now() });
  };

  /* ---- keyboard ---- */
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
      if (typing || !canDraw) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        doRedo();
      } else if (!mod && !e.altKey) {
        const t = TOOLS.find((x) => x.key === k);
        if (t) setTool(t.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDraw, doUndo, doRedo]);

  /* ---- export ---- */
  const exportPng = () => {
    const cv = document.createElement('canvas');
    cv.width = W * 2;
    cv.height = H * 2;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.scale(2, 2);
    for (const s of shapes.current.values()) drawShape(ctx, s);
    cv.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `openroom-whiteboard-${code}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
  };

  const clearAll = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    setConfirmClear(false);
    socket.emit('wb:clear');
  };

  const cursor = !canDraw ? 'default' : tool === 'text' ? 'text' : tool === 'eraser' ? 'cell' : 'crosshair';
  const k = fit.w / W;

  return (
    <div className="wb">
      <div className="wb-top">
        <div className="wb-title">
          <strong>Whiteboard</strong>
          <span>{openedBy === selfId ? 'You opened it' : `Opened by ${names[openedBy] || 'someone'}`}</span>
        </div>

        {canDraw ? (
          <div className="wb-tools" role="toolbar" aria-label="Whiteboard tools">
            <div className="wb-group">
              {TOOLS.map((t) => (
                <button
                  key={t.id}
                  className={`wb-tool ${tool === t.id ? 'on' : ''}`}
                  onClick={() => setTool(t.id)}
                  aria-pressed={tool === t.id}
                  title={`${t.name} (${t.key.toUpperCase()})`}
                  aria-label={t.name}
                >
                  <t.icon size={18} />
                </button>
              ))}
            </div>
            <span className="wb-div" />
            <div className="wb-group" role="radiogroup" aria-label="Colour">
              {COLORS.map((c) => (
                <button
                  key={c.c}
                  className={`wb-swatch ${color === c.c ? 'on' : ''}`}
                  style={{ '--sw': c.c }}
                  onClick={() => setColor(c.c)}
                  role="radio"
                  aria-checked={color === c.c}
                  aria-label={c.name}
                  title={c.name}
                />
              ))}
            </div>
            <span className="wb-div" />
            <div className="wb-group" role="radiogroup" aria-label="Size">
              {SIZES.map((s) => (
                <button
                  key={s.w}
                  className={`wb-size ${size === s.w ? 'on' : ''}`}
                  onClick={() => setSize(s.w)}
                  role="radio"
                  aria-checked={size === s.w}
                  aria-label={s.name}
                  title={s.name}
                >
                  <i style={{ width: s.w + 2, height: s.w + 2 }} />
                </button>
              ))}
            </div>
            <span className="wb-div" />
            <div className="wb-group">
              <button className="wb-tool" onClick={doUndo} disabled={!undo.current.length} title="Undo (Ctrl + Z)" aria-label="Undo">
                <Undo2 size={18} />
              </button>
              <button className="wb-tool" onClick={doRedo} disabled={!redo.current.length} title="Redo (Ctrl + Shift + Z)" aria-label="Redo">
                <Redo2 size={18} />
              </button>
            </div>
          </div>
        ) : (
          <span className="wb-viewonly">View only. The host turned off drawing.</span>
        )}

        <div className="wb-actions">
          <button className="wb-tool" onClick={exportPng} disabled={empty} title="Download as an image" aria-label="Download as an image">
            <Download size={18} />
          </button>
          {canClose && (
            <button className={`wb-tool ${confirmClear ? 'danger' : ''}`} onClick={clearAll} disabled={empty} title="Clear the board for everyone" aria-label="Clear the board">
              <Trash2 size={18} />
              {confirmClear && <span>Clear for everyone?</span>}
            </button>
          )}
          <button className="wb-btn" onClick={onHide} aria-label="Back to videos" title="Show the video tiles again; the board stays open for others">
            <Video size={17} /> <span>Videos</span>
          </button>
          {canClose && (
            <button className="wb-btn" onClick={onClose} aria-label="Close the whiteboard for everyone" title="Close the whiteboard for everyone">
              <X size={17} /> <span>Close</span>
            </button>
          )}
        </div>
      </div>

      <div className="wb-area" ref={wrapRef}>
        <div className="wb-board" style={{ width: fit.w, height: fit.h, '--k': k }}>
          <canvas ref={baseRef} className="wb-canvas" aria-hidden="true" />
          <canvas
            ref={liveRef}
            className="wb-canvas"
            style={{ cursor, touchAction: 'none' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onPointerLeave}
            role="img"
            aria-label="Shared whiteboard"
          />
          {empty && !drawing.current && (
            <p className="wb-empty">{canDraw ? 'Draw, write or sketch here. Everyone in the call sees it live.' : 'Nothing on the board yet.'}</p>
          )}
          {draft && (
            <textarea
              className="wb-text"
              autoFocus
              value={draft.text}
              maxLength={500}
              placeholder="Type, then press Enter"
              onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
              onBlur={commitText}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  commitText();
                } else if (e.key === 'Escape') setDraft(null);
              }}
              style={{
                left: draft.x * k,
                top: draft.y * k,
                color,
                fontSize: textSize(size) * k,
                lineHeight: 1.25,
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
