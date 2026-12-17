import * as C from './core.js';
import { GIFEncoder, quantize, applyPalette } from './vendor/gifenc.esm.js';

const $ = id => document.getElementById(id);
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctx2 = (c, read) => c.getContext('2d', read ? { willReadFrequently: true } : undefined);
const hex = rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
const unhex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

const S = { name: 'sprite', cols: 1, rows: 1, keyOn: false, key: '#00ff00', strength: 14, feather: 0, fps: 12, mode: 'loop', tween: 2, lock: 0, bg: '', scale: 100 };
let src = null, keyed = null, frames = [], steps = [], box = { l: 0, t: 0, w: 1, h: 1 };
let playing = true, at = 0, left = 0, last = 0, busy = false;

/* ---------- sheet to frames ---------- */
function doKey() { keyed = S.keyOn ? C.removeBackground(src, unhex(S.key), S.strength / 100) : src; }
const cellRect = k => {
  const w = keyed.width / S.cols, h = keyed.height / S.rows, cw = Math.max(1, Math.floor(w)), ch = Math.max(1, Math.floor(h));
  return [Math.min(keyed.width - cw, Math.round(k % S.cols * w)), Math.min(keyed.height - ch, Math.round(Math.floor(k / S.cols) * h)), cw, ch];
};
function cutCell(k) {
  const [x, y, w, h] = cellRect(k), data = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) { const o = ((y + r) * keyed.width + x) * 4; data.set(keyed.data.subarray(o, o + w * 4), r * w * 4); }
  return { data, width: w, height: h };
}
function doCut(fresh) {
  const old = frames; frames = [];
  for (let k = 0; k < S.cols * S.rows; k++) {
    const im = cutCell(k), body = C.bodyBox(im);
    C.featherEdges(im, S.feather);
    const c = canvas(im.width, im.height);
    ctx2(c).putImageData(new ImageData(im.data, im.width, im.height), 0, 0);
    const bounds = C.alphaBounds(im), keep = !fresh && old.length === S.cols * S.rows;
    frames.push({ c, bounds, pos: body || { x: im.width / 2, y: im.height / 2 }, use: keep ? old[k].use : !!bounds, hold: keep ? old[k].hold : 1 });
  }
}
// Fade only as far as the empty margin around the artwork allows.
function autoFeather() {
  let m = Infinity;
  for (let k = 0; k < S.cols * S.rows; k++) {
    const im = cutCell(k), b = C.bodyBox(im);
    if (b) m = Math.min(m, b.l, b.t, im.width - b.r, im.height - b.b);
  }
  const limit = Math.min(keyed.width / S.cols, keyed.height / S.rows) * 0.08;
  S.feather = S.keyOn && isFinite(m) && m > 6 ? Math.min(80, Math.round(Math.min(m * 0.9, limit))) : 0;
}

/* ---------- timeline ---------- */
function plan() {
  const used = frames.filter(f => f.use);
  let seq = used;
  if (S.mode === 'pong' && used.length > 2) seq = used.concat(used.slice(1, -1).reverse());
  const unit = 1000 / S.fps, n = seq.length, home = used[0]?.pos || { x: 0, y: 0 };
  const to = p => S.lock ? home : p, T = S.tween;
  steps = []; let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
  const layer = (f, p, a) => {
    const dx = p.x - f.pos.x, dy = p.y - f.pos.y;
    if (f.bounds) { l = Math.min(l, f.bounds.l + dx); t = Math.min(t, f.bounds.t + dy); r = Math.max(r, f.bounds.r + dx); b = Math.max(b, f.bounds.b + dy); }
    return { f, dx, dy, a };
  };
  seq.forEach((f, i) => {
    const g = seq[(i + 1) % n], tail = n > 1 && !(S.mode === 'once' && i === n - 1), m = tail ? T : 0;
    const here = to(f.pos), next = to(g.pos);
    steps.push({ ms: unit * (f.hold - 1) + unit / (m + 1), id: frames.indexOf(f), layers: [layer(f, here, 1)] });
    for (let k = 1; k <= m; k++) {
      const q = k / (m + 1), p = { x: here.x + (next.x - here.x) * q, y: here.y + (next.y - here.y) * q };
      steps.push({ ms: unit / (m + 1), id: frames.indexOf(q < .5 ? f : g), layers: [layer(f, p, 1 - q), layer(g, p, q)] });
    }
  });
  if (r < l) { l = t = 0; r = frames[0]?.c.width || 1; b = frames[0]?.c.height || 1; }
  box = { l: Math.floor(l) - 1, t: Math.floor(t) - 1 }; box.w = Math.ceil(r) + 1 - box.l; box.h = Math.ceil(b) + 1 - box.t;
  if (at >= steps.length) { at = 0; left = 0; }
  const [w, h] = outSize(), sec = steps.reduce((a, s) => a + s.ms, 0) / 1000;
  $('info').textContent = steps.length ? `${used.length} of ${frames.length} frames, ${sec.toFixed(2)} s, ${w} × ${h} px` : 'All frames are switched off';
  $('scaleO').textContent = S.scale + '%';
  document.querySelectorAll('#out button').forEach(x => x.disabled = !steps.length || busy || (x.dataset.x === 'webm' && !webmType()));
}
const outSize = () => [Math.max(1, Math.round(box.w * S.scale / 100)), Math.max(1, Math.round(box.h * S.scale / 100))];

