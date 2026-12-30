/* Google Apps Script part: Google Sheet storage, sign-in, e-mail, push, five-minute timer.
   Run setup() once, then Deploy > New deployment > Web app (execute as: me, access: anyone).
   "Anyone" only opens the door to the sign-in check below: every request needs a valid session. */
var TZ = 'Europe/Ljubljana', SESSION_DAYS = 60;

function setup() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('SHEET_ID'), me = Session.getEffectiveUser().getEmail().toLowerCase(), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('Prihod - evidenca delovnega časa', 1000, 20); ss.setSpreadsheetTimeZone(TZ); props.setProperty('SHEET_ID', ss.getId()); }
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid());
  if (!props.getProperty('VAPID')) props.setProperty('VAPID', Vapid.privateFrom(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid())));
  if (!props.getProperty('VAPID_PUBLIC')) props.setProperty('VAPID_PUBLIC', Vapid.publicKey(props.getProperty('VAPID'), IO));
  var store = sheetStore(ss), year = today().slice(0, 4);
  Object.keys(Core.TABLES).forEach(function (t) { store.all(t === 'records' ? 'records:' + year : t); });
  ss.getSheets().forEach(function (s) { if (/^(Sheet1|List1|Delovni list1)$/.test(s.getName()) && ss.getSheets().length > 1) ss.deleteSheet(s); });
  if (!store.all('employees').length) store.insert('employees', { email: me, name: me.split('@')[0], role: 'hr', manager: '', hours: '8', vacDays: '20', carry: '0', carryYear: year, auto: 'no', autoSince: '', from: today(), active: 'yes' });
  if (!store.all('settings').length) Object.keys(Core.DEFAULTS).forEach(function (k) { store.insert('settings', { key: k, value: Core.DEFAULTS[k] }); });
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
  console.log('Pripravljeno. Preglednica: ' + ss.getUrl());
}

function today() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function prop(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
var IO = {
  sha256: function (s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8); },
  hmac: function (v, k) { return Utilities.computeHmacSha256Signature(v.map(signed), k.map(signed)); },
  b64: function (x) { return Utilities.base64EncodeWebSafe(typeof x === 'string' ? x : x.map(signed)).replace(/=+$/, ''); }
};
function signed(b) { return b > 127 ? b - 256 : b; }

