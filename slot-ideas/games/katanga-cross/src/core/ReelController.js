/* PixiJS reel engine: 5 reels × 3 rows on a 1000×620 stage (docs/ARCHITECTURE.md §4, §8).
 *
 * spin()  → strips start scrolling with blurred textures.
 * stop()  → reels are driven onto the target face one by one (stagger), with an ease-out bounce,
 *           optional anticipation on the reel(s) after the second scatter.
 * highlight() / clearHighlight() → win presentation (pulse winners, dim the rest, glow polyline).
 *
 * No shader filters, no particles: everything is sprites + a Graphics polyline. Requires the PIXI
 * global (UMD build, PixiJS 7). Textures come from img/symbols/<id>.svg and img/blurred/<id>.svg,
 * or from window.__ASSETS__ (data: URLs) in the single-file build.
 */
import { Config, Events } from './Config.js';

const STAGE_W = 1000, STAGE_H = 620;
const REEL_W = 200, SYM_H = 200, TOP_PAD = 10;         // 3 rows × 200 = 600 + 20 frame
const RAND = (n) => Math.floor(Math.random() * n);

export class ReelController {
  constructor({ bus, config = Config, canvas, assetUrl = (p) => p }) {
    this.bus = bus;
    this.c = config;
    this.rows = config.grid.rows;
    this.nreels = config.grid.reels;
    this.assetUrl = assetUrl;
    this.app = new PIXI.Application({ view: canvas, width: STAGE_W, height: STAGE_H, backgroundAlpha: 0, antialias: true, resolution: Math.min(window.devicePixelRatio || 1, 2), autoDensity: false });
    this.textures = { sharp: [], blur: [] };
    this.reels = [];
    this.face = null;
    this._stopRequested = false;
    this._spinning = false;
    this.lineLayer = new PIXI.Graphics();
    this.reelLayer = new PIXI.Container();
    this.app.stage.addChild(this.reelLayer, this.lineLayer);
    this._tweens = new Set();
    this.app.ticker.add((dt) => this._tick(this.app.ticker.deltaMS));
  }

  // ------------------------------------------------------------------ setup
  async load() {
    const ids = this.c.symbols.map((s) => s.id);
    // Load through <img> (not fetch) so hosted pages with strict CSP and data: URLs both work.
    const load = (p) => new Promise((resolve, reject) => {
      const img = new Image(); img.decoding = 'async';
      img.onload = () => resolve(PIXI.Texture.from(img, { resolution: 1 }));
      img.onerror = () => reject(new Error('asset failed: ' + p));
      img.src = this.assetUrl(p);
    });
    const [sharp, blur] = await Promise.all([
      Promise.all(ids.map((i) => load(`img/symbols/${i}.png`))),   // PNG: WebGL-safe on Safari/Firefox (SVG textures without intrinsic size upload blank)
      Promise.all(ids.map((i) => load(`img/blurred/${i}.png`))),
    ]);
    this.textures.sharp = sharp; this.textures.blur = blur;
    const bad = sharp.findIndex((t) => !t || !t.width || !t.height);
    if (bad >= 0) throw new Error(`symbol texture ${bad} has no size (${sharp[bad]?.width}x${sharp[bad]?.height})`);
    this._buildReels();
    this.setFace(this._randomFace());
  }

  _buildReels() {
    const mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(0, TOP_PAD, STAGE_W, SYM_H * this.rows).endFill();
    this.reelLayer.mask = mask; this.app.stage.addChild(mask);
    for (let r = 0; r < this.nreels; r++) {
      const cont = new PIXI.Container();
      cont.x = r * REEL_W;
      const sprites = [];
      for (let i = 0; i < this.rows + 2; i++) {           // one extra above and below
        const sp = new PIXI.Sprite(this.textures.sharp[RAND(this.c.symbols.length)]);
        sp.width = REEL_W; sp.height = SYM_H;
        sp.y = TOP_PAD + (i - 1) * SYM_H;
        cont.addChild(sp); sprites.push(sp);
      }
      this.reelLayer.addChild(cont);
      this.reels.push({ cont, sprites, offset: 0, v: 0, state: 'idle', symbols: [], target: null, stopAt: 0, bounce: 0 });
    }
  }

