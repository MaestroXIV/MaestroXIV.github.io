// Pure image work: background removal, grid detection, alignment, file encoders.
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;

export function detectBackground({ data, width: w, height: h }) {
  const px = [];
  const step = Math.max(1, Math.floor((w + h) / 600));
  const add = (x, y) => { const i = (y * w + x) * 4; px.push([data[i], data[i + 1], data[i + 2], data[i + 3]]); };
  for (let x = 0; x < w; x += step) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y += step) { add(0, y); add(w - 1, y); }
  if (px.filter(p => p[3] < 16).length > px.length * 0.4) return { kind: 'transparent' };
  const med = [0, 1, 2].map(c => px.map(p => p[c]).sort((a, b) => a - b)[px.length >> 1]);
  const near = px.filter(p => Math.max(...med.map((m, c) => Math.abs(m - p[c]))) < 36).length;
  return near > px.length * 0.6 ? { kind: 'colour', rgb: med } : { kind: 'none' };
}

// Green, blue and magenta screens are unmixed, so glows become real semi-transparency.
// Other colours are flood-filled from the border, so the same colour inside the art survives.
export function removeBackground(img, key, strength) {
  const { data: s, width: w, height: h } = img;
  const out = new Uint8ClampedArray(s);
  const [kr, kg, kb] = key;
  const hi = 1 - 0.5 * strength, lo = 0.03;
  let frac = null, cap = null;
  if (kg - Math.max(kr, kb) > 70) {
    const d = kg - Math.max(kr, kb); frac = (r, g, b) => (g - Math.max(r, b)) / d; cap = 'g';
  } else if (kb - Math.max(kr, kg) > 70) {
    const d = kb - Math.max(kr, kg); frac = (r, g, b) => (b - Math.max(r, g)) / d; cap = 'b';
  } else if (Math.min(kr, kb) - kg > 70) {
    const d = Math.min(kr, kb) - kg; frac = (r, g, b) => (Math.min(r, b) - g) / d; cap = 'm';
  }
  // a: how much of the pixel is artwork, used to unmix the colour. o: opacity to write.
  const put = (i, a, o = a) => {
    if (a <= 0 || o <= 0) { out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0; return; }
    let r = (s[i] - (1 - a) * kr) / a, g = (s[i + 1] - (1 - a) * kg) / a, b = (s[i + 2] - (1 - a) * kb) / a;
    const slack = lo * 255 * clamp(1 - (1 - a) / 0.1);
    if (cap === 'g') g = Math.min(g, Math.max(r, b, 0) + slack);
    if (cap === 'b') b = Math.min(b, Math.max(r, g, 0) + slack);
    if (cap === 'm') { const m = Math.max(g, 0) + slack; if (Math.min(r, b) > m) { const e = Math.min(r, b) - m; r -= e; b -= e; } }
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = o * s[i + 3];
  };
  if (frac) {
    for (let i = 0; i < s.length; i += 4) {
      const r = s[i], g = s[i + 1], b = s[i + 2]; let f = frac(r, g, b);
      if (f <= lo) continue;
      // A gold glow has less green than red. On a green screen that difference is lost, and plain
      // unmixing turns the glow lime, so see-through warm pixels are assumed to be gold.
      if (cap === 'g' && r > b) f = Math.min(1, f + 0.24 * (r - b) / kg * clamp((f - lo) / 0.2));
      const a = 1 - clamp((f - lo) / (1 - lo));
      put(i, a, 1 - clamp((f - lo) / (hi - lo)));
    }
  } else {
    const t0 = 10 + 70 * strength, t1 = t0 * 2.2;
    const dist = p => { const i = p * 4; return Math.max(Math.abs(s[i] - kr), Math.abs(s[i + 1] - kg), Math.abs(s[i + 2] - kb)); };
    const seen = new Uint8Array(w * h), q = new Int32Array(w * h);
    let n = 0;
    const push = p => { if (!seen[p] && dist(p) < t1) { seen[p] = 1; q[n++] = p; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    for (let k = 0; k < n; k++) {
      const p = q[k], d = dist(p), x = p % w;
      put(p * 4, clamp((d - t0) / (t1 - t0)));
      if (d > t0) continue;
      if (x) push(p - 1); if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w); if (p < w * (h - 1)) push(p + w);
    }
  }
  return { data: out, width: w, height: h };
}

// The largest equal split whose cut lines all run through empty space.
function splits(profile, across) {
  const L = profile.length, total = profile.reduce((a, b) => a + b, 0);
  let best = 1;
  if (!total) return 1;
  for (let n = 2; n <= 40 && L / n >= 8; n++) {
    let ok = true;
    for (let k = 1; k < n && ok; k++) {
      const c = Math.round(k * L / n);
      for (let j = -1; j <= 1; j++) if (profile[c + j] > across * 0.012) ok = false;
    }
    if (!ok) continue;
    const mass = Array.from({ length: n }, (_, k) => {
      let m = 0; for (let x = Math.round(k * L / n); x < Math.round((k + 1) * L / n); x++) m += profile[x]; return m;
    });
    if (Math.min(...mass) > Math.max(...mass) * 0.3) best = n;
  }
  return best;
}
export function detectGrid({ data, width: w, height: h }) {
  const cx = new Uint32Array(w), cy = new Uint32Array(h);
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (data[i] > 170) { cx[x]++; cy[y]++; }
  return { cols: splits(cx, h), rows: splits(cy, w) };
}

// Position of the solid body, ignoring sparks and light rays around it.
export function bodyBox({ data, width: w, height: h }) {
  const cx = new Uint32Array(w), cy = new Uint32Array(h);
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (data[i] > 250) { cx[x]++; cy[y]++; }
  const range = p => {
    const m = p.reduce((a, b) => Math.max(a, b), 0) * 0.4;
    if (!m) return null;
    let a = 0, b = p.length - 1; while (p[a] < m) a++; while (p[b] < m) b--; return [a, b + 1];
  };
  const x = range(cx), y = range(cy);
  return x && y ? { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, l: x[0], r: x[1], t: y[0], b: y[1] } : null;
}

export function alphaBounds({ data, width: w, height: h }, min = 10) {
  let l = w, t = h, r = 0, b = 0;
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (data[i] > min) {
    if (x < l) l = x; if (x >= r) r = x + 1; if (y < t) t = y; b = y + 1;
  }
  return r ? { l, t, r, b } : null;
}

// Fades alpha towards the cell border so glows cut by the cell do not end in a hard line.
export function featherEdges({ data, width: w, height: h }, n) {
  if (n < 1) return;
  const ramp = d => { const t = clamp((d + 0.5) / n); return t * t * (3 - 2 * t); };
  for (let y = 0, i = 3; y < h; y++) {
    const ry = ramp(Math.min(y, h - 1 - y));
    for (let x = 0; x < w; x++, i += 4) if (data[i]) { const f = ry * ramp(Math.min(x, w - 1 - x)); if (f < 1) data[i] *= f; }
  }
}

/* ---------- files ---------- */
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (...parts) => { let c = ~0; for (const u of parts) for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const ascii = s => Uint8Array.from(s, c => c.charCodeAt(0));
const pack = (size, fn) => { const u = new Uint8Array(size); fn(new DataView(u.buffer)); return u; };
const chunk = (type, body) => {
  const t = ascii(type);
  return [pack(4, v => v.setUint32(0, body.length)), t, body, pack(4, v => v.setUint32(0, crc32(t, body)))];
};
function pngIdat(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset), parts = []; let ihdr;
  for (let p = 8; p < u8.length;) {
    const len = v.getUint32(p), type = String.fromCharCode(...u8.subarray(p + 4, p + 8)), body = u8.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') ihdr = body; if (type === 'IDAT') parts.push(body); p += 12 + len;
  }
  return { ihdr, parts };
}
// pngs: same-size 8-bit PNG files from one encoder. delays in ms. plays 0 = forever.
export function buildApng(pngs, delays, w, h, plays) {
  let seq = 0; const out = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)];
  pngs.forEach((png, k) => {
    const { ihdr, parts } = pngIdat(png);
    if (!k) out.push(...chunk('IHDR', ihdr), ...chunk('acTL', pack(8, v => { v.setUint32(0, pngs.length); v.setUint32(4, plays); })));
    out.push(...chunk('fcTL', pack(26, v => {
      v.setUint32(0, seq++); v.setUint32(4, w); v.setUint32(8, h); v.setUint16(20, Math.round(delays[k])); v.setUint16(22, 1000);
    })));
    for (const d of parts) {
      if (!k) out.push(...chunk('IDAT', d));
      else { const b = new Uint8Array(d.length + 4); new DataView(b.buffer).setUint32(0, seq++); b.set(d, 4); out.push(...chunk('fdAT', b)); }
    }
  });
  out.push(...chunk('IEND', new Uint8Array(0)));
  return new Blob(out, { type: 'image/png' });
}
export function buildZip(files) {
  const out = [], dir = []; let off = 0;
  for (const { name, data } of files) {
    const n = ascii(name), crc = crc32(data);
    const date = (v, o) => { v.setUint16(o, 0, true); v.setUint16(o + 2, 0x5D91, true); };
    out.push(pack(30, v => { v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); date(v, 10); v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, n.length, true); }), n, data);
    const at = off;
    dir.push(pack(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); date(v, 12); v.setUint32(16, crc, true); v.setUint32(20, data.length, true); v.setUint32(24, data.length, true); v.setUint16(28, n.length, true); v.setUint32(42, at, true); }), n);
    off += 30 + n.length + data.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0);
  out.push(...dir, pack(22, v => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, off, true); }));
  return new Blob(out, { type: 'application/zip' });
}
