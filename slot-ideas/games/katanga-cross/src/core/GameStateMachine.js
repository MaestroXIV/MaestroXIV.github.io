/* Katanga Cross game loop (docs/ARCHITECTURE.md §5).
 *
 * The machine is server-authoritative: a spin is only allowed to *stop* once the round
 * result has arrived. It owns the wallet mirror (balance/bet), the free-spins bookkeeping
 * and the presentation sequencing; rendering, audio and networking hang off the bus.
 *
 * Dependencies are injected so the machine is unit-testable without a DOM:
 *   { bus, config, reels: ReelController-like, evaluator: LineEvaluator, wallet: {balance, betIndex} }
 */
import { Config, Events, States } from './Config.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class GameStateMachine {
  constructor({ bus, config = Config, reels, evaluator, wallet }) {
    this.bus = bus;
    this.c = config;
    this.reels = reels;
    this.evaluator = evaluator;
    this.wallet = Object.assign({ balance: 0, betIndex: config.bet.defaultIndex }, wallet);
    this.state = States.BOOT;
    this.turbo = false;
    this.auto = false;
    this.fs = { remaining: 0, total: 0, win: 0, queue: [] };
    this._round = null;          // last server payload (games[0].data)
    this._skip = false;          // user pressed stop during presentation
    this._wire();
  }

  // ------------------------------------------------------------------ public
  get betMinor() { return this.c.bet.steps[this.wallet.betIndex]; }
  get inFreeSpins() { return this.fs.remaining > 0 || this.state === States.FS_SPIN || this.state === States.FS_INTRO; }

  start() { this._go(States.IDLE); this.bus.emit(Events.BALANCE_CHANGED, { balance: this.wallet.balance }); this.bus.emit(Events.BET_CHANGED, { bet: this.betMinor, index: this.wallet.betIndex }); }

  // ------------------------------------------------------------------ wiring
  _wire() {
    const b = this.bus;
    b.on(Events.UI_SPIN, () => this._onSpinPressed());
    b.on(Events.UI_STOP, () => this._onStopPressed());
    b.on(Events.UI_BET_UP, () => this._changeBet(+1));
    b.on(Events.UI_BET_DOWN, () => this._changeBet(-1));
    b.on('ui:bet:set', ({ index }) => this._setBet(index));
    b.on(Events.UI_AUTO_TOGGLE, () => { this.auto = !this.auto; b.emit('ui:auto:changed', { auto: this.auto }); if (this.auto && this.state === States.IDLE) this._onSpinPressed(); });
    b.on(Events.UI_TURBO_TOGGLE, () => { this.turbo = !this.turbo; b.emit('ui:turbo:changed', { turbo: this.turbo }); });
    b.on(Events.NET_ERROR, ({ message }) => this._onError(message));
  }

  _go(next, payload = {}) {
    const from = this.state;
    this.state = next;
    this.bus.emit(Events.STATE_CHANGED, { from, to: next, ...payload });
  }

  // ------------------------------------------------------------------ betting
  _changeBet(dir) { this._setBet(this.wallet.betIndex + dir); }
  _setBet(index) {
    if (this.state !== States.IDLE) return;
    const n = this.c.bet.steps.length;
    this.wallet.betIndex = Math.min(n - 1, Math.max(0, index));
    this.bus.emit(Events.BET_CHANGED, { bet: this.betMinor, index: this.wallet.betIndex });
  }

  // ------------------------------------------------------------------ round
  async _onSpinPressed() {
    if (this.state !== States.IDLE) return;
    if (this.wallet.balance < this.betMinor) { this.bus.emit(Events.NET_ERROR, { message: 'INSUFFICIENT_FUNDS', soft: true }); this.auto = false; return; }
    await this._playBaseRound();
  }

  _onStopPressed() {
    // Slam reels if spinning and the result is in; otherwise skip win presentation.
    if (this.state === States.SPINNING) this.reels.requestStop();
    else if (this.state === States.SHOW_WINS || this.state === States.FS_SPIN) this._skip = true;
  }

  async _playBaseRound() {
    this._go(States.BET_LOCK);
    const bet = this.betMinor;
    this.wallet.balance -= bet;
    this.bus.emit(Events.BALANCE_CHANGED, { balance: this.wallet.balance });

    // fire request and start reels in parallel
    const response = this.bus.next(Events.NET_SPIN_RESPONSE);
    const failure = this.bus.next(Events.NET_ERROR);
    this.bus.emit(Events.NET_SPIN_REQUEST, { betMinor: bet, balanceMinor: this.wallet.balance });
    this._go(States.SPINNING);
    this.reels.spin({ turbo: this.turbo });

    const data = await Promise.race([response, failure.then((e) => { throw e; })]).catch((e) => { this._onError(e?.message || 'NETWORK'); return null; });
    if (!data) return;
    const round = data.games[0].data;
    this._round = round;

    await this._presentSpin(round, bet, false);

    // free spins
    if (round.fs && round.fs.total > 0) {
      await this._playFreeSpins(round, bet);
    }

    // settle: server balance is authoritative
    this.wallet.balance = data.balance;
    this.bus.emit(Events.BALANCE_CHANGED, { balance: this.wallet.balance });
    this._go(States.IDLE);

    if (this.auto) { await sleep(this.c.timings.autoDelayMs); if (this.auto && this.state === States.IDLE) this._onSpinPressed(); }
  }

  /** Stop reels on `spin.face`, evaluate & present. Shared by base and free spins. */
  async _presentSpin(spin, bet, isFree) {
    const evalr = this.evaluator.evaluate(spin.face);
    // anticipation: 2 scatters landed on reels 0..2 and a third possible
    const scatterReels = new Set(evalr.scatter.positions.map(([, r]) => r));
    const anticipateFrom = scatterReels.size >= 2 ? Math.max(...scatterReels) + 1 : null;

    await this.reels.stop({ face: spin.face, turbo: this.turbo, anticipateFrom, scatterReels });
    this._go(States.EVALUATE, { isFree });

    const multiple = spin.win / bet;
    this.bus.emit(Events.EVAL_TOTAL, { amount: spin.win, multiple, tier: this.evaluator.tier(multiple), isFree });
    if (evalr.scatter.count >= 2) this.bus.emit(Events.EVAL_SCATTER, { count: evalr.scatter.count, amount: evalr.scatter.pay * bet, positions: evalr.scatter.positions });

    if (spin.win > 0) {
      this._go(States.SHOW_WINS, { isFree });
      await this._cycleWins(evalr, bet);
      const tier = this.evaluator.tier(multiple);
      if (tier) { this._go(States.BIG_WIN, { tier, amount: spin.win }); await sleep(this.turbo ? this.c.timings.bigWinMs / 2 : this.c.timings.bigWinMs); }
    }
    return evalr;
  }

  async _cycleWins(evalr, bet) {
    this._skip = false;
    const wins = evalr.lineWins.map((w) => ({ ...w, amount: w.pay * bet }));
    const perLine = this.turbo ? 0 : this.c.timings.lineCycleMs;
    // all-lines flash first, then one by one (skipped in turbo)
    this.bus.emit(Events.EVAL_LINE_WIN, { all: true, wins, scatter: evalr.scatter });
    if (perLine === 0) { await sleep(this.c.timings.stopBounceMs * 2); return; }
    for (const w of wins) {
      if (this._skip) break;
      this.bus.emit(Events.EVAL_LINE_WIN, { ...w, all: false });
      await sleep(perLine);
    }
  }

  async _playFreeSpins(round, bet) {
    const spins = round.fs.spins;
    this.fs = { remaining: round.fs.triggered, total: round.fs.triggered, win: 0, queue: spins.slice() };
    this._go(States.FS_INTRO, { spins: round.fs.triggered });
    this.bus.emit(Events.FS_ENTER, { spins: round.fs.triggered });
    await sleep(this.c.timings.fsIntroMs);

    for (const spin of this.fs.queue) {
      this._go(States.FS_SPIN, { remaining: this.fs.remaining, total: this.fs.total });
      this.bus.emit(Events.FS_SPIN, { remaining: this.fs.remaining, total: this.fs.total });
      this.fs.remaining -= 1;
      this.reels.spin({ turbo: this.turbo, free: true });
      await sleep(this.turbo ? this.c.timings.reelSpinMsTurbo : this.c.timings.reelSpinMs);
      await this._presentSpin(spin, bet, true);
      this.fs.win += spin.win;
      if (spin.retrigger) { this.fs.remaining += spin.retrigger; this.fs.total += spin.retrigger; this.bus.emit(Events.FS_RETRIGGER, { added: spin.retrigger, remaining: this.fs.remaining }); }
    }
    this._go(States.FS_EXIT, { total: this.fs.win });
    this.bus.emit(Events.FS_EXIT, { total: this.fs.win, spins: this.fs.total });
    await sleep(this.c.timings.fsIntroMs);
    this.fs = { remaining: 0, total: 0, win: 0, queue: [] };
  }

  _onError(message) {
    this.auto = false;
    if (this.state === States.IDLE || this.state === States.BOOT) return;
    this.reels.abort?.();
    this._go(States.ERROR, { message });
    // soft errors return to idle so the player can retry
    setTimeout(() => this._go(States.IDLE), 50);
  }
}
