/* Katanga Cross — audio/AudioEngine.js
 * Owns the single AudioContext, master bus, and the look-ahead sequencer that
 * drives the four tempo-locked layers from docs/ARCHITECTURE.md §7 (bed,
 * pulse, drive, ceremony), plus one-shot cues that keep TipTop's cue names.
 * No samples, no libraries. */

import { Events } from '../core/Config.js';
import { LikembeSynth } from './LikembeSynth.js';
import { PercussionSynth } from './PercussionSynth.js';
import { createNoiseBuffer, safeTime, clamp } from './utils.js';

const LOOKAHEAD_INTERVAL_MS = 25;
const SCHEDULE_AHEAD_SECONDS = 0.1;
const SWING = 0.58; // 58% swing on off-16ths
const STEPS_PER_BAR = 16;
const PATTERN_LENGTH = STEPS_PER_BAR * 2; // 2-bar loop

const CEREMONY_CHORD = [60, 63, 67, 74]; // Cm add9: C4 Eb4 G4 D5

// --- Fixed patterns (step index -> hit), see docs/ARCHITECTURE.md §7 -------

// Likembe ostinato: 2-bar pentatonic pattern, degree indices into scale().
const BED_LIKEMBE_PATTERN = new Map([
  [0, { degree: 0, vel: 0.9 }], [2, { degree: 2, vel: 0.55 }],
  [4, { degree: 4, vel: 0.7 }], [6, { degree: 2, vel: 0.45 }],
  [8, { degree: 3, vel: 0.8 }], [10, { degree: 2, vel: 0.5 }],
  [12, { degree: 0, vel: 0.6 }], [14, { degree: 4, vel: 0.45 }],
  [16, { degree: 0, vel: 0.9 }], [18, { degree: 2, vel: 0.55 }],
  [20, { degree: 3, vel: 0.7 }], [22, { degree: 2, vel: 0.45 }],
  [24, { degree: 4, vel: 0.8 }], [26, { degree: 3, vel: 0.5 }],
  [28, { degree: 2, vel: 0.55 }], [30, { degree: 0, vel: 0.45 }],
]);
// Soft shaker on the "and" 8ths — bed layer texture.
const BED_SHAKER_STEPS = new Set([2, 6, 10, 14, 18, 22, 26, 30]);

// Pulse (1 bar, repeats): kick on 1 and the "and" of 2, tom on 3, rim on 4.
const PULSE_KICK_STEPS = new Set([0, 6]);
const PULSE_TOM_STEPS = new Set([8]);
const PULSE_RIM_STEPS = new Set([12]);

// Drive (1 bar, repeats): double-time shaker (every 16th), djembe on the "and" 8ths.
const DRIVE_SLAP_STEPS = new Set([2, 6, 10, 14]);
// Second likembe voice, an octave up, answering on the bed's rests (odd steps, 2-bar).
const DRIVE_LIKEMBE_PATTERN = new Map([
  [1, { degree: 4, vel: 0.4 }], [5, { degree: 3, vel: 0.35 }],
  [9, { degree: 2, vel: 0.4 }], [13, { degree: 0, vel: 0.35 }],
  [17, { degree: 4, vel: 0.4 }], [21, { degree: 3, vel: 0.35 }],
  [25, { degree: 2, vel: 0.4 }], [29, { degree: 0, vel: 0.35 }],
]);

// Ceremony (1 bar, repeats): slit-drum on every beat.
const CEREMONY_SLIT_STEPS = new Set([0, 4, 8, 12]);

// --- Small UI helpers -------------------------------------------------------

function makeArpeggio(degrees, octave, vel, spacing = 0.07) {
  return (engine, t) => {
    degrees.forEach((d, i) => engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(d, octave), t + i * spacing, vel));
  };
}

function spinCue(index) {
  const degrees = [index, index + 1, index + 2];
  return makeArpeggio(degrees, 0, 0.75, 0.09);
}

function lineCue(index) {
  const base = index % 5;
  return makeArpeggio([base, base + 1, base + 2], 0, 0.55 + 0.03 * (index % 3), 0.08);
}

