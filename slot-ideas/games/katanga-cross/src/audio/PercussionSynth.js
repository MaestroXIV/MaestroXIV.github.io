/* Katanga Cross — audio/PercussionSynth.js
 * Synthesized percussion voices for the pulse/drive/ceremony layers, per
 * docs/ARCHITECTURE.md §7: kick, ngoma tom, djembe slap, rim/click, shaker,
 * slit-drum, and a sustained "ceremony pad". No samples, no libraries. */

import { midiToFreq, safeTime, createNoiseBuffer, tryAcquireVoice, disconnectAll } from './utils.js';

export class PercussionSynth {
  constructor(ctx, destination) {
    this.ctx = ctx;
    this.destination = destination;
    this._pad = null; // { master, voices } — sustained ceremony pad, see padOn/padOff
  }

  /** Kick: sine pitch drop 150 -> 45Hz, ~180ms. */
  kick(time, velocity = 1) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const dur = 0.18;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t0);
    osc.frequency.exponentialRampToValueAtTime(45, t0 + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0005, vel), t0);
    gain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    osc.connect(gain).connect(this.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    osc.onended = () => { disconnectAll([osc, gain]); release(); };
  }

  /** Ngoma low tom: sine 90Hz + noise, ~350ms. */
  tom(time, velocity = 1) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const dur = 0.35;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, t0);
    osc.frequency.exponentialRampToValueAtTime(78, t0 + dur);
    const toneGain = ctx.createGain();
    toneGain.gain.setValueAtTime(Math.max(0.0005, vel * 0.9), t0);
    toneGain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.4);
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 300;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(Math.max(0.0005, vel * 0.35), t0);
    noiseGain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur * 0.6);

    osc.connect(toneGain).connect(this.destination);
    noise.connect(noiseFilter).connect(noiseGain).connect(this.destination);

    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    noise.start(t0);
    noise.stop(t0 + dur * 0.6 + 0.02);
    osc.onended = () => { disconnectAll([osc, toneGain, noise, noiseFilter, noiseGain]); release(); };
  }

  /** Djembe slap: bandpassed noise ~1.2kHz + short sine 220Hz, ~90ms. */
  slap(time, velocity = 1) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const dur = 0.09;

    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200;
    bp.Q.value = 2.2;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(Math.max(0.0005, vel * 0.8), t0);
    noiseGain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 220;
    const toneGain = ctx.createGain();
    toneGain.gain.setValueAtTime(Math.max(0.0005, vel * 0.5), t0);
    toneGain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur * 0.7);

    noise.connect(bp).connect(noiseGain).connect(this.destination);
    osc.connect(toneGain).connect(this.destination);

    noise.start(t0);
    noise.stop(t0 + dur + 0.02);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    noise.onended = () => { disconnectAll([noise, bp, noiseGain, osc, toneGain]); release(); };
  }

  /** Rim/click: filtered noise ~3kHz, ~25ms. */
  rim(time, velocity = 1) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const dur = 0.025;

    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.04);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3000;
    bp.Q.value = 3;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0005, vel * 0.6), t0);
    gain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    noise.connect(bp).connect(gain).connect(this.destination);
    noise.start(t0);
    noise.stop(t0 + dur + 0.01);
    noise.onended = () => { disconnectAll([noise, bp, gain]); release(); };
  }

  /** Shaker: highpassed noise burst, ~40ms, velocity-shaped. */
  shaker(time, velocity = 1) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const dur = 0.04;

    const noise = ctx.createBufferSource();
    noise.buffer = createNoiseBuffer(ctx, 0.06);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4500;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0005, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, vel * 0.5), t0 + dur * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    noise.connect(hp).connect(gain).connect(this.destination);
    noise.start(t0);
    noise.stop(t0 + dur + 0.01);
    noise.onended = () => { disconnectAll([noise, hp, gain]); release(); };
  }

  /** Slit-drum: two detuned square-ish tones 180/240Hz, ~400ms, lowpassed. */
  slit(time, velocity = 1) {
    const ctx = this.ctx;
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const vel = clamp01(velocity);
    const dur = 0.4;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.Q.value = 0.7;
    lp.connect(this.destination);

    const oscA = ctx.createOscillator();
    oscA.type = 'square';
    oscA.frequency.value = 180;
    const gA = ctx.createGain();
    gA.gain.setValueAtTime(Math.max(0.0005, vel * 0.35), t0);
    gA.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);

    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.value = 240;
    oscB.detune.value = -6;
    const gB = ctx.createGain();
    gB.gain.setValueAtTime(Math.max(0.0005, vel * 0.3), t0);
    gB.gain.exponentialRampToValueAtTime(0.0005, t0 + dur * 0.85);

    oscA.connect(gA).connect(lp);
    oscB.connect(gB).connect(lp);

    oscA.start(t0);
    oscA.stop(t0 + dur + 0.03);
    oscB.start(t0);
    oscB.stop(t0 + dur + 0.03);
    oscA.onended = () => { disconnectAll([oscA, gA, oscB, gB, lp]); release(); };
  }

  /**
   * Ceremony pad on: 3 detuned sines per chord tone, slow 400ms attack,
   * sustains until padOff() is called. `chordMidis` defaults to Cm add9.
   */
  padOn(time, chordMidis = [60, 63, 67, 74]) {
    const ctx = this.ctx;
    if (this._pad) this._stopPadImmediately();
    const release = tryAcquireVoice(ctx);
    if (!release) return;
    const t0 = safeTime(ctx, time);
    const attack = 0.4;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, t0);
    master.gain.linearRampToValueAtTime(0.5, t0 + attack);
    master.connect(this.destination);

    const voices = [];
    const perVoiceGain = 1 / (chordMidis.length * 3);
    for (const midi of chordMidis) {
      const freq = midiToFreq(midi);
      for (const detune of [-8, 0, 8]) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.value = perVoiceGain;
        osc.connect(g).connect(master);
        osc.start(t0);
        voices.push({ osc, g });
      }
    }
    this._pad = { master, voices, release };
  }

  /** Ceremony pad off: 1.2s release, then tears down nodes. */
  padOff(time) {
    if (!this._pad) return;
    const ctx = this.ctx;
    const t0 = safeTime(ctx, time);
    const { master, voices, release } = this._pad;
    this._pad = null;

    const releaseDur = 1.2;
    master.gain.cancelScheduledValues(t0);
    master.gain.setValueAtTime(master.gain.value, t0);
    master.gain.linearRampToValueAtTime(0.0001, t0 + releaseDur);

    const stopAt = t0 + releaseDur + 0.05;
    for (const { osc } of voices) osc.stop(stopAt);
    voices[voices.length - 1].osc.onended = () => {
      disconnectAll(voices.flatMap(({ osc, g }) => [osc, g]));
      disconnectAll([master]);
      release();
    };
  }

  /** Internal: hard-stop a currently-ringing pad (used if padOn is re-triggered). */
  _stopPadImmediately() {
    const { master, voices, release } = this._pad;
    this._pad = null;
    try {
      const t = this.ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(0.0001, t);
      for (const { osc } of voices) osc.stop(t + 0.02);
    } catch (_err) { /* ignore */ }
    disconnectAll(voices.flatMap(({ osc, g }) => [osc, g]));
    disconnectAll([master]);
    release();
  }
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}
