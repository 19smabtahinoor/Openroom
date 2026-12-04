import { useCallback, useEffect, useRef, useState } from 'react';
import { readJSON, writeJSON } from '../lib/utils';
import { createNoiseProcessor } from '../lib/noise';
import { audioCtx } from './misc';

const PREFS = 'openroom.prefs';
const savePref = (patch) => writeJSON(PREFS, { ...readJSON(PREFS, {}), ...patch });

export const DEFAULT_AUDIO = { noise: 'strong', echo: true, agc: true };

function audioConstraints(o) {
  const c = {
    echoCancellation: o.echo,
    // Strong mode replaces the browser's suppression with the AI model.
    noiseSuppression: o.noise === 'standard',
    autoGainControl: o.agc,
    channelCount: 1,
    sampleRate: 48000,
  };
  return c;
}
const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };

export function mediaError(kind, e) {
  const dev = kind === 'audio' ? 'Microphone' : 'Camera';
  const lower = dev.toLowerCase();
  if (!navigator.mediaDevices?.getUserMedia) {
    return { title: `${dev} unavailable`, detail: 'Open Openroom over https (or localhost) to use your devices' };
  }
  switch (e?.name) {
    case 'NotFoundError':
    case 'OverconstrainedError':
    case 'DevicesNotFoundError':
      return { title: `${dev} not found`, detail: `Make sure your ${lower} is plugged in` };
    case 'NotAllowedError':
    case 'SecurityError':
      return { title: `${dev} is blocked`, detail: `Allow ${lower} access from your browser's address bar` };
    case 'NotReadableError':
    case 'AbortError':
      return { title: `${dev} is busy`, detail: `Close other apps that might be using your ${lower}` };
    default:
      return { title: `${dev} unavailable`, detail: e?.message || 'Something went wrong' };
  }
}

async function getTrack(kind, deviceId, audioOpts = DEFAULT_AUDIO) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'Insecure' });
  const base = kind === 'audio' ? audioConstraints(audioOpts) : VIDEO;
  try {
    const c = deviceId ? { ...base, deviceId: { exact: deviceId } } : base;
    const s = await navigator.mediaDevices.getUserMedia({ [kind]: c });
    return s.getTracks()[0];
  } catch (e) {
    if (deviceId && ['OverconstrainedError', 'NotFoundError'].includes(e.name)) {
      const s = await navigator.mediaDevices.getUserMedia({ [kind]: base });
      return s.getTracks()[0];
    }
    throw e;
  }
}

/**
 * Owns the local microphone and camera. The mic track is kept while muted
 * (enabled=false) so unmuting is instant; the camera is fully released when off.
 */
