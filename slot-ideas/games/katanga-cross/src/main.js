/* Katanga Cross — bootstrap and wiring (docs/ARCHITECTURE.md §4).
 * Server mode:  ?server=http://host:8765  → ApiClient (Python igra())
 * Demo mode:    default                    → LocalEngine (in-browser, same math)         */
import { Config, Events, States } from './core/Config.js';
import { bus } from './core/EventBus.js';
import { LineEvaluator } from './core/LineEvaluator.js';
import { ReelController } from './core/ReelController.js';
import { GameStateMachine } from './core/GameStateMachine.js';
import { Hud, BetPanel, MenuOverlay, Paytable } from './ui/index.js';
import { AudioEngine, SoundState } from './audio/index.js';
import { ApiClient } from './net/ApiClient.js';
import { LocalEngine } from './net/LocalEngine.js';

const params = new URLSearchParams(location.search);
const ASSETS = window.__ASSETS__ || null;                      // single-file build map
const assetUrl = (p) => (ASSETS && ASSETS[p]) || p;

function money(minor) {
  const v = (minor / Config.bet.minorUnits).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${v} ${Config.bet.currency}`;
}

/** Minimal win/feature banner over the reels (Phase 2 replaces with WinPresenter). */
class Banner {
  constructor(el) { this.el = el; this._t = null; }
  show(title, sub = '', ms = 1600, cls = '') {
    clearTimeout(this._t);
    this.el.className = `win-banner ${cls}`;
    this.el.innerHTML = `<div class="win-banner-title">${title}</div>${sub ? `<div class="win-banner-sub">${sub}</div>` : ''}`;
    this.el.hidden = false;
    if (ms > 0) this._t = setTimeout(() => this.hide(), ms);
  }
  hide() { this.el.hidden = true; }
}

async function boot() {
  const canvas = document.getElementById('reels');
  const evaluator = new LineEvaluator(Config);
  const reels = new ReelController({ bus, config: Config, canvas, assetUrl });
  await reels.load();

  // UI
  const hud = new Hud(bus, Config, document);
  const betPanel = new BetPanel(bus, Config, document.body);
  const menu = new MenuOverlay(bus, Config, document.body);
  const paytable = new Paytable(bus, Config, document.body);
  const banner = new Banner(document.getElementById('win-banner'));

  // Audio
  const audio = new AudioEngine(bus, Config);
  const sound = new SoundState(bus, audio);
  bus.on('ui:sound:toggle', () => menu.setSoundState?.(!audio.isMuted));

  // Net
  const rtpVersion = Number(params.get('rtp') || 96);
  const server = params.get('server');
  let wallet = { balance: 1_000_000, betIndex: Config.bet.defaultIndex };
  let net;
  if (server) {
    net = new ApiClient(bus, Config, { baseUrl: server, rtpVersion });
    try { const h = await net.health(); console.info('[net] server', h); } catch (e) { console.warn('[net] server unreachable, falling back to demo engine', e); net = null; }
  }
  if (!net) net = new LocalEngine({ bus, config: Config, rtpVersion, balance: wallet.balance });
  window.__engine = net;

  // Game loop
  const fsm = new GameStateMachine({ bus, config: Config, reels, evaluator, wallet });
  window.__fsm = fsm;

  // Presentation wiring (reels highlight + banners)
  let lastWins = null;
  bus.on(Events.EVAL_LINE_WIN, (p) => {
    if (p.all) { lastWins = p; reels.highlight({ wins: p.wins, scatterPositions: p.scatter?.count >= 3 ? p.scatter.positions : [] }); }
    else if (lastWins) reels.highlight({ wins: lastWins.wins, scatterPositions: [], single: p });
  });
  bus.on(Events.EVAL_SCATTER, (p) => { if (p.count >= 3) reels.highlight({ wins: [], scatterPositions: p.positions }); });
  bus.on(Events.EVAL_TOTAL, (p) => { if (p.amount > 0) hud.setHint(`WIN ${money(p.amount)}`); });
  bus.on(Events.STATE_CHANGED, ({ to, tier, amount, spins, total }) => {
    if (to === States.IDLE || to === States.SPINNING || to === States.FS_SPIN) { reels.clearHighlight(); }
    if (to === States.BIG_WIN) banner.show(tier === 'super' ? 'SUPER MEGA WIN' : tier === 'mega' ? 'MEGA WIN' : 'BIG WIN', money(amount), Config.timings.bigWinMs, `tier-${tier}`);
    if (to === States.FS_INTRO) banner.show(`${spins} FREE SPINS`, 'Dikenga awakens', Config.timings.fsIntroMs, 'fs');
    if (to === States.FS_EXIT) banner.show('FREE SPINS OVER', `Total ${money(total)}`, Config.timings.fsIntroMs, 'fs');
    if (to === States.ERROR) banner.show('CONNECTION ERROR', 'Please try again', 2000, 'error');
  });
  bus.on(Events.NET_ERROR, ({ message, soft }) => { if (soft) hud.setHint(message === 'INSUFFICIENT_FUNDS' ? 'Insufficient balance' : message); });
  bus.on(Events.FS_SPIN, ({ remaining, total }) => hud.setHint(`FREE SPIN ${total - remaining + 1} / ${total}`));

  // Keyboard: space = spin/stop
  document.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); bus.emit(fsm.state === States.IDLE ? Events.UI_SPIN : Events.UI_STOP); } });

  fsm.start();
  document.body.classList.add('is-ready');
  console.info('[katanga] ready —', server ? 'server mode' : 'demo mode', 'rtpVersion', rtpVersion);
}

boot().catch((err) => { console.error('[katanga] boot failed', err); document.getElementById('hint-text').textContent = 'Failed to load: ' + err.message; });
