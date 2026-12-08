/* Katanga Cross MenuOverlay — full-screen overlay with game info, history, turbo, sound, etc. */

import { Events } from '../core/Config.js';

export class MenuOverlay {
  constructor(bus, config, root = document.body) {
    this.bus = bus;
    this.config = config;
    this.root = root;
    this.container = root.querySelector('#menu-overlay');
    this.isOpen = false;
    this.isSoundEnabled = true;
    this.isTurboEnabled = false;

    if (!this.container) {
      this._createOverlay();
    }

    this._setupEventListeners();
  }

  _createOverlay() {
    this.container = document.createElement('div');
    this.container.id = 'menu-overlay';
    this.container.className = 'menu-overlay hidden';
    this.root.appendChild(this.container);
  }

  _setupEventListeners() {
    // Listen to menu button
    this.bus.on(Events.UI_MENU, () => this.open());

    // Close on backdrop click
    this.container?.addEventListener('click', (e) => {
      if (e.target === this.container) {
        this.close();
      }
    });
  }

  render() {
    if (!this.container) return;

    const soundState = this.isSoundEnabled ? 'ON' : 'OFF';
    const turboState = this.isTurboEnabled ? 'ON' : 'OFF';

    const html = `
      <div class="menu-content">
        <div class="menu-title">MENU</div>
        <button class="menu-button" id="menu-info">
          <span>Game Info</span>
          <span>→</span>
        </button>
        <button class="menu-button" id="menu-history">
          <span>History</span>
          <span>→</span>
        </button>
        <button class="menu-button toggle" id="menu-turbo">
          <span>Turbo</span>
          <span class="toggle-state">${turboState}</span>
        </button>
        <button class="menu-button toggle" id="menu-sound">
          <span>Sound</span>
          <span class="toggle-state">${soundState}</span>
        </button>
        <button class="menu-button" id="menu-close">
          <span>Close</span>
          <span>✕</span>
        </button>
      </div>
    `;

    this.container.innerHTML = html;

    // Attach listeners
    const infoBtn = this.container.querySelector('#menu-info');
    const historyBtn = this.container.querySelector('#menu-history');
    const turboBtn = this.container.querySelector('#menu-turbo');
    const soundBtn = this.container.querySelector('#menu-sound');
    const closeBtn = this.container.querySelector('#menu-close');

    infoBtn?.addEventListener('click', () => {
      this.bus.emit(Events.UI_PAYTABLE);
      this.close();
    });

    historyBtn?.addEventListener('click', () => {
      // Stub: history feature not implemented yet
      console.log('History button clicked');
      this.close();
    });

    turboBtn?.addEventListener('click', () => {
      this.isTurboEnabled = !this.isTurboEnabled;
      this.bus.emit(Events.UI_TURBO_TOGGLE);
      this.render();
    });

    soundBtn?.addEventListener('click', () => {
      this.isSoundEnabled = !this.isSoundEnabled;
      this.bus.emit('ui:sound:toggle');
      this.render();
    });

    closeBtn?.addEventListener('click', () => this.close());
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

  setTurboState(enabled) {
    this.isTurboEnabled = enabled;
  }

  setSoundState(enabled) {
    this.isSoundEnabled = enabled;
  }
}