// Adding the two weighted layers keeps solid areas solid during a cross-fade.
let mix = null;
function paint(g, step, x, y, k) {
  const w = Math.ceil(box.w * k), h = Math.ceil(box.h * k);
  if (!mix || mix.width !== w || mix.height !== h) mix = canvas(w, h);
  const m = ctx2(mix);
  m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, w, h);
  m.imageSmoothingQuality = 'high'; m.globalCompositeOperation = 'lighter';
  for (const { f, dx, dy, a } of step.layers) { m.globalAlpha = a; m.drawImage(f.c, (dx - box.l) * k, (dy - box.t) * k, f.c.width * k, f.c.height * k); }
  m.globalAlpha = 1; g.drawImage(mix, x, y);
}

/* ---------- preview ---------- */
const view = $('view');
function draw() {
  const r = view.getBoundingClientRect(), d = window.devicePixelRatio || 1, w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
  const g = ctx2(view); g.clearRect(0, 0, w, h);
  const s = steps[at]; if (!s || !w) return;
  const k = Math.min(w * .92 / box.w, h * .92 / box.h, 2 * d);
  paint(g, s, Math.round((w - box.w * k) / 2), Math.round((h - box.h * k) / 2), k);
  document.querySelectorAll('.cell').forEach((c, i) => c.classList.toggle('on', i === s.id));
}
function tick(now) {
  const dt = Math.min(100, now - last); last = now;
  if (playing && steps.length && !busy) {
    left -= dt; let moved = false;
    while (left <= 0) {
      if (S.mode === 'once' && at === steps.length - 1) { setPlaying(false); break; }
      at = (at + 1) % steps.length; left += steps[at].ms; moved = true;
    }
    if (moved) draw();
  }
  requestAnimationFrame(tick);
}
function setPlaying(p) { playing = p; $('play').textContent = p ? 'Pause' : 'Play'; }
$('play').onclick = () => { if (!playing && S.mode === 'once' && at === steps.length - 1) { at = 0; left = steps[0]?.ms || 0; } setPlaying(!playing); draw(); };
new ResizeObserver(draw).observe($('stage'));

function film() {
  $('cells').replaceChildren(...frames.map((f, i) => {
    const el = document.createElement('div'); el.className = 'cell' + (f.use ? '' : ' off');
    el.innerHTML = `<button class="pic checker" aria-label="Show frame ${i + 1}"><span>${i + 1}</span></button><div class="row"><button class="use" title="Use or skip this frame" aria-label="Use frame ${i + 1}" aria-pressed="${f.use}">${f.use ? 'On' : 'Off'}</button><span><button class="less" aria-label="Hold frame ${i + 1} shorter">−</button><b title="How many beats this frame is held">${f.hold}×</b><button class="more" aria-label="Hold frame ${i + 1} longer">+</button></span></div>`;
    const t = canvas(208, 152), k = Math.min(200 / f.c.width, 146 / f.c.height), g = ctx2(t);
    g.imageSmoothingQuality = 'high'; g.drawImage(f.c, (208 - f.c.width * k) / 2, (152 - f.c.height * k) / 2, f.c.width * k, f.c.height * k);
    el.querySelector('.pic').prepend(t);
    const hold = d => { f.hold = Math.max(1, Math.min(40, f.hold + d)); el.querySelector('b').textContent = f.hold + '×'; plan(); draw(); };
    el.querySelector('.pic').onclick = () => { const s = steps.findIndex(s => s.id === i && s.layers.length === 1); if (s >= 0) { setPlaying(false); at = s; left = 0; draw(); } };
    el.querySelector('.use').onclick = e => { f.use = !f.use; el.classList.toggle('off', !f.use); e.target.textContent = f.use ? 'On' : 'Off'; e.target.setAttribute('aria-pressed', f.use); plan(); draw(); };
    el.querySelector('.less').onclick = () => hold(-1); el.querySelector('.more').onclick = () => hold(1);
    return el;
  }));
}

