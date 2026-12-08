/* Fetch wrapper for server communication with timeout and retry. */
import { Events } from '../core/Config.js';

export class ApiClient {
  constructor(bus, config, { baseUrl = '', sessionId = 'demo', rtpVersion = 96 } = {}) {
    this.bus = bus;
    this.config = config;
    this.baseUrl = baseUrl;
    this.sessionId = sessionId;
    this.rtpVersion = rtpVersion;
    this.timeout = 8000; // ms

    // Listen for spin requests and emit responses
    bus.on(Events.NET_SPIN_REQUEST, (payload) => {
      this.spin(payload)
        .then((data) => bus.emit(Events.NET_SPIN_RESPONSE, data))
        .catch((err) => {
          bus.emit(Events.NET_ERROR, { message: err.message });
          throw err;
        });
    });
  }

  async spin({ betMinor, balanceMinor }) {
    const request = {
      betValue: betMinor,
      balance: balanceMinor,
      rtpVersion: this.rtpVersion,
      sessionId: this.sessionId,
      winCapValue: null,
      method: 'spin',
    };

    const response = await this._post('/igra', request);
    return response.data;
  }

  async fetchConfig() {
    return this._get('/config');
  }

  async health() {
    return this._get('/health');
  }

  async _get(path) {
    return this._fetch(path, { method: 'GET' });
  }

  async _post(path, body) {
    return this._fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async _fetch(path, options = {}, retryCount = 0) {
    const url = this.baseUrl + path;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`HTTP ${response.status}: ${text}`);
      }

      const data = await response.json();
      return data;
    } catch (err) {
      clearTimeout(timeoutId);

      // Retry on network failure (not 4xx/5xx)
      if (retryCount < 1 && (err.name === 'AbortError' || err instanceof TypeError)) {
        return this._fetch(path, options, retryCount + 1);
      }

      const message = err.message || 'Network error';
      this.bus.emit(Events.NET_ERROR, { message });
      throw err;
    }
  }
}
