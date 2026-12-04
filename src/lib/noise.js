import { audioCtx } from '../hooks/misc';

/*
 * "Strong" noise cancellation, layered on top of the browser's own suppression:
 *   high-pass (rumble, hum, desk thumps) -> low-pass (hiss) -> gentle compressor
 *   -> adaptive noise gate.
 * The gate runs in an AudioWorklet on the audio thread, so it keeps working
 * when the tab is in the background (normal timers get throttled there).
 * It learns the room's noise floor continuously and only opens for sound that
 * stands clearly above it, with a short hold so word endings aren't clipped.
 */
const GATE_SRC = `
class OpenroomGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.floor = 0.004;
    this.g = 0;
    this.hold = 0;
  }
  process(inputs, outputs) {
    const inp = inputs[0];
    const out = outputs[0];
    if (!inp || !inp.length) return true;
    const ch0 = inp[0];
    const n = ch0.length;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += ch0[i] * ch0[i];
    const rms = Math.sqrt(sum / n);

    // Noise floor: drops quickly to quiet moments, rises very slowly.
    this.floor = rms < this.floor ? this.floor * 0.9 + rms * 0.1 : this.floor * 0.9998 + rms * 0.0002;
    if (this.floor < 0.0004) this.floor = 0.0004;

    const open = rms > Math.max(this.floor * 3.2, 0.006);
    if (open) this.hold = sampleRate * 0.35;
    else this.hold -= n;
    const target = this.hold > 0 ? 1 : 0.02; // ~ -34 dB when closed: quiet, not dead

    for (let c = 0; c < out.length; c++) {
      const src = inp[c] || ch0;
      const dst = out[c];
      let g = this.g;
      for (let i = 0; i < n; i++) {
        g += (target - g) * (target > g ? 0.012 : 0.0006); // fast attack, smooth release
        dst[i] = src[i] * g;
      }
      if (c === out.length - 1) this.g = g;
    }
    return true;
  }
}
registerProcessor('openroom-gate', OpenroomGate);
`;

const loaded = new WeakMap();
function loadWorklet(ctx) {
  if (!loaded.has(ctx)) {
    const url = URL.createObjectURL(new Blob([GATE_SRC], { type: 'application/javascript' }));
    loaded.set(
      ctx,
      ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)),
    );
  }
  return loaded.get(ctx);
}

/** Returns { track, stop } – a cleaned-up copy of the raw mic track. */
export async function createNoiseProcessor(raw) {
  const ctx = audioCtx();
  if (!ctx.audioWorklet) return { track: raw, stop: () => raw.stop() };
  await loadWorklet(ctx);

  const src = ctx.createMediaStreamSource(new MediaStream([raw]));
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 90;
  hp.Q.value = 0.7;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 7600;
  lp.Q.value = 0.7;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -28;
  comp.knee.value = 18;
  comp.ratio.value = 3;
  comp.attack.value = 0.005;
  comp.release.value = 0.2;
  const gate = new AudioWorkletNode(ctx, 'openroom-gate', { channelCount: 1, channelCountMode: 'explicit' });
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 1;

  src.connect(hp).connect(lp).connect(comp).connect(gate).connect(dest);
  const track = dest.stream.getAudioTracks()[0];

  return {
    track,
    stop: () => {
      try {
        src.disconnect();
        gate.disconnect();
      } catch {
        /* already disconnected */
      }
      track.stop();
      raw.stop();
    },
  };
}
