/* Katanga Cross — audio/SoundState.js
 * Pure mapping from game events (docs/ARCHITECTURE.md §4) to AudioEngine
 * calls (docs/ARCHITECTURE.md §7). Holds no audio nodes itself — table-driven
 * so the state->intensity/cue rules stay easy to read and change. */

import { Events, States } from '../core/Config.js';

const IDLE_FADE_MS = 6000;

// Base intensity per game state (docs/ARCHITECTURE.md §7 + task spec).
// SPINNING and IDLE are handled specially below (idle fade / immediate snap-up).
const STATE_BASE_INTENSITY = {
  [States.BOOT]: 0,
  [States.BET_LOCK]: 1,
  [States.SPINNING]: 1,
  [States.EVALUATE]: 1,
  [States.SHOW_WINS]: 1,
  [States.BIG_WIN]: 3,
  [States.FS_INTRO]: 2,
  [States.FS_SPIN]: 2,
  [States.FS_EXIT]: 1,
  [States.ERROR]: 0,
};

const SPIN_CUE_COUNT = 5;

export class SoundState {
  constructor(bus, engine) {
    this.bus = bus;
    this.engine = engine;

    this._baseIntensity = 0;
    this._scatterBoost = 0;
    this._spinCueIndex = 0;
    this._currentBet = 1;
    this._lastTotalAmount = 0;
    this._idleTimer = null;
    this._anticipationHandle = null;
    this._unsubs = [];

    this._wire();
  }

  _wire() {
    const { bus } = this;
    this._unsubs.push(
      bus.on(Events.STATE_CHANGED, (p) => this._onStateChanged(p)),
      bus.on(Events.REELS_ANTICIPATION, () => this._onAnticipation()),
      bus.on(Events.REELS_ALL_STOPPED, () => this._onAllStopped()),
      bus.on(Events.REELS_REEL_STOPPED, () => this.engine.cue('reel-stop')),
      bus.on(Events.EVAL_SCATTER, (p) => this._onScatter(p)),
      bus.on(Events.EVAL_LINE_WIN, (p) => this._onLineWin(p)),
      bus.on(Events.EVAL_TOTAL, (p) => this._onTotal(p)),
      bus.on(Events.UI_SPIN, () => this._onSpin()),
      bus.on(Events.FS_ENTER, () => this._onFsEnter()),
      bus.on(Events.BET_CHANGED, (p) => this._onBetChanged(p)),
    );
  }

  destroy() {
    this._clearIdleTimer();
    for (const off of this._unsubs) off();
    this._unsubs = [];
  }

  // --- helpers ------------------------------------------------------------

  _clearIdleTimer() {
    if (this._idleTimer) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
  }

  _applyIntensity() {
    const level = Math.min(3, this._baseIntensity + this._scatterBoost);
    this.engine.setIntensity(level);
  }

  // --- event handlers -------------------------------------------------------

  _onBetChanged({ bet, amount } = {}) {
    const value = bet ?? amount;
    if (typeof value === 'number' && value > 0) this._currentBet = value;
  }

  _onStateChanged({ to } = {}) {
    this._clearIdleTimer();

    if (to === States.IDLE) {
      // Idle keeps whatever energy it had, then fades to 0 after 6s — unless
      // a new spin snaps it back up first (see below).
      this._scatterBoost = 0;
      this._idleTimer = setTimeout(() => {
        this._baseIntensity = 0;
        this._applyIntensity();
      }, IDLE_FADE_MS);
      return;
    }

    if (to === States.SPINNING) {
      // Immediately 1 while spinning, no fade.
      this._baseIntensity = 1;
      this._scatterBoost = 0;
      this._applyIntensity();
      return;
    }

    const base = STATE_BASE_INTENSITY[to];
    if (typeof base === 'number') {
      this._baseIntensity = base;
      this._applyIntensity();
    }

    if (to === States.BIG_WIN) {
      const name = this._pendingBigWinName ?? 'big-win';
      this._pendingBigWinName = null;
      this.engine.cue(name);
    }
  }

  _onAnticipation() {
    this._baseIntensity = Math.max(this._baseIntensity, 2);
    this._applyIntensity();
    if (!this._anticipationHandle) {
      this._anticipationHandle = this.engine.cue('anticipation');
    }
  }

  _onAllStopped() {
    if (this._anticipationHandle) {
      this._anticipationHandle.stop?.();
      this._anticipationHandle = null;
    }
  }

  _onScatter({ count } = {}) {
    if (count >= 2) {
      this._scatterBoost += 1;
      this._applyIntensity();
    }
  }

  _onLineWin({ line } = {}) {
    const idx = typeof line === 'number' ? ((line - 1) % 10 + 10) % 10 : 0;
    this.engine.cue(`line-${idx}`);
  }

  _onTotal({ amount } = {}) {
    this._lastTotalAmount = amount ?? 0;
    if (!amount || amount <= 0) return;
    const mult = this._currentBet > 0 ? amount / this._currentBet : 0;
    const winTiers = this.engine.config?.winTiers ?? {};
    const big = winTiers.big ?? 15;
    const mega = winTiers.mega ?? 40;
    const superTier = winTiers.super ?? 100;

    if (mult >= big) {
      // Big-win presentation: state machine will move to BIG_WIN, which
      // fires the matching ceremony burst in _onStateChanged-adjacent logic below.
      this._pendingBigWinName = mult >= superTier ? 'super-mega-big-win' : mult >= mega ? 'mega-big-win' : 'big-win';
    } else {
      this.engine.cue(this.engine.cueForWinMultiple(mult));
    }
  }

  _onSpin() {
    this.engine.cue(`spin-${this._spinCueIndex}`);
    this._spinCueIndex = (this._spinCueIndex + 1) % SPIN_CUE_COUNT;
  }

  _onFsEnter() {
    this.engine.cue('power_win_rise');
    setTimeout(() => this.engine.cue('power_win_topSound'), 750);
    this._baseIntensity = Math.max(this._baseIntensity, 2);
    this._applyIntensity();
  }
}
