/* In-browser round engine (demo mode / hosted artifact). JS port of KatangaCross.spin():
 * roll on real strips → evaluate (LineEvaluator, bit-exact) → RTP respin dial → free spins.
 * Produces the same payload shape as the Python igra() so GameStateMachine cannot tell the difference.
 * RNG: xoshiro128** seeded from crypto (or a given seed for tests). Not a certified RNG — demo only. */
import { Config, Events } from '../core/Config.js';
import { LineEvaluator } from '../core/LineEvaluator.js';
import { BASE_REELSETS, BASE_WEIGHTS, FS_REELSETS, FS_WEIGHTS, RESPIN_HF0, RESPIN_BASIC_RTP } from './reels.js';

export function makeRng(seed) {
  let s = new Uint32Array(4);
  if (seed === undefined) { crypto.getRandomValues(s); }
  else { let x = seed >>> 0; for (let i = 0; i < 4; i++) { x = (x + 0x9E3779B9) >>> 0; let z = x; z = Math.imul(z ^ (z >>> 16), 0x85EBCA6B) >>> 0; z = Math.imul(z ^ (z >>> 13), 0xC2B2AE35) >>> 0; s[i] = (z ^ (z >>> 16)) >>> 0; } }
  const rotl = (x, k) => ((x << k) | (x >>> (32 - k))) >>> 0;
  return {
    random() {
      const result = (Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0);
      const t = (s[1] << 9) >>> 0;
      s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11);
      return result / 4294967296;
    },
    integers(n) { return Math.floor(this.random() * n); },
  };
}

export class LocalEngine {
  constructor({ bus, config = Config, rtpVersion = 96, seed, latencyMs = 120, balance = 1_000_000 } = {}) {
    this.bus = bus; this.c = config; this.rtp = rtpVersion / 100; this.rng = makeRng(seed);
    this.latencyMs = latencyMs; this.balance = balance;
    this.ev = new LineEvaluator(config);
    this.rows = config.grid.rows; this.nreels = config.grid.reels;
    this.stats = { rounds: 0, wagered: 0, won: 0, triggers: 0 };
    if (bus) bus.on(Events.NET_SPIN_REQUEST, ({ betMinor }) => {
      const data = this.igra({ betValue: betMinor, balance: this.balance });
      setTimeout(() => bus.emit(Events.NET_SPIN_RESPONSE, data), this.latencyMs);
    });
  }

  _pick(weights) { const u = this.rng.random(); let acc = 0; for (let i = 0; i < weights.length; i++) { acc += weights[i]; if (u < acc) return i; } return weights.length - 1; }

  roll(free = false) {
    const sets = free ? FS_REELSETS : BASE_REELSETS;
    const reels = sets[this._pick(free ? FS_WEIGHTS : BASE_WEIGHTS)];
    const face = [];
    for (let j = 0; j < this.nreels; j++) {
      const reel = reels[j]; const start = this.rng.integers(reel.length); const col = [];
      for (let i = 0; i < this.rows; i++) col.push(reel[(start + 1 + i) % reel.length]);   // near-miss row above
      face.push(col);
    }
    return face;
  }

  respin(win) {
    const w = (1 / RESPIN_HF0) * (1 - this.rtp / RESPIN_BASIC_RTP);
    if (this.rtp <= RESPIN_BASIC_RTP && win !== 0) return this.rng.random() < w;
    if (this.rtp > RESPIN_BASIC_RTP && win === 0) return this.rng.random() < -w;
    return false;
  }

  /** One full round in × total bet; mirrors KatangaCross.spin(). */
  round() {
    let face = this.roll(false); let r = this.ev.evaluate(face);
    if (this.respin(r.win + (r.fsTriggered ? 1 : 0))) { face = this.roll(false); r = this.ev.evaluate(face); }
    const fsSpins = []; let remaining = r.fsTriggered; let guard = 0;
    while (remaining > 0 && guard++ < 10000) {
      remaining--; const f = this.roll(true); const fr = this.ev.evaluate(f); remaining += fr.fsTriggered;
      fsSpins.push({ face: f, res: fr });
    }
    return { face, res: r, fsSpins };
  }

  _wins(res, bet) { return res.lineWins.map((w) => ({ line: w.line, symbol: w.symbol, k: w.k, amount: Math.round(w.pay * bet), positions: w.positions })); }

  /** igra()-shaped response (data part) for the state machine. */
  igra({ betValue, balance }) {
    const bet = betValue; const { face, res, fsSpins } = this.round();
    const fsWin = fsSpins.reduce((a, s) => a + s.res.win, 0);
    const payload = {
      face,
      wins: this._wins(res, bet),
      scatter: { count: res.scatter.count, amount: Math.round(res.scatter.pay * bet) },
      fs: {
        triggered: res.fsTriggered, total: fsSpins.length, win: Math.round(fsWin * bet),
        spins: fsSpins.map((s) => ({ face: s.face, wins: this._wins(s.res, bet), scatter: { count: s.res.scatter.count, amount: Math.round(s.res.scatter.pay * bet) }, retrigger: s.res.fsTriggered, win: Math.round(s.res.win * bet) })),
      },
      win: Math.round(res.win * bet),
    };
    const totalWin = payload.win + payload.fs.win;
    this.balance = (balance ?? this.balance) - bet + totalWin;
    this.stats.rounds++; this.stats.wagered += bet; this.stats.won += totalWin; if (res.fsTriggered) this.stats.triggers++;
    return { balance: this.balance, totalWin, games: [{ type: 0, data: payload }] };
  }
}