// ---------- Google Sheet as a table store ----------
function sheetStore(ss) {
  var cache = {};
  function open(t) {
    if (cache[t]) return cache[t];
    var p = t.split(':'), def = Core.TABLES[p[0]], keys = Object.keys(def.cols), name = def.tab + (p[1] ? ' ' + p[1] : ''), sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name, ss.getNumSheets());
      sh.getRange(1, 1, sh.getMaxRows(), keys.length).setNumberFormat('@'); // plain text, so Sheets never rewrites a time or date
      sh.getRange(1, 1, 1, keys.length).setValues([keys.map(function (k) { return def.cols[k]; })]).setFontWeight('bold').setBackground('#e6f5c8');
      sh.setFrozenRows(1);
    }
    var v = sh.getDataRange().getDisplayValues(), at = {}; // columns are found by header, so HR may reorder them
    // columns added in a newer version of the app are appended to a Sheet that already exists
    (def.added || []).forEach(function (k) { if (v[0].indexOf(def.cols[k]) >= 0) return; var n = v[0].length + 1; if (n > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), 1); sh.getRange(1, n).setNumberFormat('@').setValue(def.cols[k]).setFontWeight('bold').setBackground('#e6f5c8'); v.forEach(function (row, i) { row.push(i ? '' : def.cols[k]); }); });
    keys.forEach(function (k) { at[k] = v[0].indexOf(def.cols[k]); if (at[k] < 0) throw new Error('Manjka stolpec "' + def.cols[k] + '" v zavihku ' + name); });
    var rows = [];
    for (var i = 1; i < v.length; i++) { if (!v[i][at[keys[0]]]) continue; var o = {}; keys.forEach(function (k) { o[k] = v[i][at[k]]; }); rows.push({ n: i + 1, o: o }); }
    return cache[t] = { sh: sh, at: at, keys: keys, rows: rows, last: v.length, width: v[0].length };
  }
  function cell(x) { x = String(x == null ? '' : x); return /^[=+\-@']/.test(x) ? "'" + x : x; } // text can never become a formula
  return {
    all: function (t) { return open(t).rows.map(function (r) { var c = {}; for (var k in r.o) c[k] = r.o[k]; return c; }); },
    insert: function (t, o) {
      var T = open(t), n = T.last + 1, line = [], full = {};
      if (n > T.sh.getMaxRows()) T.sh.insertRowsAfter(T.sh.getMaxRows(), 500);
      for (var i = 0; i < T.width; i++) line.push('');
      T.keys.forEach(function (k) { full[k] = String(o[k] == null ? '' : o[k]); line[T.at[k]] = cell(full[k]); });
      T.sh.getRange(n, 1, 1, T.width).setNumberFormat('@').setValues([line]); T.last = n; T.rows.push({ n: n, o: full });
    },
    update: function (t, id, patch) {
      var T = open(t);
      T.rows.forEach(function (r) { if (r.o[T.keys[0]] !== id) return; Object.keys(patch).forEach(function (k) { if (T.at[k] == null) return; r.o[k] = String(patch[k]); T.sh.getRange(r.n, T.at[k] + 1).setNumberFormat('@').setValue(cell(patch[k])); }); });
    },
    prune: function (t, f) {
      var T = open(t), gone = T.rows.filter(function (r) { return f(r.o); }); if (!gone.length) return;
      gone.reverse().forEach(function (r) { if (T.sh.getMaxRows() <= 2) T.sh.insertRowsAfter(T.sh.getMaxRows(), 100); T.sh.deleteRow(r.n); });
      delete cache[t];
    }
  };
}

// ---------- one request ----------
function run(fn, write) {
  var lock = LockService.getScriptLock(), out = [], devices = [], res;
  if (write) lock.waitLock(25000);
  try {
    var store = sheetStore(SpreadsheetApp.openById(prop('SHEET_ID'))), at = new Date();
    var app = Core.app({
      store: store, uuid: function () { return Utilities.getUuid().slice(0, 13); },
      now: function () { return { date: Utilities.formatDate(at, TZ, 'yyyy-MM-dd'), time: Utilities.formatDate(at, TZ, 'HH:mm') }; },
      mail: function (to, s, b) { out.push({ to: to, s: s, b: b }); }, push: function (e) { if (devices.indexOf(e) < 0) devices.push(e); }
    });
    res = fn(app);
    if (devices.length) devices = store.all('push').filter(function (d) { return devices.indexOf(d.email) >= 0; });
    if (write) SpreadsheetApp.flush();
  } finally { if (write) lock.releaseLock(); }
  // Slow outside calls happen after the lock is released, and never undo what was saved.
  out.forEach(function (m) { try { MailApp.sendEmail({ to: m.to, subject: m.s, body: m.b + (prop('APP_URL') ? '\n\n' + prop('APP_URL') : ''), name: 'Prihod' }); } catch (e) { console.error('mail', e.message); } });
  if (devices.length) try { sendPush(devices); } catch (e) { console.error('push', e.message); }
  return res;
}
function tick() { run(function (app) { app.tick(); }, true); }

function sendPush(devices) {
  var cache = CacheService.getScriptCache(), pub = prop('VAPID_PUBLIC'), dead = [];
  var res = UrlFetchApp.fetchAll(devices.map(function (d) {
    var aud = d.endpoint.match(/^https:\/\/[^\/]+/)[0], key = 'jwt:' + aud, t = cache.get(key);
    if (!t) { t = Vapid.jwt(prop('VAPID'), { aud: aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: prop('APP_URL') || 'https://localhost' }, IO); cache.put(key, t, 21600); }
    return { url: d.endpoint, method: 'post', headers: { TTL: '1800', Urgency: 'high', Authorization: 'vapid t=' + t + ', k=' + pub }, muteHttpExceptions: true };
  }));
  res.forEach(function (r, i) { var c = r.getResponseCode(); if (c === 404 || c === 410) dead.push(devices[i].id); else if (c >= 300) console.error('push', c, r.getContentText().slice(0, 200)); });
  if (dead.length) { var lock = LockService.getScriptLock(); lock.waitLock(25000); try { sheetStore(SpreadsheetApp.openById(prop('SHEET_ID'))).prune('push', function (d) { return dead.indexOf(d.id) >= 0; }); SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}

// ---------- sign-in ----------
function sign(s) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, prop('SECRET'))).replace(/=+$/, ''); }
function newSession(email) { var b = Utilities.base64EncodeWebSafe(JSON.stringify({ e: email, x: Date.now() + SESSION_DAYS * 864e5 })); return b + '.' + sign(b); }
function readSession(t) {
  var p = String(t || '').split('.'); if (p.length !== 2 || !prop('SECRET') || sign(p[0]) !== p[1]) return '';
  var o = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString()); return o.x > Date.now() ? o.e : '';
}
function err(c) { var e = new Error(c); e.code = c; return e; }
function known(email) { return run(function (app) { return app.findEmployee(email); }); }

