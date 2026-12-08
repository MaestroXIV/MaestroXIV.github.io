/* Katanga Cross HUD — renders clock, game name, balance, bet, hint, and manages control states */

import { Events, States } from '../core/Config.js';

export class Hud {
  constructor(bus, config, root = document.body) {
    this.bus = bus;
    this.config = config;
    this.root = root;

    // DOM elements
    this.clockEl = root.querySelector('.status-clock');
    this.hintEl = root.querySelector('#hint-text');
    this.spinBtn = root.querySelector('#btn-spin');
    this.menuBtn = root.querySelector('#btn-menu');
    this.autoBtn = root.querySelector('#btn-auto');
    this.betBtn = root.querySelector('#btn-bet');
    this.balanceAmount = root.querySelector('#balance-amount');
    this.balanceCredits = root.querySelector('#balance-credits');
    this.betAmount = root.querySelector('#bet-amount');
    this.betCredits = root.querySelector('#bet-credits');
    this.featureSpins = root.querySelector('#feature-spins');

    // State
    this.currentState = States.BOOT;
    this.isAutoActive = false;
    this.isTurboActive = false;
    this.currentBalanceMinor = 0;
    this.currentBetMinor = 0;
    this.spinLongPressTimer = null;
    this.spinLongPressDuration = 600; // ms

    // Bind event listeners
    this.spinBtn?.addEventListener('mousedown', () => this._onSpinDown());
    this.spinBtn?.addEventListener('touchstart', () => this._onSpinDown());
    this.spinBtn?.addEventListener('mouseup', () => this._onSpinUp());
    this.spinBtn?.addEventListener('touchend', () => this._onSpinUp());
    this.spinBtn?.addEventListener('mouseleave', () => this._onSpinUp());
    this.spinBtn?.addEventListener('touchcancel', () => this._onSpinUp());
    this.spinBtn?.addEventListener('click', () => this._onSpinClick());

    this.menuBtn?.addEventListener('click', () => this.bus.emit(Events.UI_MENU));
    this.autoBtn?.addEventListener('click', () => this._onAutoToggle());
    this.betBtn?.addEventListener('click', () => this._onBetClick());

    // Listen to bus events
    this.bus.on(Events.BALANCE_CHANGED, (p) => this._onBalanceChanged(p));
    this.bus.on(Events.BET_CHANGED, (p) => this._onBetChanged(p));
    this.bus.on(Events.STATE_CHANGED, (p) => this._onStateChanged(p));
    this.bus.on(Events.FS_ENTER, (p) => this._onFreeSpinsEnter(p));
    this.bus.on(Events.FS_RETRIGGER, (p) => this._onFreeSpinsRetrigger(p));
    this.bus.on(Events.FS_EXIT, () => this._onFreeSpinsExit());
    this.bus.on('ui:turbo:changed', ({ turbo }) => { this.isTurboActive = turbo; this.spinBtn?.classList.toggle('is-turbo', turbo); });
    this.bus.on('ui:auto:changed', ({ auto }) => { this.isAutoActive = auto; this.autoBtn?.classList.toggle('active', auto); });

    // Clock tick (update every 30s)
    this._updateClock();
    setInterval(() => this._updateClock(), 30000);
  }

  _updateClock() {
    if (!this.clockEl) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    this.clockEl.textContent = `${hh}:${mm}`;
  }

