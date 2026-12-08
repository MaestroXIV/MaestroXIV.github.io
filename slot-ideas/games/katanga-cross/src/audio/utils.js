/* Katanga Cross — audio/utils.js
 * Small shared helpers for the procedural Web Audio engine: noise-buffer reuse,
 * a soft voice-count cap (CPU friendliness), dB<->gain, MIDI<->Hz, and a
 * "never schedule in the past" time clamp. No external libraries. */

const MAX_VOICES = 40;
const noiseBufferCache = new WeakMap(); // ctx -> Map(secondsKey -> AudioBuffer)
const voiceCounts = new WeakMap(); // ctx -> number

/** Convert dB to a linear gain multiplier. */
export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

/** MIDI note number -> frequency in Hz (A4 = 69 = 440Hz). */
export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Clamp a value between lo and hi. */
export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** Never schedule audio in the past: at least 10ms after "now". */
export function safeTime(ctx, t) {
  return Math.max(ctx.currentTime + 0.01, t == null ? ctx.currentTime : t);
}

/**
 * A short mono white-noise buffer, cached per (ctx, duration) so repeated
 * percussion/pluck hits reuse the same underlying buffer instead of
 * allocating a fresh one every time.
 */
export function createNoiseBuffer(ctx, seconds = 1.0) {
  let cache = noiseBufferCache.get(ctx);
  if (!cache) {
    cache = new Map();
    noiseBufferCache.set(ctx, cache);
  }
  const key = Math.round(seconds * 1000);
  const cached = cache.get(key);
  if (cached) return cached;
  const length = Math.max(1, Math.round(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  cache.set(key, buffer);
  return buffer;
}

/**
 * Reserve one of a small pool of concurrent "voices" so the total number of
 * simultaneously-ringing synth voices stays CPU friendly. Returns a release
 * function to call when the voice's nodes are done, or null if the engine is
 * already at capacity (caller should skip triggering that hit).
 */
export function tryAcquireVoice(ctx) {
  const n = voiceCounts.get(ctx) || 0;
  if (n >= MAX_VOICES) return null;
  voiceCounts.set(ctx, n + 1);
  let released = false;
  return function release() {
    if (released) return;
    released = true;
    voiceCounts.set(ctx, Math.max(0, (voiceCounts.get(ctx) || 1) - 1));
  };
}

/** Safely disconnect a list of AudioNodes, ignoring any already-disconnected. */
export function disconnectAll(nodes) {
  for (const n of nodes) {
    if (!n) continue;
    try { n.disconnect(); } catch (_err) { /* already disconnected */ }
  }
}
