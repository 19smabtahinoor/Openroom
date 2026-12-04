import { GtcrnWorkletNode, RnnoiseWorkletNode, loadGtcrn, loadRnnoise } from '@sapphi-red/web-noise-suppressor';
import gtcrnWorklet from '@sapphi-red/web-noise-suppressor/gtcrnWorklet.js?url';
import gtcrnWasm from '@sapphi-red/web-noise-suppressor/gtcrn.wasm?url';
import rnnoiseWorklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasm from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import { audioCtx } from '../hooks/misc';

/*
 * "Strong" noise cancellation: an AI speech-enhancement model that keeps your
 * voice and removes everything else (fans, traffic, typing, TV, people nearby).
 *
 *   mic -> high-pass (rumble, desk thumps) -> AI model -> gentle leveller
 *       -> soft limiter -> clean track
 *
 * Model: GTCRN, a small speech-enhancement network, with RNNoise as a fallback.
 * Both run as WebAssembly inside an AudioWorklet on the audio thread, so they
 * keep working when the tab is in the background. The browser's own noise
 * suppression is switched off for this mode so the two don't fight.
 */

const models = new WeakMap(); // AudioContext -> Promise<{ make(ctx) }>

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
    if (ctx.audioWorklet && ctx.sampleRate === 48000) loadModel(ctx).catch(() => {});
  } catch {
    /* no audio */
  }
}

/** Returns { track, stop, model } – a cleaned-up copy of the raw mic track. */
export async function createNoiseProcessor(raw) {
  const ctx = audioCtx();
  if (!ctx.audioWorklet || ctx.sampleRate !== 48000) throw new Error('AI noise removal needs a 48 kHz AudioWorklet');
  const model = await loadModel(ctx);

  const src = ctx.createMediaStreamSource(new MediaStream([raw]));
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 80;
  hp.Q.value = 0.7;
  const ai = model.make(ctx);
  // Evens out loud and quiet speech without pumping.
  const level = ctx.createDynamicsCompressor();
  level.threshold.value = -30;
  level.knee.value = 20;
  level.ratio.value = 2.5;
  level.attack.value = 0.008;
  level.release.value = 0.25;
  const makeup = ctx.createGain();
  makeup.gain.value = 1.4;
  // Catches sudden peaks so nothing clips.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.1;
  const dest = ctx.createMediaStreamDestination();
  dest.channelCount = 1;

  src.connect(hp).connect(ai).connect(level).connect(makeup).connect(limiter).connect(dest);
  const track = dest.stream.getAudioTracks()[0];
  if ('contentHint' in track) track.contentHint = 'speech';

  return {
    track,
    model: model.name,
    stop: () => {
      try {
        src.disconnect();
        ai.disconnect();
        ai.destroy?.();
        limiter.disconnect();
      } catch {
        /* already disconnected */
      }
      track.stop();
      raw.stop();
    },
  };
}
