import { useEffect, useRef, useState } from 'react';

let sharedCtx = null;
const isAsleep = () => sharedCtx && sharedCtx.state !== 'running' && sharedCtx.state !== 'closed';

export function audioCtx() {
  if (!sharedCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    // 48 kHz: what microphones and WebRTC use, and what the AI noise model needs.
    try {
      sharedCtx = new AC({ sampleRate: 48000, latencyHint: 'interactive' });
    } catch {
      sharedCtx = new AC();
    }
    // Browsers start audio contexts suspended until the user interacts, and
    // phones suspend them again after a call or alarm ("interrupted"). Touch
    // screens only count touchend / pointerup / click as interaction.
    const wake = () => isAsleep() && sharedCtx.resume().catch(() => {});
    ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((ev) =>
      document.addEventListener(ev, wake, { capture: true, passive: true }),
    );
    document.addEventListener('visibilitychange', wake);
  }
  if (isAsleep()) sharedCtx.resume().catch(() => {});
  return sharedCtx;
}

/** Returns a 0..1 loudness value for a local audio track, updated ~10x/sec. */
export function useTrackLevel(track, active = true) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!track || !active) {
      setLevel(0);
      return;
    }
    let ctx;
    try {
      ctx = audioCtx();
    } catch {
      return;
    }
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const id = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      setLevel(Math.min(1, rms * 6));
    }, 100);
    return () => {
      clearInterval(id);
      src.disconnect();
    };
  }, [track, active]);
  return level;
}

/** Keeps the screen awake during a call so long meetings aren't interrupted. */
export function useWakeLock(active) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        if (document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen');
        if (cancelled) lock?.release();
      } catch {
        /* not allowed */
      }
    };
    acquire();
    const onVis = () => document.visibilityState === 'visible' && acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      lock?.release().catch(() => {});
    };
  }, [active]);
}

export function useClock(interval = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

/** Live captions using the browser's speech recognition (Chrome / Edge). */
export const captionsSupported = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function useSpeechCaptions(active, onResult) {
  const cb = useRef(onResult);
  cb.current = onResult;
  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!active || !SR) return;
    let stopped = false;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    rec.onresult = (e) => {
      let text = '';
      let final = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        if (e.results[i].isFinal) final = true;
      }
      if (text.trim()) cb.current(text.trim(), final);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') stopped = true;
    };
    rec.onend = () => {
      if (!stopped) setTimeout(() => !stopped && safeStart(), 250);
    };
    const safeStart = () => {
      try {
        rec.start();
      } catch {
        /* already started */
      }
    };
    safeStart();
    return () => {
      stopped = true;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
    };
  }, [active]);
}

/** Close a popover when clicking outside of it or pressing Escape. */
export function useDismiss(ref, open, onClose) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    const onKey = (e) => e.key === 'Escape' && onClose();
    const t = setTimeout(() => document.addEventListener('pointerdown', onDown));
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, onClose]);
}
