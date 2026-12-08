/* Katanga Cross BetPanel — bottom-sheet overlay for bet selection */

import { Events } from '../core/Config.js';

export class BetPanel {
  constructor(bus, config, root = document.body) {
    this.bus = bus;
    this.config = config;
    this.root = root;
    this.container = root.querySelector('#bet-panel');
    this.isOpen = false;
    this.currentBetIndex = config.bet.defaultIndex;

    if (!this.container) {
      this._createPanel();
    }

    this._setupEventListeners();
  }

  _createPanel() {
    this.container = document.createElement('div');
    this.container.id = 'bet-panel';
    this.container.className = 'bet-panel hidden';
    this.root.appendChild(this.container);
  }

  _setupEventListeners() {
    // Close on backdrop tap (click outside)
    this.container?.addEventListener('click', (e) => {
      if (e.target === this.container) {
        this.close();
      }
    });

    // Listen to bet button for opening
    this.bus.on(Events.UI_BET_DOWN, () => this.open());
  }

  render() {
    if (!this.container) return;

    const steps = this.config.bet.steps;
    const { currency } = this.config.bet;

    let html = `
      <div class="bet-header">SELECT BET</div>
      <div class="bet-chips">
    `;

    steps.forEach((step, idx) => {
      const majorValue = step / this.config.bet.minorUnits;
      const formatted = new Intl.NumberFormat('de-DE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(majorValue);
      const isActive = idx === this.currentBetIndex ? 'active' : '';
      html += `
        <button class="bet-chip ${isActive}" data-index="${idx}">
          <span>${formatted}</span>
          <span style="font-size: var(--font-xs); opacity: 0.8;">${currency}</span>
        </button>
      `;
    });

    html += `</div>`;

    // Plus/minus controls
    html += `
      <div class="bet-controls">
        <button class="bet-button" id="bet-minus" ${this.currentBetIndex === 0 ? 'disabled' : ''}>−</button>
        <button class="bet-button" id="bet-plus" ${this.currentBetIndex === steps.length - 1 ? 'disabled' : ''}>+</button>
      </div>
    `;

    this.container.innerHTML = html;

    // Attach chip listeners
    const chips = this.container.querySelectorAll('.bet-chip');
    chips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const index = parseInt(chip.dataset.index);
        this._setBetIndex(index);
        this.close();
      });
    });

    // Plus/minus button listeners
    const minusBtn = this.container.querySelector('#bet-minus');
    const plusBtn = this.container.querySelector('#bet-plus');

    minusBtn?.addEventListener('click', () => {
      if (this.currentBetIndex > 0) {
        this._setBetIndex(this.currentBetIndex - 1);
        this.render();
      }
    });

    plusBtn?.addEventListener('click', () => {
      if (this.currentBetIndex < steps.length - 1) {
        this._setBetIndex(this.currentBetIndex + 1);
        this.render();
      }
    });
  }

  _setBetIndex(index) {
    this.currentBetIndex = index;
    const betAmount = this.config.bet.steps[index];
    this.bus.emit(Events.BET_CHANGED, { amount: betAmount });
    this.bus.emit('ui:bet:set', { index });
  }

  open() {
    if (!this.container) return;
    this.isOpen = true;
    this.container.classList.remove('hidden');
    this.render();
  }

  close() {
    if (!this.container) return;
    this.isOpen = false;
    this.container.classList.add('hidden');
  }
}
