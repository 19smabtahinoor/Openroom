/*
 * Voice gate: silences what the AI model leaves behind between words.
 *
 * A fixed threshold can't work everywhere: next to a loud fan the model's
 * leftover noise is louder than in a quiet room. So the gate follows the
 * noise floor (the quieter moments of the last few seconds, which between
 * syllables are just leftover noise) and opens when the sound rises well
 * above it. It looks 10 ms ahead so the start of a word is never cut, holds
 * open briefly so word endings aren't either, and its threshold is capped so
 * normal speech always gets through.
 */

const SR = sampleRate; // AudioWorkletGlobalScope
const BLOCK = Math.round(SR / 100); // 10 ms
const HISTORY = 400; // blocks: the floor comes from the last 4 s
const FLOOR_PERCENTILE = 0.15; // not the minimum: leftover noise dips now and then
const OPEN_ABOVE_FLOOR = 12; // dB
const CLOSE_ABOVE_FLOOR = 8; // dB
const OPEN_MIN = -50; // dBFS: in a quiet room, open for anything above this
const CLOSE_MIN = -56;
const OPEN_MAX = -32; // dBFS: never ask for more than this, so voices always pass
const CLOSE_MAX = -38;
const HOLD_BLOCKS = 15; // stay open 150 ms after the voice drops
const CLOSED_GAIN = 0.003; // -50 dB
const ATTACK = 1 - Math.exp(-1 / (0.002 * SR)); // opens in ~2 ms
const RELEASE = 1 - Math.exp(-1 / (0.06 * SR)); // fades out over ~60 ms

class VoiceGateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.delay = new Float32Array(BLOCK); // look-ahead
    this.pos = 0;
    this.energy = 0;
    this.count = 0;
    this.smooth = -100; // dB, lightly smoothed block level for the floor
    this.history = new Float32Array(HISTORY).fill(0);
    this.sorted = new Float32Array(HISTORY);
    this.filled = 0;
    this.next = 0;
    this.open = false;
    this.hold = 0;
    this.gain = 1;
    this.target = 1;
  }

  update(levelDb) {
    // Floor: a low percentile of the smoothed level over the last 4 s.
    this.smooth = this.smooth * 0.7 + levelDb * 0.3;
    this.history[this.next] = this.smooth;
    this.next = (this.next + 1) % HISTORY;
    if (this.filled < HISTORY) this.filled++;
    const recent = this.sorted.subarray(0, this.filled);
    recent.set(this.history.subarray(0, this.filled));
    recent.sort();
    const floor = recent[Math.floor(this.filled * FLOOR_PERCENTILE)];

    const openAt = Math.min(OPEN_MAX, Math.max(OPEN_MIN, floor + OPEN_ABOVE_FLOOR));
    const closeAt = Math.min(CLOSE_MAX, Math.max(CLOSE_MIN, floor + CLOSE_ABOVE_FLOOR));
    if (levelDb > openAt) {
      this.open = true;
      this.hold = HOLD_BLOCKS;
    } else if (this.open && levelDb < closeAt && --this.hold <= 0) {
      this.open = false;
    }
    this.target = this.open ? 1 : CLOSED_GAIN;
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!output) return true;
    if (!input) {
      output.fill(0);
      return true;
    }
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      this.energy += x * x;
      if (++this.count === BLOCK) {
        this.update(10 * Math.log10(this.energy / BLOCK + 1e-12));
        this.energy = 0;
        this.count = 0;
      }
      this.gain += (this.target - this.gain) * (this.target > this.gain ? ATTACK : RELEASE);
      // Output the sample from 10 ms ago, so the gate decides before the sound plays.
      const delayed = this.delay[this.pos];
      this.delay[this.pos] = x;
      this.pos = (this.pos + 1) % BLOCK;
      output[i] = delayed * this.gain;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(output);
    return true;
  }
}

registerProcessor('openroom-voice-gate', VoiceGateProcessor);