export function useLocalMedia() {
  const prefs = useRef(readJSON(PREFS, {})).current;
  const [micOn, setMicOnState] = useState(prefs.micOn ?? true);
  const [camOn, setCamOnState] = useState(prefs.camOn ?? true);
  const [audioTrack, setAudioTrack] = useState(null);
  const [rawAudio, setRawAudio] = useState(null); // the microphone itself, before any processing
  const [micSilent, setMicSilent] = useState(false);
  const [videoTrack, setVideoTrack] = useState(null);
  const [camLoading, setCamLoading] = useState(false);
  const [devices, setDevices] = useState({ audioinput: [], videoinput: [], audiooutput: [] });
  const [selected, setSelected] = useState({
    audioinput: prefs.audioinput || '',
    videoinput: prefs.videoinput || '',
    audiooutput: prefs.audiooutput || '',
  });
  const [errors, setErrors] = useState({ mic: null, cam: null });
  const [audioOpts, setAudioOptsState] = useState({ ...DEFAULT_AUDIO, ...prefs.audio });

  const r = useRef({ a: null, aStop: null, v: null, aTok: 0, vTok: 0, micOn, camOn, sel: selected, audioOpts }).current;

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const list = await navigator.mediaDevices.enumerateDevices();
    const g = { audioinput: [], videoinput: [], audiooutput: [] };
    for (const d of list) {
      if (!g[d.kind] || !d.deviceId) continue;
      const n = g[d.kind].length + 1;
      const fallback = { audioinput: `Microphone ${n}`, videoinput: `Camera ${n}`, audiooutput: `Speaker ${n}` }[d.kind];
      g[d.kind].push({ id: d.deviceId, label: d.label || fallback });
    }
    setDevices(g);
  }, []);

  const startAudio = useCallback(
    async (deviceId = r.sel.audioinput) => {
      const tok = ++r.aTok;
      try {
        const raw = await getTrack('audio', deviceId, r.audioOpts);
        let t = raw;
        let stop = () => raw.stop();
        if ('contentHint' in raw) raw.contentHint = 'speech';
        const standard = () => raw.applyConstraints?.(audioConstraints({ ...r.audioOpts, noise: 'standard' })).catch(() => {});
        let processed = null;
        if (r.audioOpts.noise === 'strong') {
          try {
            ({ track: processed, stop } = await createNoiseProcessor(raw));
            t = processed;
          } catch (e) {
            // No AI model here: fall back to the browser's own suppression.
            console.warn('[noise] AI noise removal unavailable, using standard suppression', e);
            standard();
          }
        }
        if (tok !== r.aTok) {
          stop();
          return r.a;
        }
        // The AI runs in the page's audio engine, which the browser keeps
        // paused until you tap or click. Until then, send the plain mic (with
        // the browser's suppression) so you're never silent.
        const ctx = processed && audioCtx();
        if (ctx && ctx.state !== 'running') {
          t = raw;
          standard();
          const swap = () => {
            if (r.aRaw !== raw || r.a !== raw) return ctx.removeEventListener('statechange', swap);
            if (ctx.state !== 'running') return;
            ctx.removeEventListener('statechange', swap);
            raw.applyConstraints?.(audioConstraints(r.audioOpts)).catch(() => {});
            processed.enabled = r.micOn;
            raw.enabled = true; // feeds the AI; muting now happens on the cleaned track
            r.a = processed;
            setAudioTrack(processed);
          };
          ctx.addEventListener('statechange', swap);
        }
        t.enabled = r.micOn;
        r.aRaw = raw;
        setRawAudio(raw);
        raw.onended = () => {
          if (r.aRaw !== raw) return;
          r.aStop?.();
          r.a = null;
          r.aRaw = null;
          r.aStop = null;
          setAudioTrack(null);
          setRawAudio(null);
          r.micOn = false;
          setMicOnState(false);
          setErrors((e) => ({ ...e, mic: mediaError('audio', { name: 'NotFoundError' }) }));
        };
        const oldStop = r.aStop;
        r.a = t;
        r.aStop = stop;
        setAudioTrack(t);
        oldStop?.();
        setErrors((e) => ({ ...e, mic: null }));
        refreshDevices();
        return t;
      } catch (e) {
        if (tok === r.aTok) setErrors((er) => ({ ...er, mic: mediaError('audio', e) }));
        return null;
      }
    },
    [r, refreshDevices],
  );

  const startVideo = useCallback(
    async (deviceId = r.sel.videoinput) => {
      const tok = ++r.vTok;
      setCamLoading(true);
      try {
        const t = await getTrack('video', deviceId);
        if (tok !== r.vTok || !r.camOn) {
          t.stop();
          return null;
        }
        t.onended = () => {
          if (r.v !== t) return;
          r.v = null;
          setVideoTrack(null);
          r.camOn = false;
          setCamOnState(false);
        };
        const old = r.v;
        r.v = t;
        setVideoTrack(t);
        old?.stop();
        setErrors((e) => ({ ...e, cam: null }));
        refreshDevices();
        return t;
      } catch (e) {
        if (tok === r.vTok) setErrors((er) => ({ ...er, cam: mediaError('video', e) }));
        return null;
      } finally {
        if (tok === r.vTok) setCamLoading(false);
      }
    },
    [r, refreshDevices],
  );

  const setMic = useCallback(
    async (on) => {
      if (on) {
        r.micOn = true;
        let t = r.a;
        if (!t) t = await startAudio();
        if (!t) {
          r.micOn = false;
          setMicOnState(false);
          return false;
        }
        t.enabled = true;
        setMicOnState(true);
      } else {
        r.micOn = false;
        if (r.a) r.a.enabled = false;
        setMicOnState(false);
      }
      savePref({ micOn: on });
      return on;
    },
    [r, startAudio],
  );

  const setCam = useCallback(
    async (on) => {
      savePref({ camOn: on });
      if (on) {
        r.camOn = true;
        setCamOnState(true);
        const t = await startVideo();
        if (!t) {
          r.camOn = false;
          setCamOnState(false);
          return false;
        }
        return true;
      }
      r.camOn = false;
      r.vTok++;
      setCamLoading(false);
      setCamOnState(false);
      r.v?.stop();
      r.v = null;
      setVideoTrack(null);
      return false;
    },
    [r, startVideo],
  );

  const selectDevice = useCallback(
    async (kind, id) => {
      r.sel = { ...r.sel, [kind]: id };
      setSelected(r.sel);
      savePref({ [kind]: id });
      if (kind === 'audioinput') await startAudio(id);
      if (kind === 'videoinput' && r.camOn) await startVideo(id);
    },
    [r, startAudio, startVideo],
  );

  /** Acquire devices (used on mount and when going back to the lobby). */
  const start = useCallback(async () => {
    const p = readJSON(PREFS, {});
    r.micOn = p.micOn ?? true;
    r.camOn = p.camOn ?? true;
    setMicOnState(r.micOn);
    setCamOnState(r.camOn);
    const jobs = [];
    if (!r.a) {
      jobs.push(
        startAudio().then((t) => {
          if (!t) {
            r.micOn = false;
            setMicOnState(false);
          }
        }),
      );
    }
    if (r.camOn && !r.v) {
      jobs.push(
        startVideo().then((t) => {
          if (!t) {
            r.camOn = false;
            setCamOnState(false);
          }
        }),
      );
    }
    await Promise.all(jobs);
    refreshDevices();
  }, [r, startAudio, startVideo, refreshDevices]);

  /** Stop every device (used when leaving the meeting). */
  const release = useCallback(() => {
    r.aTok++;
    r.vTok++;
    r.aStop?.();
    r.v?.stop();
    r.a = null;
    r.aRaw = null;
    r.aStop = null;
    setRawAudio(null);
    r.v = null;
    setAudioTrack(null);
    setVideoTrack(null);
    setCamLoading(false);
  }, [r]);

  /** Change noise cancellation / echo / gain. Restarts the mic with the new processing. */
  const setAudioOptions = useCallback(
    async (patch) => {
      r.audioOpts = { ...r.audioOpts, ...patch };
      setAudioOptsState(r.audioOpts);
      savePref({ audio: r.audioOpts });
      if (r.a) await startAudio();
    },
    [r, startAudio],
  );

  // A muted microphone, or the wrong input picked in the system settings, gives
  // perfect digital silence (a working mic always picks up some room sound).
  // Notice that, so people know why nobody can hear them.
  useEffect(() => {
    setMicSilent(false);
    if (!rawAudio || !micOn) return;
    let ctx;
    try {
      ctx = audioCtx();
    } catch {
      return;
    }
    // A copy, so muting (which can disable the real track) doesn't read as silence.
    const probe = rawAudio.clone();
    probe.enabled = true;
    const src = ctx.createMediaStreamSource(new MediaStream([probe]));
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    src.connect(an);
    const buf = new Float32Array(2048);
    let quiet = 0;
    const id = setInterval(() => {
      if (ctx.state !== 'running') return;
      an.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      quiet = peak < 1e-5 ? quiet + 1 : 0;
      setMicSilent(quiet >= 12); // 6 s of nothing at all
    }, 500);
    return () => {
      clearInterval(id);
      src.disconnect();
      probe.stop();
    };
  }, [rawAudio, micOn]);

  const dismissError = useCallback((k) => setErrors((e) => ({ ...e, [k]: null })), []);

  useEffect(() => {
    start();
    const md = navigator.mediaDevices;
    md?.addEventListener?.('devicechange', refreshDevices);
    return () => {
      md?.removeEventListener?.('devicechange', refreshDevices);
      release();
    };
  }, [start, release, refreshDevices]);

  return {
    micOn,
    camOn,
    audioTrack,
    micSilent,
    videoTrack,
    camLoading,
    devices,
    selected,
    errors,
    setMic,
    setCam,
    toggleMic: () => setMic(!r.micOn),
    toggleCam: () => setCam(!r.camOn),
    selectDevice,
    audioOpts,
    setAudioOptions,
    dismissError,
    start,
    release,
  };
}
