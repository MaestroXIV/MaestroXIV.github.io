/* Katanga Cross — single source of truth for client-side game constants.
 * Mirrors math/katanga_cross.py; the server's GET /config returns the same shape.
 * Everything is plain data so it can be JSON-serialised and diffed against the server. */
export const Config = Object.freeze({
  game: { code: 'Unicorn10KatangaCross', name: 'KATANGA CROSS', version: '0.1.0', rtpVersions: [88, 92, 94, 96] },

  grid: { reels: 5, rows: 3 },

  // index === asset file name (img/symbols/<id>.svg, img/blurred/<id>.svg)
  symbols: [
    { id: 0, code: 'KATANGA',   label: 'Katanga Cross', role: 'wild' },
    { id: 1, code: 'KIFWEBE_A', label: 'Kifwebe Mask (striped)', role: 'high' },
    { id: 2, code: 'KIFWEBE_B', label: 'Kifwebe Mask (grooved)', role: 'high' },
    { id: 3, code: 'KUBA_1',    label: 'Shoowa Interlace', role: 'low' },
    { id: 4, code: 'KUBA_2',    label: 'Kuba Chevron', role: 'low' },
    { id: 5, code: 'KUBA_3',    label: 'Kuba Meander', role: 'low' },
    { id: 6, code: 'KUBA_4',    label: 'Kuba Squares', role: 'low' },
    { id: 7, code: 'DIKENGA',   label: 'Dikenga Cosmogram', role: 'scatter' },
  ],
  wild: 0,
  scatter: 7,

  // pays × TOTAL bet, index = k-1 (2..5 of a kind)
  paytable: [
    [0, 1, 5, 20, 100],
    [0, 0, 4, 12, 50],
    [0, 0, 3, 10, 30],
    [0, 0, 1, 3, 15],
    [0, 0, 1, 3, 15],
    [0, 0, 0.5, 2, 10],
    [0, 0, 0.5, 2, 10],
    [0, 0, 0, 0, 0],
  ],
  scatterPay: [0, 0, 0, 2, 10, 50],   // by scatter count, × total bet
  freeSpins:  [0, 0, 0, 10, 15, 20],  // by scatter count

  // row index per reel (0 = top). Colours are the line-marker tints (TipTop style).
  lines: [
    { id: 1,  rows: [1, 1, 1, 1, 1], color: '#f2c14e' },
    { id: 2,  rows: [0, 0, 0, 0, 0], color: '#e8632b' },
    { id: 3,  rows: [2, 2, 2, 2, 2], color: '#2fb47c' },
    { id: 4,  rows: [0, 1, 2, 1, 0], color: '#4ea3ff' },
    { id: 5,  rows: [2, 1, 0, 1, 2], color: '#c95bff' },
    { id: 6,  rows: [0, 0, 1, 2, 2], color: '#ff5b8a' },
    { id: 7,  rows: [2, 2, 1, 0, 0], color: '#5be0ff' },
    { id: 8,  rows: [1, 0, 0, 0, 1], color: '#ffd166' },
    { id: 9,  rows: [1, 2, 2, 2, 1], color: '#9bf05b' },
    { id: 10, rows: [0, 1, 1, 1, 0], color: '#ff9f5b' },
  ],

  // betPawa-style stakes: total bet in minor currency units; lines are fixed at 10.
  bet: { lines: 10, steps: [10, 20, 50, 100, 200, 500, 1000, 2000, 5000], defaultIndex: 0, currency: 'KES', minorUnits: 100 },

  // win tiers × total bet
  winTiers: { big: 15, mega: 40, super: 100 },

  timings: {
    reelSpinMs: 900,       // minimum spin before first stop
    reelStaggerMs: 160,    // per-reel stop offset
    reelSpinMsTurbo: 250,
    reelStaggerMsTurbo: 60,
    anticipationExtraMs: 1400,
    stopBounceMs: 120,
    lineCycleMs: 900,
    winCountUpMs: 1200,
    autoDelayMs: 600,
    bigWinMs: 2800,
    fsIntroMs: 1800,
  },

  audio: { bpm: 104, masterGain: 0.8 },
});

/** Events exchanged over the EventBus (see docs/ARCHITECTURE.md §4). */
export const Events = Object.freeze({
  UI_SPIN: 'ui:spin', UI_STOP: 'ui:stop', UI_BET_UP: 'ui:bet:+', UI_BET_DOWN: 'ui:bet:-',
  UI_AUTO_TOGGLE: 'ui:auto:toggle', UI_TURBO_TOGGLE: 'ui:turbo:toggle', UI_MENU: 'ui:menu', UI_PAYTABLE: 'ui:paytable',
  NET_SPIN_REQUEST: 'net:spin:request', NET_SPIN_RESPONSE: 'net:spin:response', NET_ERROR: 'net:error',
  REELS_SPIN_STARTED: 'reels:spinStarted', REELS_REEL_STOPPED: 'reels:reelStopped',
  REELS_ANTICIPATION: 'reels:anticipation', REELS_ALL_STOPPED: 'reels:allStopped',
  EVAL_LINE_WIN: 'eval:lineWin', EVAL_SCATTER: 'eval:scatter', EVAL_TOTAL: 'eval:total',
  FS_ENTER: 'fs:enter', FS_SPIN: 'fs:spin', FS_RETRIGGER: 'fs:retrigger', FS_EXIT: 'fs:exit',
  AUDIO_CUE: 'audio:cue', STATE_CHANGED: 'state:changed',
  BALANCE_CHANGED: 'wallet:balance', BET_CHANGED: 'wallet:bet',
});

export const States = Object.freeze({
  BOOT: 'BOOT', IDLE: 'IDLE', BET_LOCK: 'BET_LOCK', SPINNING: 'SPINNING', EVALUATE: 'EVALUATE',
  SHOW_WINS: 'SHOW_WINS', BIG_WIN: 'BIG_WIN', FS_INTRO: 'FS_INTRO', FS_SPIN: 'FS_SPIN', FS_EXIT: 'FS_EXIT', ERROR: 'ERROR',
});