/* ---------- controls ---------- */
function sync() {
  for (const k of ['cols', 'rows', 'strength', 'feather', 'fps', 'scale', 'key']) $(k).value = S[k];
  $('keyOn').checked = S.keyOn; $('key').disabled = $('strength').disabled = !S.keyOn;
  $('strengthO').textContent = S.strength; $('featherO').textContent = S.feather + ' px'; $('fpsO').textContent = S.fps + ' fps';
  document.querySelectorAll('.seg').forEach(g => g.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(S[g.dataset.k]) === b.dataset.v)));
  document.querySelectorAll('.sw').forEach(b => b.setAttribute('aria-pressed', S.bg === b.dataset.bg));
  $('stage').classList.toggle('checker', !S.bg); $('stage').style.background = S.bg; $('gifnote').hidden = !!S.bg;
}
function rebuild(key, fresh) { if (key) doKey(); doCut(fresh); film(); plan(); sync(); draw(); }
let timer; const later = fn => { clearTimeout(timer); timer = setTimeout(fn, 80); };
for (const k of ['cols', 'rows']) $(k).onchange = e => { S[k] = Math.max(1, Math.min(64, Math.round(+e.target.value) || 1)); autoFeather(); rebuild(false, true); };
$('auto').onclick = () => { Object.assign(S, C.detectGrid(keyed)); autoFeather(); rebuild(false, true); };
$('keyOn').onchange = e => { S.keyOn = e.target.checked; rebuild(true); };
$('key').oninput = e => { S.key = e.target.value; later(() => rebuild(true)); };
$('strength').oninput = e => { S.strength = +e.target.value; sync(); later(() => rebuild(true)); };
$('feather').oninput = e => { S.feather = +e.target.value; sync(); later(() => rebuild(false)); };
for (const k of ['fps', 'scale']) $(k).oninput = e => { S[k] = +e.target.value; sync(); plan(); };
document.querySelectorAll('.seg').forEach(g => g.onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  S[g.dataset.k] = g.dataset.k === 'mode' ? b.dataset.v : +b.dataset.v; at = 0; left = 0; sync(); plan(); if (g.dataset.k === 'mode') setPlaying(true); draw();
});
document.querySelectorAll('.sw').forEach(b => b.onclick = () => { S.bg = b.dataset.bg; sync(); });
$('bgc').oninput = $('bgc').onclick = e => { S.bg = e.target.value; sync(); };

/* ---------- opening ---------- */
function load(im, name) {
  src = im; S.name = name || 'sprite';
  const bg = C.detectBackground(im);
  S.keyOn = bg.kind === 'colour'; if (S.keyOn) S.key = hex(bg.rgb);
  doKey(); Object.assign(S, C.detectGrid(keyed)); autoFeather();
  at = 0; left = 0; rebuild(false, true); setPlaying(true);
}
async function openFiles(list) {
  const files = [...list].filter(f => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!files.length) { $('status').textContent = 'That is not an image file. Open a PNG, JPG or WebP.'; return; }
  try {
    const bm = await Promise.all(files.map(f => createImageBitmap(f)));
    const w = Math.max(...bm.map(b => b.width)), h = Math.max(...bm.map(b => b.height)), n = bm.length;
    const cols = Math.min(n, Math.max(1, Math.floor(8192 / w))), rows = Math.ceil(n / cols);
    const c = canvas(n > 1 ? w * cols : w, n > 1 ? h * rows : h), g = ctx2(c, true);
    bm.forEach((b, i) => g.drawImage(b, i % cols * w, Math.floor(i / cols) * h));
    load(g.getImageData(0, 0, c.width, c.height), files[0].name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-'));
    if (n > 1) { S.cols = cols; S.rows = rows; autoFeather(); rebuild(false, true); }
    $('status').textContent = n > 1 ? `${n} images opened as frames` : files[0].name;
    $('msg').textContent = '';
  } catch (e) { console.error(e); $('status').textContent = 'This image could not be opened. Try saving it as PNG first.'; }
}
$('open').onclick = () => $('file').click();
$('file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
addEventListener('paste', e => { if (e.clipboardData.files.length) openFiles(e.clipboardData.files); });
let depth = 0;
addEventListener('dragenter', e => { e.preventDefault(); depth++; $('drop').hidden = false; });
addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); depth = 0; $('drop').hidden = true; openFiles(e.dataTransfer.files); });