  _randomFace() { return Array.from({ length: this.nreels }, () => Array.from({ length: this.rows }, () => RAND(this.c.symbols.length - 1))); }

  /** Instantly show a face (array of reels, each array of rows top→bottom). */
  setFace(face) {
    this.face = face;
    this.reels.forEach((reel, r) => {
      reel.offset = 0; reel.v = 0; reel.state = 'idle';
      reel.symbols = [RAND(7), ...face[r], RAND(7)];
      this._paint(reel, true);
    });
  }

  _paint(reel, sharp) {
    const tex = sharp ? this.textures.sharp : this.textures.blur;
    reel.sprites.forEach((sp, i) => { sp.texture = tex[reel.symbols[i]]; sp.y = TOP_PAD + (i - 1) * SYM_H + reel.offset; sp.alpha = 1; sp.scale.set(REEL_W / sp.texture.width, SYM_H / sp.texture.height); });
  }

  // ------------------------------------------------------------------ spinning
  spin({ turbo = false } = {}) {
    this.clearHighlight();
    this._stopRequested = false; this._spinning = true; this._turbo = turbo;
    this.reels.forEach((reel, r) => { reel.state = 'accel'; reel.target = null; reel.v = 0; reel.delay = r * 40; });
    this.bus.emit(Events.REELS_SPIN_STARTED, { turbo });
  }

  requestStop() { this._stopRequested = true; }
  abort() { this._spinning = false; this.reels.forEach((reel) => { reel.state = 'idle'; reel.offset = 0; this._paint(reel, true); }); }

  /** Resolve the spin onto `face`. Resolves when every reel has settled. */
  stop({ face, turbo = false, anticipateFrom = null, scatterReels = new Set() }) {
    this.face = face;
    const t = this.c.timings;
    const spinMs = turbo ? t.reelSpinMsTurbo : t.reelSpinMs;
    const stagger = turbo ? t.reelStaggerMsTurbo : t.reelStaggerMs;
    const now = performance.now();
    let extra = 0;
    this.reels.forEach((reel, r) => {
      if (anticipateFrom !== null && r >= anticipateFrom && !turbo) extra += t.anticipationExtraMs;
      reel.target = face[r];
      reel.stopAt = now + spinMs + r * stagger + extra;
      reel.anticipation = anticipateFrom !== null && r >= anticipateFrom && !turbo;
    });
    if (this._stopRequested) this.reels.forEach((reel) => { reel.stopAt = now; reel.anticipation = false; });
    return new Promise((resolve) => { this._onAllStopped = resolve; });
  }

  _tick(dtMs) {
    if (!this._spinning) { this._runTweens(dtMs); return; }
    const now = performance.now();
    const vmax = this._turbo ? 4.2 : 2.6;                         // px per ms
    let stopped = 0;
    this.reels.forEach((reel, r) => {
      if (reel.state === 'idle') { stopped++; return; }
      if (reel.delay > 0) { reel.delay -= dtMs; return; }
      if (reel.state === 'accel') { reel.v = Math.min(vmax, reel.v + 0.02 * dtMs); if (reel.v >= vmax) reel.state = 'spin'; }
      if ((reel.state === 'spin' || reel.state === 'accel') && reel.target && now >= reel.stopAt) {
        // lock: place target under the visible window and glide into it
        reel.symbols = [RAND(7), ...reel.target, RAND(7)];
        reel.offset = -SYM_H; reel.state = 'settle'; reel.v = reel.anticipation ? vmax * 0.35 : vmax;
        if (reel.anticipation) this.bus.emit(Events.REELS_ANTICIPATION, { reel: r });
      }
      if (reel.state === 'settle') {
        reel.offset += reel.v * dtMs;
        if (reel.offset >= 0) { reel.offset = 0; reel.state = 'bounce'; reel.bounce = 0; this._paint(reel, true); this.bus.emit(Events.REELS_REEL_STOPPED, { reel: r }); }
        else this._paint(reel, reel.v < 1.2);
        return;
      }
      if (reel.state === 'bounce') {
        reel.bounce += dtMs;
        const k = Math.min(1, reel.bounce / this.c.timings.stopBounceMs);
        const y = Math.sin(k * Math.PI) * 18 * (1 - k);
        reel.sprites.forEach((sp, i) => { sp.y = TOP_PAD + (i - 1) * SYM_H + y; });
        if (k >= 1) { reel.state = 'idle'; this._paint(reel, true); }
        return;
      }
      // free scroll
      reel.offset += reel.v * dtMs;
      while (reel.offset >= SYM_H) { reel.offset -= SYM_H; reel.symbols.pop(); reel.symbols.unshift(RAND(7)); }
      this._paint(reel, reel.v < 1.2);
    });
    if (stopped === this.nreels) {
      this._spinning = false;
      this.bus.emit(Events.REELS_ALL_STOPPED, { face: this.face });
      this._onAllStopped?.(); this._onAllStopped = null;
    }
  }