var PUBLIC = {
  config: function () { return { clientId: prop('GOOGLE_CLIENT_ID'), vapid: prop('VAPID_PUBLIC') }; },
  google: function (p) {
    var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(String(p.credential || '')), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw err('LOGIN');
    var c = JSON.parse(r.getContentText());
    if (!prop('GOOGLE_CLIENT_ID') || c.aud !== prop('GOOGLE_CLIENT_ID') || !/^(https:\/\/)?accounts\.google\.com$/.test(c.iss) || String(c.email_verified) !== 'true' || +c.exp * 1000 < Date.now()) throw err('LOGIN');
    var e = known(c.email); if (!e) throw err('NO_ACCESS'); return { token: newSession(e.email) };
  },
  // A six-digit code by e-mail. The answer is the same whether or not the address is on the list.
  code: function (p) {
    var email = String(p.email || '').trim().toLowerCase().slice(0, 120), c = CacheService.getScriptCache(), e = known(email); if (!e) return { ok: true };
    var lock = LockService.getScriptLock(), code; lock.waitLock(25000);
    try {
      var n = +(c.get('codes:' + e.email) || 0); if (n >= 5 || c.get('wait:' + e.email)) return { ok: true };
      c.put('codes:' + e.email, String(n + 1), 3600); c.put('wait:' + e.email, '1', 30);
      code = ('000000' + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 1000000).slice(-6);
      c.put('code:' + e.email, JSON.stringify({ c: code, n: 0 }), 600);
    } finally { lock.releaseLock(); }
    MailApp.sendEmail({ to: e.email, subject: code + ' je koda za prijavo / is your sign-in code', body: 'Koda za prijavo: ' + code + '\nVelja 10 minut. Če je nisi zahteval/a, sporočilo prezri.\n\nSign-in code: ' + code + '\nValid for 10 minutes. Ignore this message if you did not ask for it.', name: 'Prihod' });
    return { ok: true };
  },
  codeLogin: function (p) {
    var email = String(p.email || '').trim().toLowerCase().slice(0, 120), c = CacheService.getScriptCache(), lock = LockService.getScriptLock(), k = 'code:' + email; lock.waitLock(25000);
    try {
      var o = JSON.parse(c.get(k) || 'null'); if (!o || o.n >= 5) throw err('CODE');
      if (o.c !== String(p.code || '').replace(/\D/g, '')) { o.n++; c.put(k, JSON.stringify(o), 600); throw err('CODE'); }
      c.remove(k);
    } finally { lock.releaseLock(); }
    if (!known(email)) throw err('NO_ACCESS'); return { token: newSession(email) };
  }
};

function doPost(e) {
  var res;
  try {
    var q = JSON.parse(e.postData.contents), a = String(q.a);
    if (Object.prototype.hasOwnProperty.call(PUBLIC, a)) res = PUBLIC[a](q.p || {});
    else { var email = readSession(q.t); if (!email) throw err('LOGIN'); res = run(function (app) { return app.handle(email, a, q.p); }, !Core.app({}).isRead(a)); }
    res = { ok: res };
  } catch (x) { if (!x.code) console.error(x.stack || x.message); res = { err: x.code || 'SERVER' }; }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('Prihod deluje. / Prihod is running.'); }