// Win jingle ladder, growing in length/brightness. Threshold `min` is a
// fraction of config.winTiers.big, built at cue-table construction time.
const WIN_LADDER_SPEC = [
  { key: 'win-00', frac: 0, notes: 2, octave: 0, vel: 0.5 },
  { key: 'win-01', frac: 0.15, notes: 3, octave: 0, vel: 0.55 },
  { key: 'win-10', frac: 0.3, notes: 4, octave: 1, vel: 0.6 },
  { key: 'win-11', frac: 0.55, notes: 5, octave: 1, vel: 0.65 },
  { key: 'win-20', frac: 1.0, notes: 6, octave: 1, vel: 0.7 },
  { key: 'win-21', frac: 1.7, notes: 7, octave: 2, vel: 0.75 },
  { key: 'win-3', frac: 40 / 15, notes: 8, octave: 2, vel: 0.8, slit: true },
  { key: 'win-4', frac: 100 / 15, notes: 9, octave: 2, vel: 0.85, slit: true },
];

function winCue(spec) {
  return (engine, t) => {
    for (let i = 0; i < spec.notes; i++) {
      engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(i % 5, spec.octave), t + i * 0.08, spec.vel);
    }
    if (spec.slit) engine.percFX.slit(t, 0.6);
  };
}

function winJingleLoop(notesPerCycle, intervalMs, octave) {
  return (engine) => {
    let stopped = false;
    let i = 0;
    let timeoutId = null;
    const tick = () => {
      if (stopped) return;
      const t = engine.ctx.currentTime + 0.02;
      const deg = i % notesPerCycle;
      engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(deg, octave), t, 0.55 + 0.04 * deg);
      i++;
      timeoutId = setTimeout(tick, intervalMs);
    };
    tick();
    return { stop() { stopped = true; if (timeoutId) clearTimeout(timeoutId); } };
  };
}

function ceremonyBurst(tier) {
  const notes = tier === 1 ? 5 : tier === 2 ? 7 : 9;
  return (engine, t) => {
    engine.percFX.padOn(t, CEREMONY_CHORD);
    engine.percFX.slit(t, 0.8);
    engine.percFX.slit(t + 0.5, 0.7);
    for (let i = 0; i < notes; i++) {
      engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(i % 5, 1), t + i * 0.1, 0.7);
    }
    engine.percFX.padOff(t + notes * 0.1 + 0.3);
  };
}

function scatterWinCue(count) {
  return (engine, t) => {
    for (let i = 0; i < count + 2; i++) {
      engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(i % 5, 1), t + i * 0.07, 0.65);
    }
    engine.percFX.slit(t, 0.6);
  };
}

function anticipationCue(engine) {
  let stopped = false;
  let iter = 0;
  let timeoutId = null;
  const tick = () => {
    if (stopped) return;
    const t = engine.ctx.currentTime + 0.02;
    engine.percFX.shaker(t, 0.5);
    if (iter % 2 === 0) {
      engine.percFX.tom(t, 0.6);
      engine.percFX.tom(t + 0.09, 0.4);
    }
    iter++;
    const interval = Math.max(90, 260 - iter * 8); // accelerating heartbeat
    timeoutId = setTimeout(tick, interval);
  };
  tick();
  return { stop() { stopped = true; if (timeoutId) clearTimeout(timeoutId); } };
}

function powerWinRise(engine, t) {
  const ctx = engine.ctx;
  const dur = 0.8;
  const src = ctx.createBufferSource();
  src.buffer = engine._riserBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1;
  filter.frequency.setValueAtTime(200, t);
  filter.frequency.exponentialRampToValueAtTime(4000, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0005, t);
  g.gain.exponentialRampToValueAtTime(0.4, t + dur * 0.8);
  g.gain.exponentialRampToValueAtTime(0.0005, t + dur + 0.05);
  src.connect(filter).connect(g).connect(engine.oneShotBus);
  src.start(t);
  src.stop(t + dur + 0.1);
  src.onended = () => { try { src.disconnect(); filter.disconnect(); g.disconnect(); } catch (_e) { /* ignore */ } };
  for (let i = 0; i < 6; i++) {
    engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(i, 1), t + i * (dur / 6), 0.5 + i * 0.05);
  }
}