  // ------------------------------------------------------------------ win presentation
  /** wins: [{line, positions:[[row,reel],...]}], scatterPositions:[[row,reel]]; line===null → highlight all. */
  highlight({ wins = [], scatterPositions = [], single = null }) {
    this.clearHighlight();
    const active = new Set();
    const show = single ? wins.filter((w) => w.line === single.line) : wins;
    show.forEach((w) => w.positions.forEach(([row, reel]) => active.add(`${row},${reel}`)));
    scatterPositions.forEach(([row, reel]) => active.add(`${row},${reel}`));
    this.reels.forEach((reel, r) => reel.sprites.forEach((sp, i) => {
      const row = i - 1;
      if (row < 0 || row >= this.rows) return;
      const on = active.has(`${row},${r}`);
      sp.alpha = on ? 1 : 0.55;
      if (on) this._pulse(sp);
    }));
    const g = this.lineLayer; g.clear();
    show.forEach((w) => {
      const line = this.c.lines[w.line - 1];
      const color = PIXI.utils.string2hex(line.color);
      const pts = line.rows.map((row, reel) => [reel * REEL_W + REEL_W / 2, TOP_PAD + row * SYM_H + SYM_H / 2]);
      g.lineStyle({ width: 18, color, alpha: 0.35, join: PIXI.LINE_JOIN.ROUND, cap: PIXI.LINE_CAP.ROUND });
      g.moveTo(...pts[0]); pts.slice(1).forEach((p) => g.lineTo(...p));
      g.lineStyle({ width: 8, color, alpha: 0.95, join: PIXI.LINE_JOIN.ROUND, cap: PIXI.LINE_CAP.ROUND });
      g.moveTo(...pts[0]); pts.slice(1).forEach((p) => g.lineTo(...p));
    });
  }

  clearHighlight() {
    this.lineLayer.clear();
    this._tweens.clear();
    this.reels.forEach((reel) => reel.sprites.forEach((sp) => { sp.alpha = 1; sp.scale.set(REEL_W / sp.texture.width, SYM_H / sp.texture.height); sp.anchor.set(0); sp.x = 0; }));
  }

  _pulse(sp) {
    // scale 1 → 1.08 → 1 at 1.6 Hz around the sprite centre
    const base = { sx: REEL_W / sp.texture.width, sy: SYM_H / sp.texture.height, x: sp.x, y: sp.y };
    this._tweens.add({ sp, base, t: 0 });
  }

  _runTweens(dtMs) {
    for (const tw of this._tweens) {
      tw.t += dtMs;
      const k = 1 + 0.08 * (0.5 - 0.5 * Math.cos(tw.t / 1000 * 1.6 * 2 * Math.PI));
      tw.sp.scale.set(tw.base.sx * k, tw.base.sy * k);
      tw.sp.x = tw.base.x - (REEL_W * (k - 1)) / 2;
      tw.sp.y = tw.base.y - (SYM_H * (k - 1)) / 2;
    }
  }
}
