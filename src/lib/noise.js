import { GtcrnWorkletNode, RnnoiseWorkletNode, loadGtcrn, loadRnnoise } from '@sapphi-red/web-noise-suppressor';
import gtcrnWorklet from '@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url';
import gtcrnWasm from '@sapphi-red/web-noise-suppressor/gtcrn.wasm?url';
import rnnoiseWorklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasm from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import gateWorklet from './voiceGateWorklet.js?url&no-inline';
import { audioCtx } from '../hooks/misc';

/*
 * "Strong" noise cancellation: an AI speech-enhancement model that keeps your
 * voice and removes everything else (fans, traffic, typing, TV, people nearby).
 *
 *   mic -> high-pass (rumble, desk thumps) -> AI model -> gate -> gentle
 *       leveller -> soft limiter -> clean track
 *
 * The gate silences what the model leaves behind between words. It follows
 * the room's noise floor, so it works next to a loud fan as well as in a
 * quiet room, and it never closes on normal speech (see voiceGateWorklet.js).
 *
 * Model: GTCRN, a small speech-enhancement network, with RNNoise as a fallback.
 * Both run as WebAssembly inside an AudioWorklet on the audio thread, so they
 * keep working when the tab is in the background. The browser's own noise
 * suppression is switched off for this mode so the two don't fight.
 */

const models = new WeakMap(); // AudioContext -> Promise<{ make(ctx) }>
const gates = new WeakMap(); // AudioContext -> Promise<boolean>

function loadGate(ctx) {
  if (!gates.has(ctx)) gates.set(ctx, ctx.audioWorklet.addModule(gateWorklet).then(() => true, () => false));
  return gates.get(ctx);
}

function loadModel(ctx) {
  if (!models.has(ctx)) {
    const p = (async () => {
      try {
        const [bin] = await Promise.all([loadGtcrn({ url: gtcrnWasm }), ctx.audioWorklet.addModule(gtcrnWorklet)]);
        return { name: 'gtcrn', make: (c) => new GtcrnWorkletNode(c, { maxChannels: 1, wasmBinary: bin }) };
      } catch (e) {
        console.warn('[noise] GTCRN unavailable, using RNNoise', e);
        const [bin] = await Promise.all([
          loadRnnoise({ url: rnnoiseWasm, simdUrl: rnnoiseSimdWasm }),
          ctx.audioWorklet.addModule(rnnoiseWorklet),
        ]);
        return { name: 'rnnoise', make: (c) => new RnnoiseWorkletNode(c, { maxChannels: 1, wasmBinary: bin }) };
      }
    })();
    models.set(ctx, p);
    p.catch(() => models.delete(ctx));
  }
  return models.get(ctx);
}

/** Start downloading the model early (e.g. in the lobby) so Strong mode starts instantly. */
export function preloadNoiseModel() {
  try {
    const ctx = audioCtx();
    if (ctx.audioWorklet && ctx.sampleRate === 48000) {
      loadModel(ctx).catch(() => {});
      loadGate(ctx);
    }
  } catch {
    /* no audio */
  }
}

/** Returns { track, stop, model } – a cleaned-up copy of the raw mic track. */
export async function createNoiseProcessor(raw) {
  const ctx = audioCtx();
  if (!ctx.audioWorklet || ctx.sampleRate !== 48000) throw new Error('AI noise removal needs a 48 kHz AudioWorklet');
  const [model, hasGate] = await Promise.all([loadModel(ctx), loadGate(ctx)]);

  const src = ctx.createMediaStreamSource(new MediaStream([raw]));
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 80;
  hp.Q.value = 0.7;
  const ai = model.make(ctx);
  const gate = hasGate
    ? new AudioWorkletNode(ctx, 'openroom-voice-gate', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
    : null;
  // Evens out loud and quiet speech without pumping.
  const level = ctx.createDynamicsCompressor();
  level.threshold.value = -30;
  level.knee.value = 20;
  level.ratio.value = 2.5;
  level.attack.value = 0.008;
  level.release.value = 0.25;
  const makeup = ctx.createGain();
  makeup.gain.value = 1; // the voice already arrives at full level (see the channel note below)
  // Catches sudden peaks so nothing clips.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 1;

  // The model's output carries the voice on its first channel only; mixing
  // all channels down to the mono call track would halve its level (-6 dB).
  const voice = ctx.createChannelSplitter(2);
  const mono = ctx.createGain();
  mono.channelCount = 1;
  mono.channelCountMode = 'explicit';
  src.connect(hp).connect(ai).connect(voice);
  voice.connect(mono, 0);
  if (gate) mono.connect(gate).connect(level);
  else mono.connect(level);
  level.connect(makeup).connect(limiter).connect(dest);
  const track = dest.stream.getAudioTracks()[0];
  if ('contentHint' in track) track.contentHint = 'speech';

  // Safety net: your voice must never be lost to the model. If it crashes, or
  // turns sound into pure silence (a working model always lets something
  // through), skip it and send the voice with the rest of the chain.
  let bypassed = false;
  const bypass = (why) => {
    if (bypassed) return;
    bypassed = true;
    console.warn(`[noise] AI noise removal stopped working (${why}); sending your voice without it`);
    try {
      hp.disconnect(ai);
      ai.disconnect();
      mono.disconnect();
      gate?.disconnect();
    } catch {
      /* already disconnected */
    }
    hp.connect(level); // skip the gate too: it runs on the same audio worklets
  };
  ai.addEventListener?.('processorerror', () => bypass('processor error'));
  const inTap = ctx.createAnalyser();
  const outTap = ctx.createAnalyser();
  inTap.fftSize = outTap.fftSize = 1024;
  hp.connect(inTap);
  ai.connect(outTap); // listen before the gate: its silence between words is on purpose
  const buf = new Float32Array(1024);
  let dead = 0;
  const watch = setInterval(() => {
    if (bypassed) return clearInterval(watch);
    if (ctx.state !== 'running') return;
    inTap.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += v * v;
    const inRms = Math.sqrt(sum / buf.length);
    outTap.getFloatTimeDomainData(buf);
    let outPeak = 0;
    for (const v of buf) outPeak = Math.max(outPeak, Math.abs(v));
    if (inRms > 0.003 && outPeak < 1e-6) {
      if (++dead >= 6) bypass('no sound coming out'); // 1.5 s of sound in, nothing out of the model
    } else dead = 0;
  }, 250);

  return {
    track,
    model: model.name,
    stop: () => {
      clearInterval(watch);
      try {
        src.disconnect();
        ai.disconnect();
        ai.destroy?.();
        mono.disconnect();
        gate?.disconnect();
        limiter.disconnect();
      } catch {
        /* already disconnected */
      }
      track.stop();
      raw.stop();
    },
  };
}
