/* Katanga Cross — audio/LikembeSynth.js
 * A procedural thumb-piano (likembe) voice. Each note is two detuned partials
 * (a sine fundamental + a ~2.76x inharmonic partial, -14dB, both short
 * exponential decays) plus a 4ms noise "pluck" transient, all through a soft
 * highpass. See docs/ARCHITECTURE.md §7. No samples, no libraries. */

import { dbToGain, midiToFreq, safeTime, createNoiseBuffer, tryAcquireVoice, disconnectAll } from './utils.js';

// C Eb F G Bb — Bb-minor-pentatonic-ish set, tonic C4 = 60 (docs/ARCHITECTURE.md §7).
const SCALE_INTERVALS = [0, 3, 5, 7, 10];
const TONIC_MIDI = 60; // C4

const INHARMONIC_RATIO = 2.76;
const INHARMONIC_DB = -14;
const DECAY_SECONDS = 0.9;
const HIGHPASS_HZ = 170;

export class LikembeSynth {
  constructor(ctx, destination) {
    this.ctx = ctx;
    this.destination = destination;
  }

  /** The scale-degree intervals (semitones from tonic) patterns are written against. */
  scale() {
    return SCALE_INTERVALS.slice();
  }

  /** Turn a scale degree (may be negative or > length, wraps octaves) into a MIDI note. */
  degreeToMidi(degree, octave = 0) {
    const len = SCALE_INTERVALS.length;
    const wrapped = ((degree % len) + len) % len;
    const extraOctaves = Math.floor(degree / len);
    return TONIC_MIDI + SCALE_INTERVALS[wrapped] + 12 * (octave + extraOctaves);
  }

  midiToFreq(midi) {
    return midiToFreq(midi);
  }

  /** Pluck one note. `time` is an AudioContext time; `velocity` in [0,1]. */
  pluck(midi, time, velocity = 0.8) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return; // at voice cap — drop the hit rather than pile up nodes

    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const freq = midiToFreq(midi);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = HIGHPASS_HZ;
    hp.Q.value = 0.25;
    hp.connect(this.destination);

    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 1;
    voiceGain.connect(hp);

    // Fundamental — sine, short exponential decay.
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = freq;
    const g1 = ctx.createGain();
    const peak1 = Math.max(0.0005, vel * 0.9);
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.exponentialRampToValueAtTime(peak1, t0 + 0.006);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + DECAY_SECONDS);
    osc1.connect(g1).connect(voiceGain);

    // Inharmonic partial — triangle, ~2.76x fundamental, -14dB, decays a bit faster.
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = freq * INHARMONIC_RATIO;
    osc2.detune.value = 7;
    const g2 = ctx.createGain();
    const peak2 = Math.max(0.0005, vel * 0.9 * dbToGain(INHARMONIC_DB));
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.exponentialRampToValueAtTime(peak2, t0 + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + DECAY_SECONDS * 0.65);
    osc2.connect(g2).connect(voiceGain);

    // 4ms noise "pluck" transient.
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createNoiseBuffer(ctx, 0.03);
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = Math.min(6000, freq * 3);
    noiseFilter.Q.value = 1.1;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(Math.max(0.0005, vel * 0.5), t0);
    noiseGain.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.004);
    noiseSrc.connect(noiseFilter).connect(noiseGain).connect(voiceGain);

    const stopAt = t0 + DECAY_SECONDS + 0.05;
    osc1.start(t0);
    osc1.stop(stopAt);
    osc2.start(t0);
    osc2.stop(t0 + DECAY_SECONDS * 0.65 + 0.05);
    noiseSrc.start(t0);
    noiseSrc.stop(t0 + 0.01);

    const cleanup = () => {
      disconnectAll([osc1, g1, osc2, g2, noiseSrc, noiseFilter, noiseGain, voiceGain, hp]);
      release();
    };
    // osc1 rings longest — clean up (and free the voice slot) when it ends.
    osc1.onended = cleanup;
  }
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}