/* ---------- downloads ---------- */
const breathe = () => new Promise(r => setTimeout(r));
const bytes = c => new Promise((ok, no) => c.toBlob(b => b ? b.arrayBuffer().then(a => ok(new Uint8Array(a))) : no(new Error('The picture is too large for this browser')), 'image/png'));
function save(blob, ext) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${S.name}.${ext}`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return `${a.download}, ${blob.size > 1e6 ? (blob.size / 1e6).toFixed(1) + ' MB' : Math.ceil(blob.size / 1e3) + ' kB'}`;
}
function render(step, solid = S.bg) {
  const [w, h] = outSize(), c = canvas(w, h), g = ctx2(c, true);
  if (solid) { g.fillStyle = solid; g.fillRect(0, 0, w, h); }
  paint(g, step, 0, 0, S.scale / 100); return c;
}
const say = (t, err) => { $('msg').textContent = t; $('msg').classList.toggle('err', !!err); };
const webmType = () => window.MediaRecorder && HTMLCanvasElement.prototype.captureStream && ['video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find(t => MediaRecorder.isTypeSupported(t));

const exporters = {
  async gif() {
    const enc = GIFEncoder(), [w, h] = outSize(); let t = 0, done = 0;
    for (let i = 0; i < steps.length; i++) {
      say(`Making GIF, frame ${i + 1} of ${steps.length}`); await breathe();
      const c = render(steps[i]), d = ctx2(c, true).getImageData(0, 0, w, h).data, clear = !S.bg;
      if (clear) for (let p = 0; p < d.length; p += 4) { if (d[p + 3] < 128) d[p] = d[p + 1] = d[p + 2] = d[p + 3] = 0; else d[p + 3] = 255; }
      const solid = clear ? opaque(d) : d, pal = quantize(solid.length ? solid : new Uint8ClampedArray(4), clear ? 255 : 256, { format: 'rgb565' });
      let idx = applyPalette(d, pal, 'rgb565');
      if (clear) { pal.push([0, 0, 0]); const tr = pal.length - 1; for (let p = 0; p < idx.length; p++) if (!d[p * 4 + 3]) idx[p] = tr; }
      t += steps[i].ms; const cs = Math.max(2, Math.round(t / 10) - done); done += cs;
      enc.writeFrame(idx, w, h, { palette: pal, delay: cs * 10, repeat: S.mode === 'once' ? -1 : 0, transparent: clear, transparentIndex: pal.length - 1, dispose: clear ? 2 : 1 });
    }
    enc.finish(); return save(new Blob([enc.bytes()], { type: 'image/gif' }), 'gif');
  },
  async apng() {
    const [w, h] = outSize(), list = [];
    for (let i = 0; i < steps.length; i++) { say(`Making APNG, frame ${i + 1} of ${steps.length}`); list.push(await bytes(render(steps[i]))); }
    return save(C.buildApng(list, steps.map(s => s.ms), w, h, S.mode === 'once' ? 1 : 0), 'png');
  },
  async webm() {
    const [w, h] = outSize(), W = w + w % 2, H = h + h % 2, c = canvas(W, H), g = ctx2(c), pics = steps.map(s => render(s));
    const rounds = S.mode === 'once' ? 1 : Math.max(1, Math.ceil(3000 / steps.reduce((a, s) => a + s.ms, 0)));
    const stream = c.captureStream(0), track = stream.getVideoTracks()[0], data = [];
    const rec = new MediaRecorder(stream, { mimeType: webmType(), videoBitsPerSecond: 12e6 });
    rec.ondataavailable = e => data.push(e.data);
    const end = new Promise(r => rec.onstop = r); say('Recording WebM in real time');
    const show = p => { g.clearRect(0, 0, W, H); if (S.bg) { g.fillStyle = S.bg; g.fillRect(0, 0, W, H); } g.drawImage(p, 0, 0); track.requestFrame(); };
    show(pics[0]); rec.start(); let due = performance.now();
    for (let r = 0; r < rounds; r++) for (let i = 0; i < pics.length; i++) { show(pics[i]); due += steps[i].ms; await new Promise(f => setTimeout(f, Math.max(0, due - performance.now()))); }
    show(pics[S.mode === 'once' ? pics.length - 1 : 0]); await new Promise(f => setTimeout(f, 60)); rec.stop(); await end;
    return save(new Blob(data, { type: 'video/webm' }), 'webm');
  },
  async sheet() {
    const [w, h] = outSize(), n = steps.length, gap = 2;
    const cols = Math.min(n, Math.max(1, Math.round(Math.sqrt(n * h / w)))), rows = Math.ceil(n / cols), W = cols * (w + gap) - gap, H = rows * (h + gap) - gap;
    const c = canvas(W, H), g = ctx2(c), J = { frames: {}, animations: { [S.name]: [] }, meta: { app: 'Sprite Animator', image: S.name + '-sheet.png', format: 'RGBA8888', size: { w: W, h: H }, scale: '1', loop: S.mode !== 'once', durations: steps.map(s => Math.round(s.ms)) } };
    steps.forEach((s, i) => {
      const x = i % cols * (w + gap), y = Math.floor(i / cols) * (h + gap), id = `${S.name}_${String(i).padStart(3, '0')}.png`;
      g.drawImage(render(s), x, y); J.animations[S.name].push(id);
      J.frames[id] = { frame: { x, y, w, h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w, h }, sourceSize: { w, h }, duration: Math.round(s.ms) };
    });
    const zip = C.buildZip([{ name: 'sheet.png', data: await bytes(c) }, { name: 'sheet.json', data: new TextEncoder().encode(JSON.stringify({ ...J, meta: { ...J.meta, image: 'sheet.png' } }, null, 1)) }]);
    const big = Math.max(W, H) > 4096 ? '. It is wider than 4096 px, which some phones cannot load, so consider a smaller size' : '';
    const was = S.name; S.name += '-sheet'; try { return save(zip, 'zip') + big; } finally { S.name = was; }
  },
  async zip() {
    const list = [];
    for (let i = 0; i < steps.length; i++) { say(`Making PNG ${i + 1} of ${steps.length}`); list.push({ name: `frame_${String(i + 1).padStart(3, '0')}.png`, data: await bytes(render(steps[i])) }); }
    const was = S.name; S.name += '-frames'; try { return save(C.buildZip(list), 'zip'); } finally { S.name = was; }
  }
};
function opaque(d) {
  let n = 0; const o = new Uint8ClampedArray(d.length);
  for (let p = 0; p < d.length; p += 4) if (d[p + 3]) { o[n] = d[p]; o[n + 1] = d[p + 1]; o[n + 2] = d[p + 2]; o[n + 3] = 255; n += 4; }
  return o.slice(0, n);
}
$('out').onclick = async e => {
  const k = e.target.dataset.x; if (!k || busy) return;
  busy = true; document.querySelector('aside').inert = $('film').inert = $('open').disabled = true;
  try { say('Saved ' + await exporters[k]()); } catch (err) { console.error(err); say(`The download failed: ${err.message}. Try a smaller size.`, true); }
  busy = false; document.querySelector('aside').inert = $('film').inert = $('open').disabled = false; plan();
};

/* ---------- example, drawn here so no artwork ships with the page ---------- */
function example() {
  const n = 10, w = 260, h = 300, c = canvas(n * w, h), g = ctx2(c, true);
  g.fillStyle = '#00ff00'; g.fillRect(0, 0, c.width, h);
  const lift = [0, 4, 16, 32, 46, 54, 40, 20, 5, 0], glow = [0, 0, .1, .3, .7, 1, .6, .2, 0, 0];
  for (let i = 0; i < n; i++) {
    g.save(); g.beginPath(); g.rect(i * w, 0, w, h); g.clip(); g.translate(i * w + w / 2, 178 - lift[i]);
    if (glow[i]) { const a = g.createRadialGradient(0, 0, 30, 0, 0, 118); a.addColorStop(0, `rgba(255,236,150,${glow[i]})`); a.addColorStop(1, 'rgba(255,200,60,0)'); g.fillStyle = a; g.fillRect(-130, -130, 260, 260); }
    const m = g.createLinearGradient(-60, -60, 60, 60); m.addColorStop(0, '#ffe9a0'); m.addColorStop(.5, '#e0a12c'); m.addColorStop(1, '#8d5510');
    g.fillStyle = '#5b360b'; g.beginPath(); g.arc(0, 0, 66, 0, 7); g.fill(); g.fillStyle = m; g.beginPath(); g.arc(0, 0, 62, 0, 7); g.fill();
    g.strokeStyle = '#8d5510'; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 48, 0, 7); g.stroke();
    g.rotate(i / n * Math.PI * 2 / 5); g.fillStyle = '#7a1f2b'; g.beginPath();
    for (let k = 0; k < 10; k++) { const r = k % 2 ? 15 : 36, t = k * Math.PI / 5 - Math.PI / 2; g.lineTo(Math.cos(t) * r, Math.sin(t) * r); }
    g.fill(); g.restore();
  }
  load(g.getImageData(0, 0, c.width, h), 'example');
  $('status').textContent = 'Showing an example. Open, drop or paste your sprite sheet.';
}
example();
requestAnimationFrame(t => { last = t; tick(t); });