  /** Format minor currency units to "1 234,50 KES" style */
  formatMoney(minorUnits) {
    const { currency, minorUnits: minorPerUnit } = this.config.bet;
    const majorValue = minorUnits / minorPerUnit;
    const formatted = new Intl.NumberFormat('de-DE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(majorValue);
    return formatted;
  }

  /** Set hint text (e.g., "Press Spin To Start", "Hold Spin For Turbo") */
  setHint(text) {
    if (this.hintEl) {
      this.hintEl.textContent = text;
    }
  }

  /** Update balance display */
  _onBalanceChanged(payload) {
    const amount = payload.balance ?? payload.amount; // minor units
    this.currentBalanceMinor = amount;
    if (this.balanceAmount) {
      this.balanceAmount.textContent = this.formatMoney(amount);
    }
    if (this.balanceCredits) {
      const credits = amount;
      this.balanceCredits.textContent = `${credits} credits`;
    }
  }

  /** Update bet display */
  _onBetChanged(payload) {
    const amount = payload.bet ?? payload.amount; // minor units
    this.currentBetMinor = amount;
    if (this.betAmount) {
      this.betAmount.textContent = this.formatMoney(amount);
    }
    if (this.betCredits) {
      const credits = amount;
      this.betCredits.textContent = `${credits} credits`;
    }
  }

  /** Update control states based on game state */
  _onStateChanged(payload) {
    const { to } = payload;
    this.currentState = to;

    // Disable controls during spinning or evaluating
    const isSpinning = to === States.SPINNING || to === States.EVALUATE || to === States.SHOW_WINS;
    const isFS = to.startsWith('FS_');
    const isHeavyState = isSpinning || to === States.BIG_WIN || isFS;

    this.menuBtn?.classList.toggle('is-disabled', isHeavyState);
    this.autoBtn?.classList.toggle('is-disabled', isHeavyState);
    this.betBtn?.classList.toggle('is-disabled', isHeavyState);

    // Spin button stays live while spinning (acts as STOP) and during win presentation (skip)
    const spinDisabled = to === States.BET_LOCK || to === States.EVALUATE || to === States.BIG_WIN || to === States.FS_INTRO || to === States.FS_EXIT || to === States.BOOT;
    this.spinBtn?.toggleAttribute('disabled', spinDisabled);
    this.spinBtn?.classList.toggle('is-disabled', spinDisabled);
    this.menuBtn?.toggleAttribute('disabled', isHeavyState);
    this.autoBtn?.toggleAttribute('disabled', isHeavyState);
    this.betBtn?.toggleAttribute('disabled', isHeavyState);

    // Update hint text
    if (to === States.IDLE) {
      this.setHint(this.isTurboActive ? 'Turbo Mode: Spin Fast' : 'Press Spin To Start');
    } else if (to === States.SPINNING) {
      this.setHint('Spinning...');
      this.spinBtn?.classList.add('is-spinning');
    } else if (to === States.SHOW_WINS) {
      this.setHint('Evaluating wins...');
    } else if (isFS) {
      this.setHint('FREE SPINS');
    }

    // Clear spinning animation when not spinning
    if (!isSpinning) {
      this.spinBtn?.classList.remove('is-spinning');
    }
  }

  _onFreeSpinsEnter(payload) {
    const { spins } = payload;
    if (this.featureSpins) {
      this.featureSpins.textContent = spins;
      this.featureSpins.classList.add('pulse');
    }
  }

  _onFreeSpinsRetrigger(payload) {
    const { added } = payload;
    const current = parseInt(this.featureSpins?.textContent || '0');
    if (this.featureSpins) {
      this.featureSpins.textContent = current + added;
    }
  }

  _onFreeSpinsExit() {
    if (this.featureSpins) {
      this.featureSpins.textContent = '0';
      this.featureSpins.classList.remove('pulse');
    }
  }

  _onSpinDown() {
    if (this.spinBtn?.hasAttribute('disabled')) return;
    if (this.spinLongPressTimer) return;
    this.spinLongPressTimer = setTimeout(() => {
      this.bus.emit(Events.UI_TURBO_TOGGLE);
      this.isTurboActive = !this.isTurboActive;
      this.spinBtn?.classList.toggle('is-turbo', this.isTurboActive);
      this.setHint(this.isTurboActive ? 'Turbo On' : 'Turbo Off');
      this.spinLongPressTimer = null;
      this._swallowClick = true;
    }, this.spinLongPressDuration);
  }

  _onSpinUp() {
    if (this.spinLongPressTimer) {
      clearTimeout(this.spinLongPressTimer);
      this.spinLongPressTimer = null;
    }
  }

  _onSpinClick() {
    // Single click: emit spin event only if not currently held for turbo
    if (this._swallowClick) { this._swallowClick = false; return; }
    if (this.spinBtn?.hasAttribute('disabled')) return;
    if (this.currentState === States.IDLE) this.bus.emit(Events.UI_SPIN);
    else this.bus.emit(Events.UI_STOP);
  }

  _onAutoToggle() {
    if (this.autoBtn?.hasAttribute('disabled')) return;
    this.isAutoActive = !this.isAutoActive;
    this.autoBtn?.classList.toggle('active', this.isAutoActive);
    this.bus.emit(Events.UI_AUTO_TOGGLE);
  }

  _onBetClick() {
    if (this.betBtn?.hasAttribute('disabled')) return;
    this.bus.emit(Events.UI_BET_DOWN); // Open bet panel (handled separately)
  }
}
