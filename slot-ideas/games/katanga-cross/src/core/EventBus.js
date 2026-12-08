/* Minimal synchronous pub/sub. The only coupling between core, ui, audio and net. */
export class EventBus {
  constructor() { this._map = new Map(); this.debug = false; }

  on(event, fn) {
    if (!this._map.has(event)) this._map.set(event, new Set());
    this._map.get(event).add(fn);
    return () => this.off(event, fn);
  }

  once(event, fn) {
    const off = this.on(event, (p) => { off(); fn(p); });
    return off;
  }

  off(event, fn) { this._map.get(event)?.delete(fn); }

  emit(event, payload = {}) {
    if (this.debug) console.debug('[bus]', event, payload);
    const set = this._map.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { console.error(`[bus] handler for ${event} threw`, err); }
    }
  }

  /** Promise that resolves on the next emission of `event`. */
  next(event) { return new Promise((res) => this.once(event, res)); }
}

export const bus = new EventBus();
