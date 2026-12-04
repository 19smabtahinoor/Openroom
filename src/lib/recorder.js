import { audioCtx } from '../hooks/misc';

/*
 * Records the meeting to a file on this computer. Nothing is uploaded.
 *
 * Video: a screen capture (this tab by default, so it looks like the meeting).
 * Audio: your microphone and every participant, mixed together. When there is
 * a file picker (Chrome, Edge) the recording streams straight into the file as
 * it goes, so even an all-day recording doesn't fill up memory. Elsewhere it is
 * kept in memory and downloaded when you stop.
 */

const TYPES = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export const recordingSupported = () =>
  typeof window !== 'undefined' && !!window.MediaRecorder && !!navigator.mediaDevices?.getDisplayMedia;
export const canPickFile = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window;

function pickType() {
  return TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

function fileName(code, ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `Openroom ${code} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${ext}`;
}

/**
 * Starts a recording. Must be called from a click (the browser asks what to share).
 * Returns { stop, setAudioTracks, mimeType, toFile } and calls onStop(info) when
 * the recording ends (Stop pressed, or sharing stopped from the browser's bar).
 */
export async function startRecording({ code, audioTracks = [], saveToFile = true, onStop }) {
  const mimeType = pickType();
  const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';

  // Ask where to save first: the picker needs the click that started this.
  let writable = null;
  if (saveToFile && canPickFile()) {
    const handle = await window.showSaveFilePicker({
      suggestedName: fileName(code, ext),
      types: [{ description: 'Video', accept: { [mimeType.split(';')[0] || 'video/webm']: [`.${ext}`] } }],
    });
    writable = await handle.createWritable();
  }

  let display;
  try {
    display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false, // participants' audio is mixed in below
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'include',
    });
  } catch (e) {
    await writable?.abort?.().catch(() => {});
    throw e;
  }

  // Mix every voice into one track.
  const ctx = audioCtx();
  const mix = ctx.createMediaStreamDestination();
  const sources = new Map(); // track id -> source node
  const setAudioTracks = (tracks) => {
    const want = new Set(tracks.filter(Boolean).map((t) => t.id));
    for (const [id, node] of sources) {
      if (!want.has(id)) {
        node.disconnect();
        sources.delete(id);
      }
    }
    for (const t of tracks) {
      if (!t || sources.has(t.id) || t.readyState === 'ended') continue;
      const node = ctx.createMediaStreamSource(new MediaStream([t]));
      node.connect(mix);
      sources.set(t.id, node);
    }
  };
  setAudioTracks(audioTracks);

  const stream = new MediaStream([...display.getVideoTracks(), ...mix.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, {
    mimeType: mimeType || undefined,
    videoBitsPerSecond: 3_000_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks = [];
  let writing = Promise.resolve();
  let bytes = 0;
  rec.ondataavailable = (e) => {
    if (!e.data?.size) return;
    bytes += e.data.size;
    if (writable) writing = writing.then(() => writable.write(e.data)).catch((err) => console.error('[record] write failed', err));
    else chunks.push(e.data);
  };

  let stopped = false;
  const finish = new Promise((resolve) => {
    rec.onstop = async () => {
      for (const node of sources.values()) node.disconnect();
      sources.clear();
      display.getTracks().forEach((t) => t.stop());
      let savedAs = 'file';
      if (writable) {
        await writing;
        await writable.close().catch(() => {});
      } else {
        const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName(code, ext);
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        savedAs = 'download';
      }
      resolve({ bytes, savedAs });
      onStop?.({ bytes, savedAs });
    };
  });

  const stop = () => {
    if (stopped) return finish;
    stopped = true;
    if (rec.state !== 'inactive') rec.stop();
    return finish;
  };
  // "Stop sharing" in the browser's own bar also ends the recording.
  display.getVideoTracks()[0]?.addEventListener('ended', stop);

  rec.start(1000); // a chunk every second: written to disk as it goes
  return { stop, setAudioTracks, mimeType, toFile: !!writable, startedAt: Date.now() };
}