function powerWinTopSound(engine, t) {
  engine.percFX.slit(t, 0.9);
  [0, 2, 4, 7].forEach((d, i) => engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(d, 2), t + i * 0.03, 0.85));
}

function ringBell0(engine, t) {
  engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(0, 1), t, 0.9);
  engine.likembeFX.pluck(engine.likembeFX.degreeToMidi(0, 2), t + 0.02, 0.6);
}

function buildCueTable(winTiers) {
  const big = winTiers?.big ?? 15;
  const table = {
    'button-low': (e, t) => e._uiBlip(300, t, 0.09, 0.35),
    'button-high': (e, t) => e._uiBlip(900, t, 0.07, 0.3),
    'reel-stop': (e, t) => { e.percFX.slap(t, 0.7); e.percFX.rim(t + 0.02, 0.5); },
    anticipation: (e) => anticipationCue(e),
    'scatter-entry': (e, t) => {
      [0, 2, 4, 7].forEach((d, i) => e.likembeFX.pluck(e.likembeFX.degreeToMidi(d, 1), t + i * 0.06, 0.8));
      e.percFX.slit(t, 0.7);
    },
    'win-jingle-00': winJingleLoop(3, 220, 0),
    'win-jingle-01': winJingleLoop(4, 190, 0),
    'win-jingle-1': winJingleLoop(5, 160, 1),
    'win-jingle-mega': winJingleLoop(6, 120, 2),
    'big-win': ceremonyBurst(1),
    'mega-big-win': ceremonyBurst(2),
    'super-mega-big-win': ceremonyBurst(3),
    power_win_rise: powerWinRise,
    power_win_topSound: powerWinTopSound,
    'ring-bell-0': ringBell0,
  };
  for (let i = 0; i < 5; i++) table[`spin-${i}`] = spinCue(i);
  for (let i = 0; i < 10; i++) table[`line-${i}`] = lineCue(i);
  for (const spec of WIN_LADDER_SPEC) table[spec.key] = winCue(spec);
  for (const n of [3, 4, 5]) table[`scatter_win_${n}`] = scatterWinCue(n);
  // Attach the resolved win-tier thresholds (in win multiple units) for SoundState/AudioEngine use.
  table.__winLadderThresholds = WIN_LADDER_SPEC.map((s) => ({ key: s.key, min: s.frac * big }));
  return table;
}

export class AudioEngine {
  constructor(bus, config) {
    this.bus = bus;
    this.config = config;
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.oneShotBus = null;
    this.layers = { bed: null, pulse: null, drive: null, ceremony: null };

    this.intensity = 0;
    this.muted = false;
    this._running = false;
    this._unlocked = false;
    this._schedulerId = null;
    this._nextStepTime = 0;
    this._stepIndex = 0;
    this._ceremonyActive = false;
    this._warnedCues = new Set();
    this._unsubs = [];

    this._cueTable = buildCueTable(config?.winTiers);

    this._attachUnlockListener();
    this._wireBus();
  }

  // --- lifecycle -------------------------------------------------------

  _attachUnlockListener() {
    if (typeof document === 'undefined') return;
    const handler = () => this.unlock();
    this._unlockHandler = handler;
    document.addEventListener('pointerdown', handler, { once: true });
    document.addEventListener('keydown', handler, { once: true });
  }

