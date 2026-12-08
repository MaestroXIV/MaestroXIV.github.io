/* Katanga Cross Paytable — scrollable overlay with feature, symbol pays, paylines, and rules */

import { Events } from '../core/Config.js';

export class Paytable {
  constructor(bus, config, root = document.body) {
    this.bus = bus;
    this.config = config;
    this.root = root;
    this.container = root.querySelector('#paytable-overlay');
    this.isOpen = false;
    this.currentBetIndex = config.bet.defaultIndex;

    if (!this.container) {
      this._createOverlay();
    }

    this._setupEventListeners();
  }

  _createOverlay() {
    this.container = document.createElement('div');
    this.container.id = 'paytable-overlay';
    this.container.className = 'paytable-overlay hidden';
    this.root.appendChild(this.container);
  }

  _setupEventListeners() {
    this.bus.on(Events.UI_PAYTABLE, () => this.open());
    this.bus.on(Events.BET_CHANGED, (p) => {
      this.currentBetIndex = this.config.bet.steps.indexOf(p.amount);
      if (this.isOpen) this.render();
    });
  }

  render() {
    if (!this.container) return;

    const totalBetMinor = this.config.bet.steps[this.currentBetIndex];
    const totalBetMajor = totalBetMinor / this.config.bet.minorUnits;

    let html = `
      <div class="paytable-header">
        <div class="paytable-title">PAYTABLE</div>
        <button class="paytable-close" id="paytable-close">✕</button>
      </div>
      <div class="paytable-content">
    `;

    // Feature section
    html += `
      <div class="paytable-section">
        <div class="paytable-section-title">Free Spins Feature</div>
        <div class="paytable-feature">
          <strong>Dikenga Cosmogram</strong> (scatter) lands 3+ times:
          <ul style="margin-left: 16px; margin-top: 8px; font-size: var(--font-small);">
            <li>3 Scatters → <strong>10 Free Spins</strong></li>
            <li>4 Scatters → <strong>15 Free Spins</strong></li>
            <li>5 Scatters → <strong>20 Free Spins</strong></li>
          </ul>
        </div>
        <div class="paytable-feature" style="margin-top: 12px;">
          Retrigger with 3+ more scatters during free spins. Scatter wins paid in addition to line wins.
        </div>
      </div>
    `;

    // Symbol pay table (at current bet)
    html += `
      <div class="paytable-section">
        <div class="paytable-section-title">Symbol Pays (at ${this.config.bet.currency} ${totalBetMajor.toFixed(2)} bet)</div>
        <table class="symbol-table">
          <thead>
            <tr>
              <th>Symbol</th>
              <th>2</th>
              <th>3</th>
              <th>4</th>
              <th>5</th>
            </tr>
          </thead>
          <tbody>
    `;

    this.config.symbols.forEach((sym) => {
      if (sym.id === this.config.scatter) return; // Scatter handled separately
      const pays = this.config.paytable[sym.id];
      html += `
        <tr>
          <td class="symbol-name">${sym.label}</td>
          <td>${pays[1] === 0 ? '—' : (pays[1] * totalBetMajor).toFixed(0)}</td>
          <td>${pays[2] === 0 ? '—' : (pays[2] * totalBetMajor).toFixed(0)}</td>
          <td>${pays[3] === 0 ? '—' : (pays[3] * totalBetMajor).toFixed(0)}</td>
          <td>${pays[4] === 0 ? '—' : (pays[4] * totalBetMajor).toFixed(0)}</td>
        </tr>
      `;
    });

    // Scatter
    const scatterSym = this.config.symbols.find((s) => s.id === this.config.scatter);
    const scatterPays = this.config.scatterPay;
    html += `
      <tr style="background: rgba(184, 115, 51, 0.15);">
        <td class="symbol-name"><strong>${scatterSym?.label}</strong></td>
        <td>${scatterPays[2] === 0 ? '—' : (scatterPays[2] * totalBetMajor).toFixed(0)}</td>
        <td>${scatterPays[3] === 0 ? '—' : (scatterPays[3] * totalBetMajor).toFixed(0)}</td>
        <td>${scatterPays[4] === 0 ? '—' : (scatterPays[4] * totalBetMajor).toFixed(0)}</td>
        <td>${scatterPays[5] === 0 ? '—' : (scatterPays[5] * totalBetMajor).toFixed(0)}</td>
      </tr>
    `;

    html += `
          </tbody>
        </table>
      </div>
    `;

    // Payline diagrams
    html += `
      <div class="paytable-section">
        <div class="paytable-section-title">Paylines</div>
        <div style="font-size: var(--font-small); color: var(--text-secondary); margin-bottom: 12px;">
          10 fixed paylines (left-to-right). Click to see line pattern.
        </div>
    `;

    this.config.lines.forEach((line) => {
      html += `
        <div style="margin-bottom: 16px;">
          <div style="font-weight: 600; color: var(--accent-gold); margin-bottom: 6px;">Line ${line.id}</div>
          <div class="payline-grid">
      `;
      for (let reel = 0; reel < this.config.grid.reels; reel++) {
        const rowIndex = line.rows[reel];
        for (let row = 0; row < this.config.grid.rows; row++) {
          const isActive = row === rowIndex ? 'active' : '';
          html += `<div class="payline-cell ${isActive}"></div>`;
        }
      }
      html += `
          </div>
        </div>
      `;
    });

    html += `</div>`;

    // Rules section
    html += `
      <div class="paytable-section">
        <div class="paytable-section-title">Rules</div>
        <div class="paytable-rules">
          <ul style="margin-left: 16px; line-height: 1.8;">
            <li>Wins evaluated <strong>left-to-right</strong> on fixed paylines.</li>
            <li>Highest win per line only.</li>
            <li><strong>Katanga Cross (wild)</strong> substitutes all symbols except scatter.</li>
            <li><strong>Dikenga (scatter)</strong> pays anywhere on the reels.</li>
            <li>All line wins and scatter wins are added together.</li>
          </ul>
          <div class="paytable-rtp">
            The theoretical RTP of this game is 96.00%
          </div>
        </div>
      </div>
    `;

    html += `
      </div>
    `;

    this.container.innerHTML = html;

    // Attach close listener
    const closeBtn = this.container.querySelector('#paytable-close');
    closeBtn?.addEventListener('click', () => this.close());

    // Close on backdrop click
    this.container.addEventListener('click', (e) => {
      if (e.target === this.container) {
        this.close();
      }
    });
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
