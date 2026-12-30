// Runs the built Apps Script file against small stand-ins for Google's services.
const test = require('node:test'), A = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), C = require('node:crypto'), path = require('node:path');
function gas() {
  const w = { sheets: [], mails: [], fetched: [], pushStatus: 201, props: {}, cache: {}, locked: false };
  const sgn = b => [...b].map(x => x > 127 ? x - 256 : x), buf = x => typeof x === 'string' ? Buffer.from(x) : Buffer.from(x.map(b => b & 255));
  const sheet = name => { const s = { name, max: 1000, v: [], fmt: 0 }; const R = (r, c, h = 1, wd = 1) => ({ setNumberFormat() { return this; }, setFontWeight() { return this; }, setBackground() { return this; },
    setValues(v) { A.ok(r + h - 1 <= s.max, 'outside the sheet'); v.forEach((row, i) => row.forEach((x, j) => put(r + i, c + j, x))); return this; }, setValue(x) { put(r, c, x); return this; } });
    const put = (r, c, x) => { while (s.v.length < r) s.v.push([]); x = String(x); A.ok(!/^[=+@-]/.test(x), 'formula: ' + x); s.v[r - 1][c - 1] = x.replace(/^'/, ''); };
    return Object.assign(s, { getName: () => name, getMaxRows: () => s.max, getMaxColumns: () => 20, insertColumnsAfter() {}, insertRowsAfter: (_, n) => s.max += n, setFrozenRows() {}, getRange: R, deleteRow: n => { s.v.splice(n - 1, 1); s.max--; }, getDataRange: () => ({ getDisplayValues: () => { const W = Math.max(...s.v.map(r => r.length)); return s.v.map(r => Array.from({ length: W }, (_, i) => r[i] ?? '')); } }) }); };
  const ss = { getId: () => 'SID', getUrl: () => 'url', setSpreadsheetTimeZone() {}, getSheets: () => [...w.sheets], getNumSheets: () => w.sheets.length, deleteSheet: s => w.sheets.splice(w.sheets.indexOf(s), 1), getSheetByName: n => w.sheets.find(s => s.name === n) || null, insertSheet: n => { const s = sheet(n); w.sheets.push(s); return s; } };
  w.sheets.push(sheet('Sheet1'));
  const g = { console: { log() {}, error: (...a) => (w.errors = w.errors || []).push(a.join(' ')) },
    SpreadsheetApp: { create: () => ss, openById: () => ss, flush() {} }, Session: { getEffectiveUser: () => ({ getEmail: () => 'HR@x.si' }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => w.props[k] ?? null, setProperty: (k, v) => { w.props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => w.cache[k] ?? null, put: (k, v) => { w.cache[k] = v; }, remove: k => delete w.cache[k] }) },
    LockService: { getScriptLock: () => ({ waitLock() { A.ok(!w.locked, 'lock taken twice'); w.locked = true; }, releaseLock() { w.locked = false; } }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    MailApp: { sendEmail: m => { A.ok(!w.locked); w.mails.push(m); } },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => w.google ? 200 : 400, getContentText: () => JSON.stringify(w.google) }), fetchAll: l => { A.ok(!w.locked); w.fetched.push(...l); return l.map(() => ({ getResponseCode: () => w.pushStatus, getContentText: () => '' })); } },
    ContentService: { MimeType: {}, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
    Utilities: { DigestAlgorithm: {}, Charset: {}, getUuid: () => C.randomUUID(), computeDigest: (_, s) => sgn(C.createHash('sha256').update(buf(s)).digest()), computeHmacSha256Signature: (v, k) => sgn(C.createHmac('sha256', buf(k)).update(buf(v)).digest()),
      base64EncodeWebSafe: x => { const b = buf(x).toString('base64url'); return b + '='.repeat((4 - b.length % 4) % 4); }, base64DecodeWebSafe: s => sgn(Buffer.from(s, 'base64url')), newBlob: b => ({ getDataAsString: () => buf(b).toString() }),
      formatDate: (d, tz, f) => { const s = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(d); return f === 'HH:mm' ? s.slice(11) : s.slice(0, 10); } } };
  vm.createContext(g); vm.runInContext(fs.readFileSync(path.join(__dirname, '../backend/Prihod.gs'), 'utf8'), g); g.setup();
  w.g = g; w.call = (a, p, t) => JSON.parse(g.doPost({ postData: { contents: JSON.stringify({ a, p, t }) } }).s);
  w.login = email => { delete w.cache['wait:' + email]; w.call('code', { email }); return w.call('codeLogin', { email, code: w.mails.at(-1).subject.slice(0, 6) }).ok.token; };
  w.tab = n => w.sheets.find(s => s.name === n).v; return w;
}
test('setup, sign-in by code, clocking and the Sheet', () => {
  const w = gas(), t = w.login('hr@x.si'); A.equal(w.call('boot', {}, t).ok.me.role, 'hr'); A.ok(!w.sheets.some(s => s.name === 'Sheet1'));
  const r = w.call('clock', { op: 'in' }, t); A.ok(r.ok, JSON.stringify([r, w.errors])); A.ok(r.ok.open);
  A.equal(w.call('clock', { op: 'in' }, t).err, 'ALREADY_IN'); const tab = w.sheets.find(s => /^Ure \d{4}$/.test(s.name)); A.equal(tab.v.length, 2); A.equal(tab.v[0][4], 'Prihod');
  w.g.setup(); A.equal(w.tab('Zaposleni').length, 2);
});
test('sign-in refuses strangers, wrong codes and forged sessions', () => {
  const w = gas(); A.deepEqual(w.call('code', { email: 'x@y.si' }), { ok: { ok: true } }); A.equal(w.mails.length, 0);
  w.call('code', { email: 'hr@x.si' }); const good = w.mails[0].subject.slice(0, 6), bad = good === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) A.equal(w.call('codeLogin', { email: 'hr@x.si', code: bad }).err, 'CODE'); A.equal(w.call('codeLogin', { email: 'hr@x.si', code: good }).err, 'CODE');
  const t = w.login('hr@x.si'), [b, s] = t.split('.'), f = Buffer.from(JSON.stringify({ e: 'hr@x.si', x: 9e15 })).toString('base64url'); A.equal(w.call('boot', {}, f + '.' + s).err, 'LOGIN'); A.equal(w.call('boot', {}, '').err, 'LOGIN'); A.equal(w.call('boot', {}, b).err, 'LOGIN');
  const claim = { aud: 'CID', iss: 'https://accounts.google.com', email: 'HR@x.si', email_verified: 'true', exp: 9e9 }; w.google = claim; A.equal(w.call('google', { credential: 'x' }).err, 'LOGIN');
  w.props.GOOGLE_CLIENT_ID = 'CID'; A.ok(w.call('google', { credential: 'x' }).ok.token); w.google = { ...claim, aud: 'other' }; A.equal(w.call('google', { credential: 'x' }).err, 'LOGIN'); w.google = { ...claim, email: 'no@x.si' }; A.equal(w.call('google', { credential: 'x' }).err, 'NO_ACCESS');
});
test('text cannot become a formula and columns may be moved', () => {
  const w = gas(), t = w.login('hr@x.si'), r = w.call('employeeSave', { isNew: true, email: 'a@x.si', name: '=HYPERLINK("x")', role: 'employee', manager: 'hr@x.si', hours: 8, vacDays: 25, active: true }, t); A.ok(r.ok, JSON.stringify([r, w.errors]));
  w.tab('Zaposleni').forEach(row => row.push(row.shift())); A.equal(w.call('employees', {}, t).ok.list[1].name, '=HYPERLINK("x")');
});
test('push is signed correctly and dead devices are dropped', () => {
  const w = gas(), t = w.login('hr@x.si'); w.props.APP_URL = 'https://example.org/prihod/'; w.call('employeeSave', { isNew: true, email: 'a@x.si', name: 'Ana', role: 'employee', manager: 'hr@x.si', hours: 8, vacDays: 25, active: true }, t);
  A.ok(w.call('pushAdd', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }, t).ok); const a = w.login('a@x.si'); w.pushStatus = 410; const n = new Date(Date.now()).toISOString().slice(0, 10);
  let d = n; while (!w.g.Core.isWorkday(d)) d = w.g.Core.addDays(d, 1); A.ok(w.call('leaveCreate', { type: 'wfh', from: d, to: d }, a).ok);
  A.equal(w.fetched.length, 1, String(w.errors)); const [, jwt, k] = w.fetched[0].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/), raw = Buffer.from(k, 'base64url'), [h, c, s] = jwt.split('.');
  const key = C.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  A.ok(C.verify('sha256', Buffer.from(h + '.' + c), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))); A.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://fcm.googleapis.com'); A.equal(w.tab('Naprave').length, 1);
  A.equal(w.call('notices', {}, t).ok.list.length, 1); w.g.tick();
});
test('a Sheet made by an older version gets the new columns and keeps its data', () => {
  const w = gas(), t = w.login('hr@x.si'), b = { email: 'hr@x.si', ym: '2027-01', gross: 2000, senior: 0, km: 0, ticket: 0, meal: 0, kids: 0, relief: 0, main: true, reward: 0, overtime: 0, refund: 0, deduct: 0 }; A.ok(w.call('paySave', b, t).ok);
  const old = w.tab('Plače'); old.forEach(r => r.splice(12)); A.ok(!old[0].includes('Fiksni dogovor na mesec'));
  const r = w.call('paySave', { ...b, fixed: 3000 }, t); A.ok(r.ok, JSON.stringify([r, w.errors])); A.equal(old[0].filter(h => h === 'Fiksni dogovor na mesec').length, 1); A.equal(old[1][old[0].indexOf('Fiksni dogovor na mesec')], '3000'); A.equal(old[1][old[0].indexOf('Bruto plača')], '2000');
});