  /** Create/resume the AudioContext. Safe to call more than once. Call from a user gesture. */
  unlock() {
    this._ensureContext();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this._unlocked) {
      this._unlocked = true;
      if (typeof document !== 'undefined' && this._unlockHandler) {
        document.removeEventListener('pointerdown', this._unlockHandler);
        document.removeEventListener('keydown', this._unlockHandler);
      }
    }
  }

  _ensureContext() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; // iOS Safari fallback
    this.ctx = new AC();
    this._buildGraph();
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.compressor = ctx.createDynamicsCompressor();
    this.master = ctx.createGain();
    this.master.gain.value = this.config?.audio?.masterGain ?? 0.8;
    this.compressor.connect(this.master);
    this.master.connect(ctx.destination);

    this.oneShotBus = ctx.createGain();
    this.oneShotBus.gain.value = 1;
    this.oneShotBus.connect(this.compressor);

    for (const name of Object.keys(this.layers)) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.compressor);
      this.layers[name] = g;
    }

    // Looping-layer voices, each with its own destination gain.
    this.likembeBed = new LikembeSynth(ctx, this.layers.bed);
    this.likembeDriveHigh = new LikembeSynth(ctx, this.layers.drive);
    this.percBed = new PercussionSynth(ctx, this.layers.bed);
    this.percPulse = new PercussionSynth(ctx, this.layers.pulse);
    this.percDrive = new PercussionSynth(ctx, this.layers.drive);
    this.percCeremony = new PercussionSynth(ctx, this.layers.ceremony);

    // One-shot cue voices, routed straight to the one-shot bus (not gated by layer intensity).
    this.likembeFX = new LikembeSynth(ctx, this.oneShotBus);
    this.percFX = new PercussionSynth(ctx, this.oneShotBus);

    this._riserBuffer = createNoiseBuffer(ctx, 1.0);
  }

  /** Start the look-ahead sequencer (layers stay silent until setIntensity()/start() apply gains). */
  start() {
    this._ensureContext();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this._running) return;
    this._running = true;
    this._stepIndex = 0;
    this._nextStepTime = this.ctx.currentTime + 0.05;
    this._schedulerId = setInterval(() => this._scheduleAhead(), LOOKAHEAD_INTERVAL_MS);
    this._applyLayerGains(true);
  }

  stop() {
    this._running = false;
    if (this._schedulerId) {
      clearInterval(this._schedulerId);
      this._schedulerId = null;
    }
  }

  // --- intensity / mute --------------------------------------------------

  setIntensity(level) {
    this.intensity = clamp(Math.round(level), 0, 3);
    if (this.ctx) this._applyLayerGains(false);
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.oneShotBus) {
      this.oneShotBus.gain.cancelScheduledValues(t);
      this.oneShotBus.gain.setValueAtTime(this.oneShotBus.gain.value, t);
      this.oneShotBus.gain.linearRampToValueAtTime(this.muted ? 0 : 1, t + 0.05);
    }
    this._applyLayerGains(true);
  }

  get isMuted() {
    return this.muted;
  }

  _applyLayerGains(immediate) {
    const ctx = this.ctx;
    const spb = 60 / (this.config?.audio?.bpm ?? 104);
    const rampTime = immediate ? 0.05 : spb; // cross-fade over the next beat
    const t = ctx.currentTime;
    const level = this.intensity;
    const targets = {
      bed: 0.55,
      pulse: level >= 1 ? 0.7 : 0,
      drive: level >= 2 ? 0.65 : 0,
      ceremony: level >= 3 ? 0.6 : 0,
    };
    for (const name of Object.keys(targets)) {
      const g = this.layers[name].gain;
      const target = this.muted ? 0 : targets[name];
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(target, t + rampTime);
    }

    const nowCeremony = level >= 3 && !this.muted;
    if (nowCeremony && !this._ceremonyActive) {
      this.percCeremony.padOn(t + rampTime * 0.2, CEREMONY_CHORD);
    } else if (!nowCeremony && this._ceremonyActive) {
      this.percCeremony.padOff(t + rampTime * 0.2);
    }
    this._ceremonyActive = nowCeremony;
  }

  // --- sequencer -----------------------------------------------------------

  _scheduleAhead() {
    const ctx = this.ctx;
    while (this._nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SECONDS) {
      this._scheduleStep(this._stepIndex, this._nextStepTime);
      this._advanceStep();
    }
  }

  _advanceStep() {
    const spb = 60 / (this.config?.audio?.bpm ?? 104);
    const sixteenth = spb / 4;
    const pairDur = sixteenth * 2;
    const isOffBeat = this._stepIndex % 2 === 1;
    const stepDur = isOffBeat ? pairDur * (1 - SWING) : pairDur * SWING;
    this._nextStepTime += stepDur;
    this._stepIndex = (this._stepIndex + 1) % PATTERN_LENGTH;
  }

  _scheduleStep(step, time) {
    const barStep = step % STEPS_PER_BAR;

    // bed: likembe ostinato + soft shaker (always scheduled; layer gain gates audibility)
    const bedNote = BED_LIKEMBE_PATTERN.get(step);
    if (bedNote) this.likembeBed.pluck(this.likembeBed.degreeToMidi(bedNote.degree), time, bedNote.vel);
    if (BED_SHAKER_STEPS.has(step)) this.percBed.shaker(time, 0.15);

    // pulse: kick + tom + rim
    if (PULSE_KICK_STEPS.has(barStep)) this.percPulse.kick(time, 0.9);
    if (PULSE_TOM_STEPS.has(barStep)) this.percPulse.tom(time, 0.8);
    if (PULSE_RIM_STEPS.has(barStep)) this.percPulse.rim(time, 0.7);

    // drive: double-time shaker + djembe slaps + answering octave-up likembe
    this.percDrive.shaker(time, 0.25);
    if (DRIVE_SLAP_STEPS.has(barStep)) this.percDrive.slap(time, 0.7);
    const driveNote = DRIVE_LIKEMBE_PATTERN.get(step);
    if (driveNote) this.likembeDriveHigh.pluck(this.likembeDriveHigh.degreeToMidi(driveNote.degree, 1), time, driveNote.vel);

    // ceremony: slit-drum on the beat (pad is handled by padOn/padOff on intensity transitions)
    if (CEREMONY_SLIT_STEPS.has(barStep)) this.percCeremony.slit(time, 0.55);
  }

  // --- one-shot cues ---------------------------------------------------

  cue(name, opts = {}) {
    this._ensureContext();
    const handler = this._cueTable[name];
    if (!handler) {
      if (!this._warnedCues.has(name)) {
        console.warn(`[AudioEngine] unknown cue "${name}"`);
        this._warnedCues.add(name);
      }
      return undefined;
    }
    const t = safeTime(this.ctx, opts.time);
    return handler(this, t, opts);
  }

  /** Pick a win-jingle cue name from a win multiple (amount/bet), per config.winTiers. */
  cueForWinMultiple(mult) {
    const thresholds = this._cueTable.__winLadderThresholds;
    let chosen = thresholds[0].key;
    for (const th of thresholds) if (mult >= th.min) chosen = th.key;
    return chosen;
  }

  _uiBlip(freq, time, dur = 0.08, velocity = 0.3) {
    const ctx = this.ctx;
    const t0 = safeTime(ctx, time);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0005, velocity), t0);
    gain.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    osc.connect(gain).connect(this.oneShotBus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
    osc.onended = () => { try { osc.disconnect(); gain.disconnect(); } catch (_e) { /* ignore */ } };
  }

  // --- bus wiring --------------------------------------------------------

  _wireBus() {
    this._unsubs.push(
      this.bus.on(Events.AUDIO_CUE, ({ name, intensity } = {}) => {
        if (typeof intensity === 'number') this.setIntensity(intensity);
        if (name) this.cue(name);
      }),
      this.bus.on('ui:sound:toggle', () => this.setMuted(!this.muted)),
    );
    // Events.STATE_CHANGED -> intensity is handled by SoundState (see SoundState.js),
    // which owns the full events->intensity table per docs/ARCHITECTURE.md §7.
  }

  destroy() {
    this.stop();
    for (const off of this._unsubs) off();
    this._unsubs = [];
    if (typeof document !== 'undefined' && this._unlockHandler) {
      document.removeEventListener('pointerdown', this._unlockHandler);
      document.removeEventListener('keydown', this._unlockHandler);
    }
  }
}
