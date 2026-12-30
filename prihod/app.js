/* Screens. All rules live in core.js; this file only shows data and sends clicks. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var isDemo = !CONFIG.api || /[?&]demo\b/.test(location.search);
  var root = $('#root'), dlg = $('#dlg'), token = get('prihod.token'), lang = get('prihod.lang') || (/^sl/i.test(navigator.language) ? 'sl' : 'en');
  var L = I18N[lang], view = 'today', tab = 'report', D = null, skew = 0, adj = 0, mode = '', busy = false, V = {}, ym = '', cfg = {};
  var F = { type: 'vacation', from: '', to: '', ym: '', part: false, t1: '09:00', t2: '11:00', note: '' };

  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function put(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(s, v) { return s.replace(/\{(\w+)\}/g, function (_, k) { return v[k]; }); }
  function loc() { return lang === 'sl' ? 'sl-SI' : 'en-GB'; }
  function fmt(d, o) { return new Intl.DateTimeFormat(loc(), Object.assign({ timeZone: 'UTC' }, o || { day: 'numeric', month: 'numeric', year: 'numeric' })).format(new Date(d + 'T00:00:00Z')); }
  function long(d) { return fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }); }
  function monthName(m) { var s = fmt(m + '-01', { month: 'long', year: 'numeric' }); return s.charAt(0).toUpperCase() + s.slice(1); }
  function range(l) { return (l.from === l.to ? fmt(l.from) : fmt(l.from) + ' – ' + fmt(l.to)) + (l.t1 ? ', ' + l.t1 + '–' + l.t2 : ''); }
  function hm(m) { var a = Math.abs(Math.round(m)); return (m < 0 ? '−' : '') + Math.floor(a / 60) + ':' + ('0' + a % 60).slice(-2); }
  function nextMonth(m, n) { return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).toISOString().slice(0, 7); }

  // Local time in Ljubljana; in real use it follows the server, so a wrong phone clock changes nothing.
  function now() {
    if (isDemo) return Demo.now();
    var s = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Ljubljana', dateStyle: 'short', timeStyle: 'short' }).format(new Date(Date.now() + skew)); return { date: s.slice(0, 10), time: s.slice(11, 16) };
  }

  // ---------- talking to the server ----------
  async function api(a, p) {
    if (isDemo) { try { return Demo.call(a, p); } catch (e) { if (!e.code) console.error(e); throw { code: e.code || 'SERVER' }; } }
    var r;
    try { r = await fetch(CONFIG.api, { method: 'POST', body: JSON.stringify({ a: a, p: p || {}, t: token }) }); r = await r.json(); } catch (e) { throw { code: 'NET' }; }
    if (r.err) { if (r.err === 'LOGIN' && token || r.err === 'NO_ACCESS') { setToken(''); D = null; login(); } throw { code: r.err }; }
    return r.ok;
  }
  function setToken(t) { token = t; put('prihod.token', t); if (window.caches) caches.open('prihod-auth').then(function (c) { return t ? c.put('auth', new Response(JSON.stringify({ api: CONFIG.api, token: t }))) : c.delete('auth'); }).catch(function () {}); }
  var tt; function toast(s, bad) { var t = $('#toast'), host = dlg.open ? dlg : document.body; if (t.parentNode !== host) host.appendChild(t); t.textContent = s; t.className = 'on' + (bad ? ' bad' : ''); clearTimeout(tt); tt = setTimeout(function () { t.className = ''; }, bad ? 5000 : 2800); }
  async function go(fn) { if (busy) return; busy = true; document.body.style.cursor = 'progress'; try { await fn(); } catch (e) { if (!e.code) console.error(e); toast(L.err[e.code] || L.err.SERVER, true); } finally { busy = false; document.body.style.cursor = ''; } }
  function took(d) { D = d; if (!isDemo) { var n = now(); skew += (Core.dayDiff(n.date, d.now.date) * 1440 + Core.mins(d.now.time) - Core.mins(n.time)) * 6e4; } }
  async function boot() { took(await api('boot')); if (D.prefs.lang && D.prefs.lang !== lang && !get('prihod.lang')) { lang = D.prefs.lang; L = I18N[lang]; } if (!mode) { var l = D.leaves.filter(function (x) { return x.status === 'ok' && x.from <= D.now.date && x.to >= D.now.date && (x.type === 'wfh' || x.type === 'trip'); })[0]; mode = l ? l.type : 'office'; } }

  // ---------- frame ----------
  var ICON = { today: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', leave: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 2.8V6M16 2.8V6"/>', month: '<path d="M5 20V11M12 20V4M19 20v-6"/>', team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.4-4 3-6 6.5-6s6.100 2 6.500 6M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2 .8 3.200 2.700 3.500 5.500"/>', hr: '<path d="M6 3h9l4 4v14H6zM9.500 12h6M9.500 16h6"/>', me: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.200"/><circle cx="8" cy="17" r="2.200"/>' };
  function frame(html) {
    var items = ['today', 'leave', 'month'].concat(D.manager ? ['team'] : [], D.me.role === 'hr' ? ['hr'] : [], ['me']);
    if (items.indexOf(view) < 0) view = 'today';
    document.documentElement.lang = lang;
    root.innerHTML = '<div class="app' + (isDemo ? ' demo' : '') + '"><nav><b>' + esc(D.set.company) + '</b>' + items.map(function (k) { return '<button data-go="' + k + '"' + (k === view ? ' aria-current="page"' : '') + '><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg><span>' + L[k === 'month' ? 'monthTab' : k] + '</span>' + (k === 'team' && D.todo ? '<i>' + D.todo + '</i>' : '') + '</button>'; }).join('') + '</nav><main>' + html + '</main></div>';
    if (isDemo) demoBar();
  }
  function demoBar() {
    var d = $('#demo'); d.hidden = false;
    d.innerHTML = '<div class="row"><b>' + L.demo + '</b><span class="sp"></span><label class="row">' + L.view + ' <select id="who" style="width:auto">' + Demo.people().map(function (p) { return '<option value="' + p.email + '"' + (p.email === Demo.who() ? ' selected' : '') + '>' + esc(p.name) + ' · ' + { ana: lang === 'sl' ? 'zaposlena' : 'employee', marko: lang === 'sl' ? 'vodja' : 'manager', petra: L.hr.toLowerCase(), igor: 'auto 8–16' }[p.email.split('@')[0]] + '</option>'; }).join('') + '</select></label><span>' + L.clock + ' <b id="dclock">' + now().time + '</b></span><button data-skip="15">+15 min</button><button data-skip="60">+1 h</button><button data-reset>' + L.reset + '</button></div>';
  }
  async function show(v) {
    if (v) { view = v; scrollTo(0, 0); }
    if (view === 'today') return today(); if (view === 'leave') return leave(); if (view === 'me') return settings();
    if (view === 'month') { ym = ym || D.now.date.slice(0, 7); V.month = await api('month', { ym: ym }); return frame('<div class="page"><h1>' + L.month + '</h1>' + monthHtml(V.month) + '</div>'); }
    if (view === 'team') { V.team = await api('team'); return team(); }
    if (view === 'hr') return hr();
  }

  // ---------- today ----------
  function parts() {
    var o = D.stale ? null : D.open, b = o ? Core.parseBreaks(o.breaks) : [], last = b[b.length - 1], n = now(), recs = D.recs.slice();
    if (o && o.date !== n.date) recs.push(o);
    var x = Core.day(D.me, o ? o.date : n.date, recs, D.leaves, D.set, n);
    return { o: o, onBreak: !!(last && !last.b), last: last, day: x, now: n, daily: D.me.hours * 60 };
  }
  function today() {
    var p = parts(), st = p.o ? (p.onBreak ? 'break' : 'in') : 'out', R = 2 * Math.PI * 46, w = p.day.work, own = D.recs.length;
    var line = p.onBreak ? f(L.stBreak, { t: p.last.a }) : p.o ? f(L.stIn, { t: p.o.in }) : own ? L.stDone : L.stOut;
    var h = '<div class="hero ' + st + '"><header><h1>' + esc(f(L.hello, { n: D.me.name.split(' ')[0] })) + '</h1><span>' + long(p.now.date) + '</span></header>';
    h += '<p class="st">' + line + (p.o && p.o.mode !== 'office' ? ', ' + L[p.o.mode].toLowerCase() : '') + '</p>';
    h += '<div class="dial"><svg viewBox="0 0 100 100" aria-hidden="true" style="--w:4"><circle cx="50" cy="50" r="46" style="stroke-width:4.500"/><circle id="ring" class="p" cx="50" cy="50" r="46" style="stroke-width:4.500" stroke-dasharray="' + R + '" stroke-dashoffset="' + R * (1 - Math.min(1, w / p.daily)) + '"' + (w ? '' : ' visibility="hidden"') + '/><circle id="ring2" class="p x" cx="50" cy="50" r="46" style="stroke-width:4.500" stroke-dasharray="' + R + '" stroke-dashoffset="' + R * (1 - Math.min(1, Math.max(0, w - p.daily) / p.daily)) + '"' + (w > p.daily ? '' : ' visibility="hidden"') + '/></svg>';
    h += '<button class="punch" id="punch" data-clock="' + (p.o ? 'out' : 'in') + '"' + (D.stale ? ' disabled' : '') + '><strong>' + (p.o ? L.out : L.in) + '</strong><span id="count">' + (p.o || own ? hm(w) : p.now.time) + '</span>' + (p.o || own ? '<small>' + f(L.ofDay, { h: hm(p.daily) }) + '</small>' : '') + '</button></div>';
    if (!D.stale) h += '<div class="adj"><button data-adj="-1" aria-label="' + L.earlier + '">−</button><output id="adj"></output><button data-adj="1" aria-label="' + L.later + '">+</button></div>';
    if (!p.o && !D.stale) h += '<div class="modes">' + ['office', 'wfh', 'trip'].map(function (m) { return '<button data-mode="' + m + '" aria-pressed="' + (m === mode) + '">' + L[m] + '</button>'; }).join('') + '</div>';
    if (p.o) h += '<button class="btn" data-clock="' + (p.onBreak ? 'breakEnd' : 'breakStart') + '">' + (p.onBreak ? L.brkEnd : L.brk) + '</button>';
    h += '<p id="brk"' + (p.day.brk ? '' : ' hidden') + '></p>' + bar(p) + '</div><div class="page">';
    if (D.stale) h = '<div class="page" style="padding-bottom:20px"><section class="note warn"><h2>' + L.forgot + '</h2><p>' + f(L.forgotTxt, { d: fmt(D.open.date), t: D.open.in }) + '</p><form id="fixOut" class="row"><input id="fixTime" type="time" required aria-label="' + L.out + '" value="' + Core.hhmm(Math.min(1439, Core.mins(D.open.in) + p.daily)) + '" style="width:150px"><button class="btn">' + L.save + '</button></form></section></div>' + h;
    if (D.manager && D.todo) h += '<section class="note"><div class="row"><h3 class="sp">' + f(L.todo, { n: D.todo }) + '</h3><button class="btn s" data-go="team">' + L.open + '</button></div></section>';
    h += '<section><h2>' + L.todayLog + '</h2>' + (own ? '<ul class="list">' + D.recs.map(function (r) { return '<li><span class="t"><b>' + r.in + ' – ' + (r.out || '…') + '</b> ' + L[r.mode] + '</span>' + (r.breaks ? '<span class="soft">' + L.brk + ' ' + esc(r.breaks.replace(/-/g, '–').replace(/;/g, ', ')) + '</span>' : '') + (r.source === 'auto' ? '<span class="tag">' + L.flags.auto + '</span>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="soft">' + L.nothing + (D.me.auto === 'yes' && Core.isWorkday(p.now.date) ? ' ' + f(L.autoNote, { t: D.set.autoAfter, a: D.set.autoIn, b: D.set.autoOut }) : '') + '</p>') + '</section></div>';
    frame(h); tickUi();
  }
  // The day as a strip from 6:00 to 20:00, stretched when somebody works outside it.
  function bar(p) {
    var rs = p.day.recs; if (!rs.length) return '';
    var a = 360, b = 1200; rs.forEach(function (r) { a = Math.min(a, Core.mins(r.in)); b = Math.max(b, r.out ? Core.mins(r.out) + (r.out < r.in ? 1440 : 0) : Core.nowRel(r, p.now)); });
    a = Math.floor(a / 120) * 120; b = Math.ceil(b / 120) * 120; function x(m) { return (m - a) / (b - a) * 100; }
    var h = '<div class="bar" aria-hidden="true"><div class="track">';
    rs.forEach(function (r) { var q = function (t) { var m = Core.mins(t); return m < Core.mins(r.in) ? m + 1440 : m; }, s = Core.mins(r.in), e = r.out ? q(r.out) : Math.max(s, Core.nowRel(r, p.now)); h += '<i style="left:' + x(s) + '%;width:' + Math.max(.5, x(e) - x(s)) + '%"></i>'; Core.parseBreaks(r.breaks).forEach(function (k) { var c = q(k.a), d = k.b ? q(k.b) : e; h += '<u style="left:' + x(c) + '%;width:' + Math.max(.5, x(d) - x(c)) + '%"></u>'; }); });
    h += '</div><div class="scale">'; for (var m = a + 120; m < b; m += 240) h += '<span style="left:' + x(m) + '%">' + (m / 60) % 24 + '</span>'; return h + '</div></div>';
  }
  function tickUi() {
    if (!D || view !== 'today') return;
    var p = parts(), c = $('#count'); if (!c) return;
    c.textContent = p.o || D.recs.length ? hm(p.day.work) : p.now.time;
    var R = 2 * Math.PI * 46, r = $('#ring'), r2 = $('#ring2'), w = p.day.work;
    r.setAttribute('visibility', w ? 'visible' : 'hidden'); r.setAttribute('stroke-dashoffset', R * (1 - Math.min(1, w / p.daily))); r2.setAttribute('visibility', w > p.daily ? 'visible' : 'hidden'); r2.setAttribute('stroke-dashoffset', R * (1 - Math.min(1, Math.max(0, w - p.daily) / p.daily)));
    var o = $('#adj'), max = +D.set.adjMax; if (o) { o.innerHTML = Core.hhmm(Core.mins(p.now.time) + adj) + '<small>' + (adj ? (adj > 0 ? '+' : '−') + Math.abs(adj) + ' min' : L.recNow) + '</small>'; $('[data-adj="-1"]').disabled = adj <= -max; $('[data-adj="1"]').disabled = adj >= max; }
    var b = $('#brk'), lim = +D.set.breakMin + +D.set.breakBuffer; if (b) { b.hidden = !p.day.brk && !p.onBreak; b.textContent = p.day.brk > lim ? f(L.breakOver, { l: lim }) : f(L.breakLeft, { m: p.day.brk, l: D.set.breakMin }); }
  }
  function remind() {
    if (!D) return; var n = now(), dc = $('#dclock'); if (dc) dc.textContent = n.time;
    var recs = D.recs.slice(); if (D.open && D.open.date !== n.date) recs.push(D.open);
    Core.due(D.me, D.prefs, recs, D.leaves, D.set, n).forEach(function (r) {
      var k = 'prihod.sent.' + D.me.email, seen = get(k).split(' '); if (seen.indexOf(r.key) >= 0) return;
      put(k, seen.concat(r.key).slice(-12).join(' ')); toast(f(L.alert[r.msg], r)); try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {} beep();
    });
  }
  function beep() { try { var c = beep.c = beep.c || new (window.AudioContext || window.webkitAudioContext)(); if (c.state !== 'running') return; [0, .22].forEach(function (t) { var o = c.createOscillator(), g = c.createGain(); o.frequency.value = 780; g.gain.setValueAtTime(.12, c.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, c.currentTime + t + .18); o.connect(g).connect(c.destination); o.start(c.currentTime + t); o.stop(c.currentTime + t + .2); }); } catch (e) {} }

  // ---------- time off ----------
  function leave() {
    F.ym = F.ym || D.now.date.slice(0, 7);
    var v = D.vac, total = Math.max(1, v.days + v.carry), t = Core.TYPES[F.type], n = F.from ? Core.workdays(F.from, F.to || F.from) : 0, mine = D.leaves.slice().sort(function (a, b) { return a.from < b.from ? 1 : -1; });
    var busyDays = D.leaves.filter(function (l) { return l.status !== 'rejected' && l.status !== 'cancelled'; });
    var h = '<div class="page"><h1>' + L.leave + '</h1><section><div class="big"><b>' + v.left + '</b><div><h2>' + L.daysLeft + '</h2>' + (v.carryLeft ? '<p class="soft">' + f(L.ofWhich, { n: v.carryLeft, d: fmt(v.expires) }) + '</p>' : '') + (D.now.date.slice(5) > '09-30' ? '<p class="soft">' + f(L.nextYear, { y: D.vacNext.year, n: D.vacNext.left }) + '</p>' : '') + '</div></div><div class="vbar" aria-hidden="true"><i style="width:' + v.used / total * 100 + '%"></i><u style="width:' + v.pending / total * 100 + '%"></u></div><p class="small soft">' + v.used + ' ' + L.used + ', ' + v.pending + ' ' + L.pending + '</p></section>';
    h += '<div class="two"><section><h2>' + L.newLeave + '</h2><div class="chips">' + Object.keys(Core.TYPES).map(function (k) { return '<button data-type="' + k + '" aria-pressed="' + (k === F.type) + '">' + L.types[k] + '</button>'; }).join('') + '</div><p class="soft small">' + L.typeHelp[F.type] + '</p>';
    h += '<div class="mon"><button data-fm="-1" aria-label="' + L.prev + '">‹</button><h3>' + monthName(F.ym) + '</h3><button data-fm="1" aria-label="' + L.next + '">›</button></div><div class="cal">';
    for (var i = 0; i < 7; i++) h += '<span>' + fmt(Core.addDays('2024-01-01', i), { weekday: 'short' }) + '</span>';
    var first = F.ym + '-01', lead = (Core.weekday(first) + 6) % 7; for (i = 0; i < lead; i++) h += '<span></span>';
    for (var d = first; d <= Core.monthEnd(F.ym); d = Core.addDays(d, 1)) {
      var hol = Core.holiday(d), on = F.from && d >= F.from && d <= (F.to || F.from), has = busyDays.some(function (l) { return l.from <= d && l.to >= d; });
      h += '<button type="button" data-day="' + d + '" aria-pressed="' + !!on + '" aria-label="' + long(d) + (hol ? ', ' + hol : '') + '"' + (hol ? ' title="' + hol + '"' : '') + ' class="' + (Core.isWorkday(d) ? '' : hol ? 'off hol ' : 'off ') + (d === D.now.date ? 'tod ' : '') + (has ? 'has ' : '') + (on ? 'sel' : '') + '">' + +d.slice(8) + '</button>';
    }
    h += '</div><p><b>' + (F.from ? range({ from: F.from, to: F.to || F.from }) + '</b>, ' + f(L.wd, { n: n }) : L.pick + '</b>') + '</p><form id="leaveForm" class="row" style="align-items:stretch;flex-direction:column">';
    if (t.partial && F.from && (!F.to || F.to === F.from)) h += '<label class="c"><input type="checkbox" id="part"' + (F.part ? ' checked' : '') + '>' + L.partDay + '</label>' + (F.part ? '<div class="grid"><label>' + (lang === 'sl' ? 'Od' : 'From') + '<input type="time" id="t1" required value="' + F.t1 + '"></label><label>' + L.to + '<input type="time" id="t2" required value="' + F.t2 + '"></label></div>' : '');
    h += '<label>' + L.note + '<input id="lnote" maxlength="300" value="' + esc(F.note) + '"></label><button class="btn"' + (F.from ? '' : ' disabled') + '>' + (t.approve ? L.send : L.record) + '</button></form></section>';
    h += '<section><h2>' + L.myReq + '</h2>' + (mine.length ? '<ul class="list">' + mine.map(function (l) { return '<li><span class="t"><b>' + L.types[l.type] + '</b><br>' + range(l) + (l.reason ? '<br><span class="soft small">' + esc(l.reason) + '</span>' : '') + '</span><span class="tag ' + (l.status === 'ok' ? 'ok' : l.status === 'rejected' ? 'w' : '') + '">' + L.st[l.status] + '</span>' + (l.status === 'manager' || l.status === 'hr' || l.status === 'ok' && l.from >= D.now.date ? '<button class="link" data-cancel="' + esc(l.id) + '">' + L.cancel + '</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="soft">' + L.noReq + '</p>') + '</section></div></div>';
    frame(h);
  }

  // ---------- month (own, or a team member's) ----------
  function tags(x) { return x.leave.map(function (l) { return '<span class="tag">' + L.types[l.type] + (l.partial ? ' ' + hm(l.min) : '') + '</span>'; }).join('') + (x.holiday ? '<span class="tag">' + (lang === 'sl' ? x.holiday : L.holiday) + '</span>' : '') + x.flags.filter(function (k, i, a) { return a.indexOf(k) === i; }).map(function (k) { return '<span class="tag ' + (k === 'auto' ? '' : 'w') + '">' + L.flags[k] + '</span>'; }).join('') + (x.recs.some(function (r) { return r.source === 'hr'; }) ? '<span class="tag">' + L.src.hr + '</span>' : ''); }
  function monthHtml(m) {
    var s = m.sum, td = D.now.date, days = m.days.filter(function (x) { return x.date <= td || x.leave.length; });
    var h = '<div class="mon"><button data-ym="-1" aria-label="' + L.prev + '">‹</button><h2>' + monthName(m.ym) + '</h2><button data-ym="1" aria-label="' + L.next + '">›</button></div>';
    h += '<div class="fig">' + [[hm(s.work), L.worked], [hm(s.credit), L.credit], [hm(s.expected), L.target], [(s.balance > 0 ? '+' : '') + hm(s.balance), L.balance], [hm(s.over), L.overH]].map(function (x) { return '<div><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('') + '</div>';
    h += '<div class="row end">' + (m.canFix ? '<button class="btn s" data-rec="">' + L.addRec + '</button>' : '') + (m.canFix && D.me.role === 'hr' ? '<button class="btn s line" data-addleave>' + L.addLeave + '</button>' : '') + '<button class="btn s line" data-own="xlsx">Excel</button><button class="btn s line" data-own="print">' + L.print + '</button></div>';
    h += '<table class="mt"><thead><tr><th>' + L.day + '</th><th>' + L.records + '</th><th class="num">' + L.hours + '</th><th></th></tr></thead><tbody>' + days.map(function (x) {
      return '<tr class="' + (x.flags.indexOf('missing') >= 0 || x.flags.indexOf('noOut') >= 0 ? 'mis' : x.workday ? '' : 'we') + '"><td class="nw">' + fmt(x.date, { weekday: 'short' }) + ' ' + fmt(x.date, { day: 'numeric', month: 'numeric' }) + '</td><td class="nw">' + x.recs.map(function (r) { var s = r.in + '–' + (r.out || '…'); return m.canFix && (r.out || x.date < td) ? '<button class="link" data-rec="' + esc(r.id) + '" data-d="' + x.date + '">' + s + '</button>' : s; }).join('<br>') + (!x.recs.length && m.canFix && x.date <= td && x.flags.length ? '<button class="link" data-rec="" data-d="' + x.date + '">' + L.add + '</button>' : '') + (x.brk ? '<br><span class="soft small">' + L.brk + ' ' + x.brk + ' min</span>' : '') + '</td><td class="num">' + (x.work ? hm(x.work) : '') + '</td><td>' + tags(x) + '</td></tr>';
    }).join('') + '</tbody></table>';
    if (m.canFix && D.me.role === 'hr') { var ls = {}; m.days.forEach(function (x) { x.leave.forEach(function (l) { ls[l.id] = ls[l.id] || { type: l.type, a: x.date, partial: l.partial }; ls[l.id].b = x.date; }); }); h += Object.keys(ls).length ? '<section><h2>' + L.leave + '</h2><ul class="list">' + Object.keys(ls).map(function (id) { var l = ls[id]; return '<li><span class="t"><b>' + L.types[l.type] + '</b> ' + range({ from: l.a, to: l.b }) + '</span>' + (l.partial ? '' : '<button class="link" data-endleave="' + esc(id) + '" data-d="' + l.b + '">' + L.edit + '</button>') + '<button class="link" data-hrcancel="' + esc(id) + '">' + L.remove + '</button></li>'; }).join('') + '</ul></section>' : ''; }
    return h;
  }

  // ---------- team ----------
  function team() {
    var t = V.team, order = { in: 0, break: 1, done: 2, out: 3, away: 4 }, name = { in: L.sIn, break: L.sBreak, done: L.sDone, out: L.sOut, away: L.sAway };
    var h = '<div class="page"><h1>' + L.team + '</h1><section><h2>' + L.requests + '</h2>' + (t.requests.length ? '<ul class="list">' + t.requests.map(function (l) {
      return '<li><span class="t"><b>' + esc(l.name) + '</b>, ' + L.types[l.type].toLowerCase() + '<br>' + range(l) + ', ' + f(L.wd, { n: l.days }) + (l.note ? '<br>' + esc(l.note) : '') + '<br><span class="soft small">' + (l.type === 'vacation' ? f(L.left, { n: l.left }) + '. ' : '') + (l.also.length ? f(L.also, { n: esc(l.also.join(', ')) }) + '. ' : '') + (l.skipsManager ? f(L.skips, { n: esc(l.managerName) }) : '') + '</span></span><span class="row"><button class="btn s" data-ok="' + esc(l.id) + '">' + L.approve + '</button><button class="btn s red" data-no="' + esc(l.id) + '">' + L.reject + '</button></span></li>';
    }).join('') + '</ul>' : '<p class="soft">' + L.noTodo + '</p>') + '</section>';
    h += '<section><h2>' + L.now + '</h2><div class="people">' + t.people.slice().sort(function (a, b) { return order[a.state] - order[b.state] || a.name.localeCompare(b.name, 'sl'); }).map(function (p) { return '<div><span class="dot ' + p.state + '"></span><span class="sp"><button class="link" style="padding:0;min-height:28px" data-person="' + esc(p.email) + '">' + esc(p.name) + '</button><br><span class="small soft">' + (p.state === 'away' ? L.types[p.leave] : name[p.state] + (p.in ? ', ' + p.in + (p.out ? '–' + p.out : '') : '') + (p.mode && p.mode !== 'office' ? ', ' + L[p.mode].toLowerCase() : p.leave ? ', ' + L.types[p.leave].toLowerCase() : '')) + '</span></span></div>'; }).join('') + '</div></section>';
    h += '<section><h2>' + L.upcoming + '</h2>' + (t.upcoming.length ? '<ul class="list">' + t.upcoming.map(function (l) { return '<li><span class="t"><b>' + esc(l.name) + '</b></span><span>' + L.types[l.type] + '</span><span class="soft">' + range(l) + '</span></li>'; }).join('') + '</ul>' : '<p class="soft">' + L.noUp + '</p>') + '</section></div>';
    frame(h);
  }
  async function person(email) { V.who = email; ym = ym || D.now.date.slice(0, 7); V.month = await api('month', { email: email, ym: ym }); personHtml(); }
  function personHtml() { frame('<div class="page"><div class="row"><h1 class="sp">' + esc(V.month.emp.name) + '</h1><button class="btn s line" data-go="' + view + '">' + L.close + '</button></div>' + monthHtml(V.month) + '</div>'); }

  // ---------- HR ----------
  async function hr() {
    V.who = ''; var h = '<div class="page"><h1>' + L.hr + '</h1><div class="tabs" role="tablist">' + [['report', L.tReport], ['pay', L.tPay], ['export', L.tExport], ['people', L.tPeople], ['log', L.tLog], ['rules', L.tRules]].map(function (x) { return '<button role="tab" data-tab="' + x[0] + '" aria-selected="' + (x[0] === tab) + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (tab === 'report') {
      ym = ym || D.now.date.slice(0, 7); var r = V.report = await api('report', { ym: ym }), any = r.rows.filter(function (x) { return x.issues.length; });
      h += '<div class="mon"><button data-ym="-1" aria-label="' + L.prev + '">‹</button><h2>' + monthName(ym) + '</h2><button data-ym="1" aria-label="' + L.next + '">›</button></div>' + (ym >= D.now.date.slice(0, 7) ? '<p class="soft">' + L.partial + '</p>' : '');
      h += '<div class="row"><button class="btn s" data-toexport>' + L.tExport + '</button></div>';
      h += '<div class="scroll"><table><thead><tr><th>' + L.person + '</th>' + [L.worked, L.overH, L.types.vacation, L.types.sick, L.credit, L.target, L.balance].map(function (x) { return '<th class="num">' + x + '</th>'; }).join('') + '</tr></thead><tbody>' + r.rows.map(function (x) { var s = x.sum; return '<tr><td><button class="link" data-person="' + esc(x.email) + '">' + esc(x.name) + '</button></td>' + [hm(s.work), hm(s.over), s.leave.vacation.days, s.leave.sick.days, hm(s.credit), hm(s.expected), (s.balance > 0 ? '+' : '') + hm(s.balance)].map(function (v) { return '<td class="num">' + v + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      h += '<section><h2>' + L.issues + '</h2>' + (any.length ? '<ul class="list">' + any.map(function (x) { return x.issues.map(function (i) { return '<li><button class="link t" style="text-align:left" data-person="' + esc(x.email) + '">' + esc(x.name) + '</button><span class="soft">' + fmt(i.date) + '</span>' + i.flags.filter(function (k) { return k !== 'auto'; }).map(function (k) { return '<span class="tag w">' + L.flags[k] + '</span>'; }).join('') + '</li>'; }).join(''); }).join('') + '</ul>' : '<p class="soft">' + L.noIssues + '</p>') + '</section>';
    } else if (tab === 'pay') {
      ym = ym || D.now.date.slice(0, 7); var y = V.pay = await api('payroll', { ym: ym }), ok = y.rows.filter(function (x) { return x.r; }), arr = y.rows.filter(function (x) { return x.arr; }), sum = function (k) { return ok.reduce(function (n, x) { return n + x.r[k]; }, 0); };
      h += '<div class="mon"><button data-ym="-1" aria-label="' + L.prev + '">‹</button><h2>' + monthName(ym) + '</h2><button data-ym="1" aria-label="' + L.next + '">›</button></div>' + (ym >= D.now.date.slice(0, 7) ? '<p class="soft">' + L.partial + '</p>' : '');
      h += '<div class="fig money"><div><b>' + eur(sum('payout')) + '</b><span>' + L.payGets + '</span></div><div><b>' + eur(sum('cost')) + '</b><span>' + L.payCosts + '</span></div>' + (arr.length ? '<div><b>' + eur(arr.reduce(function (n, x) { return n + x.arr.balance; }, 0)) + '</b><span>' + L.owed + ' (' + L.arrT.toLowerCase() + ')</span></div>' : '') + '</div><div class="row"><button class="btn s" data-toexport>' + L.tExport + '</button></div>';
      h += '<div class="scroll"><table><thead><tr><th>' + L.person + '</th>' + ['gross', 'reward', 'net', 'travel', 'meal', 'payout', 'cost'].map(function (k) { return '<th class="num">' + L.l[k] + '</th>'; }).join('') + '</tr></thead><tbody>' + y.rows.map(function (x) { return '<tr><td class="nw"><button class="link" data-pay="' + esc(x.email) + '">' + esc(x.name) + '</button></td>' + (x.r ? ['gross', 'reward', 'net', 'travel', 'meal', 'payout', 'cost'].map(function (k) { return '<td class="num nw">' + (k === 'payout' || k === 'cost' ? '<b>' + eur(x.r[k]) + '</b>' : eur(x.r[k])) + '</td>'; }).join('') : '<td colspan="7" class="soft">' + L.payNone + ' <button class="link" data-pay="' + esc(x.email) + '">' + L.payEnter + '</button></td>') + '</tr>'; }).join('') + '</tbody></table></div>';
      if (arr.length) { var ks = ['fixed', 'cost', 'costs', 'due', 'paid', 'balance']; h += '<section><h2>' + L.arrT + '</h2><p class="soft">' + L.arrHelp + '</p><div class="scroll"><table id="arr"><thead><tr><th>' + L.person + '</th>' + ks.map(function (k) { return '<th class="num">' + L.a[k] + '</th>'; }).join('') + '<th></th></tr></thead><tbody>' + arr.map(function (x) { return '<tr><td class="nw"><button class="link" data-pay="' + esc(x.email) + '">' + esc(x.name) + '</button></td>' + ks.map(function (k) { return '<td class="num nw">' + (k === 'due' || k === 'balance' ? '<b>' + eur(x.arr[k]) + '</b>' : eur(x.arr[k])) + '</td>'; }).join('') + '<td class="nw"><button class="link" data-payout="' + esc(x.email) + '">' + L.addPaid + '</button></td></tr>'; }).join('') + '</tbody></table></div></section>'; }
      if (ok[0]) h += '<p class="soft small">' + f(L.payPaid, { m: monthName(ok[0].r.paid).toLowerCase() }) + '. ' + f(L.payNote, { y: ok[0].r.paid.slice(0, 4) }) + '</p>';
    } else if (tab === 'export') {
      if (!V.emps) V.emps = (await api('employees')).list;
      if (!X.from) preset('last');
      h += '<div class="two"><section><h2>' + L.xTitle + '</h2><div class="chips">' + [['last', L.xLast], ['this', L.xThis], ['year', L.xYear]].map(function (q) { return '<button data-preset="' + q[0] + '" aria-pressed="' + (X.p === q[0]) + '">' + q[1] + '</button>'; }).join('') + '</div><div class="grid">' + field(L.fromD, 'x-from', { type: 'date', value: X.from }) + field(L.to, 'x-to', { type: 'date', value: X.to }) + '</div><label>' + L.person + '<select id="x-who"><option value="">' + L.xAll + '</option>' + V.emps.map(function (e) { return '<option value="' + esc(e.email) + '"' + (e.email === X.who ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') + '</select></label>'
        + '<div class="outs"><div><button class="btn" data-out="xlsx">' + L.xExcel + '</button></div><div><button class="btn line" data-out="print">' + L.xPrint + '</button><p class="soft small">' + L.xPrintHelp + '</p></div><div><button class="btn line" data-out="csv">' + L.xCsv + '</button><p class="soft small">' + L.xCsvHelp + '</p></div></div>' + (X.to >= D.now.date ? '<p class="soft small">' + L.partial + '</p>' : '') + '</section><section><h2>' + L.xWhat + '</h2><ul class="list">' + Object.keys(L.xSheets).map(function (k) { return '<li><span class="t"><b>' + L.xSheets[k] + '</b><br><span class="soft">' + L.xHelp[k] + '</span></span></li>'; }).join('') + '</ul></section></div>';
    } else if (tab === 'people') {
      V.emps = (await api('employees')).list; var nm = {}; V.emps.forEach(function (e) { nm[e.email] = e.name; });
      h += '<div class="row"><button class="btn s" data-emp="">' + L.addPerson + '</button></div><ul class="list">' + V.emps.map(function (e) { return '<li' + (e.active === 'yes' ? '' : ' style="opacity:.6"') + '><span class="t"><b>' + esc(e.name) + '</b><br><span class="soft small">' + esc(e.email) + (e.manager ? ', ' + L.manager.toLowerCase() + ': ' + esc(nm[e.manager] || e.manager) : '') + '</span></span>' + (e.role === 'hr' ? '<span class="tag ok">' + L.hr + '</span>' : '') + (e.auto === 'yes' ? '<span class="tag">' + D.set.autoIn + '–' + D.set.autoOut + '</span>' : '') + (e.active === 'yes' ? '' : '<span class="tag">' + L.inactive + '</span>') + '<span class="soft">' + L.types.vacation + ' ' + e.vac.left + '</span><button class="link" data-emp="' + esc(e.email) + '">' + L.edit + '</button></li>'; }).join('') + '</ul>';
    } else if (tab === 'log') {
      var l = (await api('log')).list; h += l.length ? '<ul class="list">' + l.map(function (x) { return '<li><span class="t"><b>' + (L.acts[x.action] || esc(x.action)) + '</b> ' + esc(x.target) + '<br><span class="small">' + (x.before ? '<s>' + esc(x.before) + '</s> ' : '') + esc(x.after) + '</span>' + (x.reason ? '<br><span class="small soft">' + L.reason + ': ' + esc(x.reason) + '</span>' : '') + '</span><span class="small soft">' + esc(x.by) + '<br>' + fmt(x.at.slice(0, 10)) + x.at.slice(10) + '</span></li>'; }).join('') + '</ul>' : '<p class="soft">' + L.noLog + '</p>';
    } else h += '<form id="rules" class="grid">' + Object.keys(L.rules).map(function (k) { return '<label>' + L.rules[k] + '<input name="' + k + '" id="r-' + k + '" required value="' + esc(D.set[k]) + '"' + (/^auto/.test(k) ? ' type="time"' : /^(break|adj)/.test(k) ? ' inputmode="numeric"' : '') + '></label>'; }).join('') + '<div class="row" style="align-items:end"><button class="btn">' + L.save + '</button></div></form>';
    frame(h + '</div>');
  }

  // ---------- settings ----------
  async function pushState() { if (!('serviceWorker' in navigator) || !('PushManager' in window) || !window.Notification) return /iPhone|iPad/.test(navigator.userAgent) ? 'ios' : 'no'; if (Notification.permission === 'denied') return 'denied'; var r = await navigator.serviceWorker.getRegistration(); return r && await r.pushManager.getSubscription() ? 'on' : 'off'; }
  async function settings() {
    var p = D.prefs, s = isDemo ? 'demo' : await pushState(), al = p.alerts.split(',');
    frame('<div class="page"><h1>' + L.me + '</h1><div class="two"><form id="prefs"><section><h2>' + L.alarms + '</h2><div class="grid">' + ['arrive', 'leave'].map(function (k) { return '<label>' + (k === 'arrive' ? L.aIn : L.aOut) + '<input type="time" id="p-' + k + '" value="' + esc(p[k]) + '"></label>'; }).join('') + '</div><h3>' + L.aH + '</h3><div class="row">' + [7, 8, 9].map(function (n) { return '<label class="c"><input type="checkbox" class="al" id="p-h' + n + '" value="' + n + '"' + (al.indexOf('' + n) >= 0 ? ' checked' : '') + '>' + n + ' h</label>'; }).join('') + '</div><div><button class="btn">' + L.save + '</button></div></section></form>'
      + '<div style="display:grid;gap:26px"><section><h2>' + L.phone + '</h2>' + { on: '<p>' + L.phoneIs + '</p><div><button class="btn line" data-push="off">' + L.phoneOff + '</button></div>', off: '<div><button class="btn" data-push="on">' + L.phoneOn + '</button></div>', ios: '<p class="soft">' + L.phoneIos + '</p>', no: '<p class="soft">' + L.phoneNo + '</p>', denied: '<p class="soft">' + L.phoneDenied + '</p>', demo: '<p class="soft">' + L.phoneDemo + '</p>' }[s] + '</section><section><h2>' + L.language + '</h2><div class="chips"><button data-lang="sl" aria-pressed="' + (lang === 'sl') + '">Slovenščina</button><button data-lang="en" aria-pressed="' + (lang === 'en') + '">English</button></div></section>' + (isDemo ? '' : '<section><p class="soft">' + esc(D.me.email) + '</p><div><button class="btn line" data-logout>' + L.logout + '</button></div></section>') + '</div></div></div>');
  }
  async function push(on) {
    var r = await navigator.serviceWorker.ready, s = await r.pushManager.getSubscription();
    if (!on) { if (s) { await api('pushRemove', { endpoint: s.endpoint }); await s.unsubscribe(); } return settings(); }
    if (await Notification.requestPermission() !== 'granted') return settings();
    if (!cfg.vapid) cfg = await api('config');
    s = s || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(cfg.vapid.replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); }) });
    await api('pushAdd', { endpoint: s.endpoint }); settings();
  }

  // ---------- dialogs ----------
  function field(label, id, o) { o = o || {}; return '<label>' + label + '<input id="' + id + '" type="' + (o.type || 'text') + '" value="' + esc(o.value) + '"' + (o.req === false ? '' : ' required') + (o.attr || '') + '></label>'; }
  function ask(title, body, ok, submit, extra) {
    dlg.innerHTML = '<form><h2>' + title + '</h2>' + body + '<div class="row end">' + (extra || '') + '<button type="button" class="btn s line" data-x>' + L.cancel + '</button><button class="btn s">' + ok + '</button></div></form>';
    $('form', dlg).onsubmit = function (e) { e.preventDefault(); go(async function () { await submit(); dlg.close(); toast(L.saved); }); };
    dlg.showModal(); // the toast lives inside the dialog while it is open
  }
  dlg.addEventListener('close', function () { document.body.appendChild($('#toast')); });
  var val = function (id) { return $('#' + id).value; };
  function recDialog(id, d) {
    var m = V.month, x = m.days.filter(function (q) { return q.date === d; })[0], r = x && x.recs.filter(function (q) { return q.id === id; })[0], brk = 0;
    if (r) Core.parseBreaks(r.breaks).forEach(function (b) { if (b.b) brk += (Core.mins(b.b) - Core.mins(b.a) + 1440) % 1440; });
    async function save(rm) { V.month = await api('recordSave', { email: m.emp.email, id: id || '', date: val('d-date'), in: val('d-in'), out: val('d-out'), brk: val('d-brk'), reason: val('d-why'), remove: rm }); personHtml(); }
    ask((r ? L.fix : L.addRec) + ', ' + esc(m.emp.name), field(L.date, 'd-date', { type: 'date', value: d || D.now.date, attr: r ? ' readonly' : ' max="' + D.now.date + '"' }) + '<div class="grid">' + field(L.in, 'd-in', { type: 'time', value: r ? r.in : D.set.autoIn }) + field(L.out, 'd-out', { type: 'time', value: r ? r.out : D.set.autoOut }) + field(L.brkMin, 'd-brk', { type: 'number', value: r ? brk : 30, attr: ' min="0" max="240"' }) + '</div>' + field(L.reasonNeed, 'd-why', { attr: ' maxlength="300"' }), L.save, function () { return save(false); }, r ? '<button type="button" class="btn s red" id="d-rm">' + L.remove + '</button>' : '');
    if (r) $('#d-rm').onclick = function () { if (!$('form', dlg).reportValidity()) return; go(async function () { await save(true); dlg.close(); toast(L.saved); }); };
  }
  function empDialog(email) {
    var e = V.emps.filter(function (x) { return x.email === email; })[0], n = !e; e = e || { hours: '8', vacDays: '20', carry: '0', carryYear: D.now.date.slice(0, 4), active: 'yes', auto: 'no', role: 'employee', from: D.now.date };
    ask(n ? L.addPerson : L.editPerson, field(L.name, 'e-name', { value: e.name }) + field(L.email, 'e-mail', { type: 'email', value: e.email, attr: n ? '' : ' readonly' }) + '<label>' + L.manager + '<select id="e-man"><option value="">' + L.none + '</option>' + V.emps.filter(function (x) { return x.email !== e.email && (x.active === 'yes' || x.email === e.manager); }).map(function (x) { return '<option value="' + esc(x.email) + '"' + (x.email === e.manager ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label><div class="grid">' + field(L.hoursDay, 'e-hours', { value: e.hours, attr: ' inputmode="decimal"' }) + field(L.vacDays, 'e-vac', { type: 'number', value: e.vacDays, attr: ' min="0" max="99"' }) + field(L.carry, 'e-carry', { type: 'number', value: e.carry, attr: ' min="0" max="99"' }) + field(L.carryYear, 'e-cy', { type: 'number', value: e.carryYear, attr: ' min="2020" max="2099"' }) + field(L.from, 'e-from', { type: 'date', value: e.from, req: false }) + '</div>' + [['e-auto', f(L.auto, { a: D.set.autoIn, b: D.set.autoOut, t: D.set.autoAfter }), e.auto === 'yes'], ['e-hr', L.isHr, e.role === 'hr'], ['e-act', L.active, e.active === 'yes']].map(function (c) { return '<label class="c"><input type="checkbox" id="' + c[0] + '"' + (c[2] ? ' checked' : '') + '>' + c[1] + '</label>'; }).join(''), L.save, async function () {
      await api('employeeSave', { isNew: n, name: val('e-name'), email: val('e-mail'), manager: val('e-man'), hours: val('e-hours'), vacDays: val('e-vac'), carry: val('e-carry'), carryYear: val('e-cy'), from: val('e-from'), auto: $('#e-auto').checked, role: $('#e-hr').checked ? 'hr' : 'employee', active: $('#e-act').checked }); await boot(); await hr();
    });
  }

  function eur(n) { return new Intl.NumberFormat(loc(), { style: 'currency', currency: 'EUR' }).format(n); }
  function payDialog(email) {
    var x = V.pay.rows.filter(function (r) { return r.email === email; })[0], p = x.setup || { gross: '', senior: '0', km: '0', ticket: '0', meal: '7.96', kids: '0', relief: '0', fixed: '0', costs: '0', main: 'yes' }, q = x.extra || { reward: '0', overtime: '0', refund: '0', deduct: '0', expense: '0', note: '' }, m = monthName(ym).toLowerCase(), dec = function (v) { return lang === 'sl' ? String(v).replace('.', ',') : v; };
    function inputs(o, keys) { return '<div class="grid">' + keys.map(function (k) { return field(L.p[k], 'y-' + k, { value: dec(o[k] === '' && k === 'gross' ? '' : o[k] || '0'), attr: ' inputmode="decimal"' }); }).join('') + '</div>'; }
    var lines = x.r ? '<table class="slip"><tbody>' + Object.keys(L.l).filter(function (k) { return x.r[k] || k === 'payout' || k === 'cost'; }).map(function (k) { var minus = ['contrib', 'health', 'tax', 'deduct'].indexOf(k) >= 0, big = ['gross', 'net', 'payout', 'cost'].indexOf(k) >= 0; return '<tr' + (big ? ' class="big1"' : '') + '><td>' + L.l[k] + (k === 'travel' ? ' (' + x.r.officeDays + ' ' + (lang === 'sl' ? 'dni' : 'days') + ')' : k === 'meal' ? ' (' + x.r.mealDays + ' ' + (lang === 'sl' ? 'dni' : 'days') + ')' : '') + '</td><td class="num">' + (minus ? '−' : '') + eur(x.r[k]) + '</td></tr>'; }).join('') + '</tbody></table>' : '';
    ask(esc(x.name) + ', ' + m, lines + '<h3>' + f(L.payReg, { m: m }) + '</h3>' + inputs(p, ['gross', 'senior', 'km', 'ticket', 'meal', 'kids', 'relief']) + '<label class="c"><input type="checkbox" id="y-main"' + (p.main === 'yes' ? ' checked' : '') + '>' + L.p.main + '</label><h3>' + f(L.arrSet, { m: m }) + '</h3>' + inputs(p, ['fixed', 'costs']) + '<h3>' + f(L.payOnce, { m: m }) + '</h3>' + inputs(q, ['reward', 'overtime', 'refund', 'deduct', 'expense']) + (x.over ? '<p class="soft small">' + f(L.payOver, { h: hm(x.over) }) + '</p>' : '') + field(L.p.note, 'y-note', { value: q.note, req: false }), L.save, async function () {
      var o = { email: email, ym: ym, main: $('#y-main').checked, note: val('y-note') }; ['gross', 'senior', 'km', 'ticket', 'meal', 'kids', 'relief', 'fixed', 'costs', 'reward', 'overtime', 'refund', 'deduct', 'expense'].forEach(function (k) { o[k] = val('y-' + k); });
      await api('paySave', o); await hr();
    });
  }

  function payoutDialog(email) {
    var x = V.pay.rows.filter(function (r) { return r.email === email; })[0], a = x.arr, outs = x.payouts.filter(function (o) { return o.status !== 'void'; }), at = ym < D.now.date.slice(0, 7) ? Core.monthEnd(ym) : D.now.date;
    ask(L.arrT + ', ' + esc(x.name), '<div class="fig money"><div><b>' + eur(a.balance) + '</b><span>' + L.owed + ', ' + monthName(ym).toLowerCase() + '</span></div></div><h3>' + L.payouts + '</h3>' + (outs.length ? '<ul class="list">' + outs.map(function (o) { return '<li><span class="t"><b>' + eur(+o.amount) + '</b> ' + L.kinds[o.kind].toLowerCase() + '<br><span class="soft small">' + fmt(o.date) + (o.note ? ', ' + esc(o.note) : '') + '</span></span><button type="button" class="link" data-unpay="' + esc(o.id) + '">' + L.remove + '</button></li>'; }).join('') + '</ul>' : '<p class="soft">' + L.noPayouts + '</p>') + '<h3>' + L.add + '</h3><label>' + L.kind + '<select id="o-kind"><option value="paid">' + L.kinds.paid + '</option><option value="opening">' + L.kinds.opening + '</option></select></label><div class="grid">' + field(L.date, 'o-date', { type: 'date', value: at, attr: ' max="' + D.now.date + '"' }) + field(L.amountE, 'o-amount', { value: a.balance > 0 ? String(a.balance).replace('.', lang === 'sl' ? ',' : '.') : '', attr: ' inputmode="decimal"' }) + '</div>' + field(L.howPaid, 'o-note', { attr: ' maxlength="300"' }), L.save, async function () { await api('payoutSave', { email: email, kind: val('o-kind'), date: val('o-date'), amount: val('o-amount'), note: val('o-note') }); await hr(); });
  }

  // ---------- export ----------
  var X = { p: '', from: '', to: '', who: '' };
  function preset(p) { var m = D.now.date.slice(0, 7); X.p = p; if (p === 'year') { X.from = m.slice(0, 4) + '-01-01'; X.to = D.now.date; } else { if (p === 'last') m = nextMonth(m, -1); X.from = m + '-01'; X.to = Core.monthEnd(m); } }
  function marks(x) { return x.flags.filter(function (k, i, a) { return a.indexOf(k) === i; }).map(function (k) { return L.flags[k]; }).concat(x.recs.some(function (r) { return r.source === 'hr'; }) ? [L.src.hr] : []).join(', '); }
  function uniq(a) { return a.filter(function (v, i) { return a.indexOf(v) === i; }); }
  function dayAbsence(x) { return x.leave.map(function (l) { return L.types[l.type]; }).concat(x.holiday ? [lang === 'sl' ? x.holiday : L.holiday] : []).join(', '); }
  function sheets(d) {
    var pays = (d.pay || []).filter(function (p) { return p.r; }), arrs = (d.pay || []).filter(function (p) { return p.arr; }), N = 'num', I = 'int', T = Object.keys(Core.TYPES), who = [{ t: L.name, w: 22 }, { t: L.email, w: 26 }];
    return [
      { name: L.xSheets.sum, cols: who.concat([[L.hoursDay, N], [L.workDays, I], [L.target, N], [L.worked, N], [L.regular, N], [L.overH, N], [L.night, N], [L.sunday, N], [L.holidayWork, N], [L.holidays, I], [L.holH, N], [L.credit, N], [L.balance, N]].map(function (c) { return { t: c[0], f: c[1], w: 11 }; }), [].concat.apply([], T.map(function (t) { return [{ t: L.types[t] + ' (' + (lang === 'sl' ? 'dni' : 'days') + ')', f: I, w: 13 }, { t: L.types[t] + ' (h)', f: N, w: 13 }]; })), [{ t: L.vacLeft, f: I, w: 11 }, { t: L.issues, f: I, w: 11 }]),
        rows: d.people.map(function (p) { var s = p.sum; return [p.name, p.email, +p.hours, s.workdays, s.expected / 60, s.work / 60, s.regular / 60, s.over / 60, s.night / 60, s.sunday / 60, s.holidayWork / 60, s.paidHolidays, s.paidHolidays * p.hours, s.credit / 60, s.balance / 60].concat([].concat.apply([], T.map(function (t) { return [s.leave[t].days, s.leave[t].min / 60]; })), [p.vacLeft, s.flags]); }) },
      { name: L.xSheets.pay, cols: who.concat([{ t: L.month1, w: 11 }], Object.keys(L.l).map(function (k) { return { t: L.l[k], f: 'eur', w: 13 }; }), [{ t: L.p.note, w: 30 }]),
        rows: pays.map(function (p) { return [p.name, p.email, p.ym].concat(Object.keys(L.l).map(function (k) { return ['contrib', 'health', 'tax', 'deduct'].indexOf(k) >= 0 ? -p.r[k] : p.r[k]; }), [p.extra ? p.extra.note : '']); }).concat(pays.length ? [[L.total, '', ''].concat(Object.keys(L.l).map(function (k) { var t = pays.reduce(function (n, p) { return n + p.r[k]; }, 0); return { sum: (['contrib', 'health', 'tax', 'deduct'].indexOf(k) >= 0 ? -t : t) || 1e-9 }; }), [''])] : []) },
      { name: L.xSheets.arr, cols: who.concat([{ t: L.month1, w: 11 }], Object.keys(L.a).map(function (k) { return { t: L.a[k], f: 'eur', w: 14 }; })), rows: arrs.map(function (p) { return [p.name, p.email, p.ym].concat(Object.keys(L.a).map(function (k) { return p.arr[k]; })); }) },
      { name: L.xSheets.outs, cols: who.concat([{ t: L.date, f: 'date', w: 13 }, { t: L.kind, w: 14 }, { t: L.amountE, f: 'eur', w: 14 }, { t: L.howPaid, w: 40 }]), rows: (d.payouts || []).map(function (o) { return [o.name, o.email, o.date, L.kinds[o.kind], +o.amount, o.note]; }) },
      { name: L.xSheets.days, cols: who.concat([{ t: L.date, f: 'date', w: 13 }, { t: L.day, w: 7 }, { t: L.in, w: 13 }, { t: L.out, w: 13 }, { t: L.breakAt, w: 15 }, { t: L.brkMin, f: I, w: 9 }], [L.worked, L.regular, L.overH, L.night, L.sunday, L.holidayWork, L.credit].map(function (t) { return { t: t, f: N, w: 10 }; }), [{ t: L.absence, w: 22 }, { t: L.running, f: N, w: 10 }, { t: L.modeW, w: 13 }, { t: L.marks, w: 24 }, { t: L.reason, w: 28 }]),
        rows: [].concat.apply([], d.people.map(function (p) { return p.days.map(function (x) { return [p.name, p.email, x.date, fmt(x.date, { weekday: 'short' }), x.recs.map(function (r) { return r.in; }).join(', '), x.recs.map(function (r) { return r.out || '?'; }).join(', '), x.recs.map(function (r) { return r.breaks.replace(/;/g, ', '); }).filter(Boolean).join(', '), x.recs.length ? x.brk : '', x.work / 60, (x.work - x.over) / 60, x.over / 60, x.night / 60, x.sunday / 60, x.holidayWork / 60, x.credit / 60, dayAbsence(x), x.running / 60, uniq(x.recs.map(function (r) { return L[r.mode]; })).join(', '), marks(x), x.recs.map(function (r) { return r.note; }).filter(Boolean).join(', ')]; }); })) },
      { name: L.xSheets.leaves, cols: who.concat([{ t: L.type, w: 20 }, { t: L.fromD, f: 'date', w: 13 }, { t: L.to, f: 'date', w: 13 }, { t: L.hours, w: 13 }, { t: L.workDays, f: I, w: 10 }, { t: L.status, w: 16 }, { t: L.mgrBy, w: 20 }, { t: L.when, w: 17 }, { t: L.hrBy, w: 20 }, { t: L.when, w: 17 }, { t: L.reason, w: 26 }]), rows: d.leaves.map(function (l) { return [l.name, l.email, L.types[l.type], l.from, l.to, l.t1 ? l.t1 + '-' + l.t2 : '', +l.days, L.st[l.status], l.managerBy, l.managerAt, l.hrBy, l.hrAt, l.reason]; }) },
      { name: L.xSheets.log, cols: [{ t: L.when, w: 17 }, { t: L.who, w: 22 }, { t: L.what, w: 24 }, { t: L.person, w: 22 }, { t: L.before, w: 40 }, { t: L.after, w: 40 }, { t: L.reason, w: 30 }], rows: d.log.map(function (l) { return [l.at, l.by, L.acts[l.action] || l.action, l.target, l.before, l.after, l.reason]; }) }
    ];
  }
  function save(blob, name) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 20000); }
  function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  // Semicolons and decimal commas, so Slovenian Excel and payroll programs read it directly.
  function csv(s, name) {
    var rows = [s.cols.map(function (c) { return c.t; })].concat(s.rows);
    save(new Blob(['\ufeff' + rows.map(function (r) { return r.map(function (c) { c = typeof c === 'number' ? String(Math.round(c * 100) / 100).replace('.', ',') : String(c == null ? '' : c); if (/^[=+@\t\r]|^-(?!\d)/.test(c)) c = "'" + c; return /[";\r\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }), name + '.csv');
  }
  // One A4 page per person and month.
  function printRecords(d) {
    var box = $('#print') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'print' })), h = '';
    d.people.forEach(function (p) {
      uniq(p.days.map(function (x) { return x.date.slice(0, 7); })).forEach(function (m) {
        var days = p.days.filter(function (x) { return x.date.slice(0, 7) === m; }), t = { work: 0, over: 0, night: 0, credit: 0, brk: 0 };
        days.forEach(function (x) { Object.keys(t).forEach(function (k) { t[k] += x[k]; }); });
        h += '<article><header><div><h1>' + L.recTitle + '</h1><p>' + monthName(m) + '</p></div><div><b>' + esc(p.name) + '</b><p>' + esc(d.company) + '</p></div></header><table><thead><tr>' + [L.date, L.in, L.out, L.brkMin, L.worked, L.overH, L.night, L.credit, L.absence, L.marks].map(function (c, i) { return '<th' + (i > 2 && i < 8 ? ' class="num"' : '') + '>' + c + '</th>'; }).join('') + '</tr></thead><tbody>' + days.map(function (x) { return '<tr><td>' + fmt(x.date, { weekday: 'short' }) + ' ' + fmt(x.date, { day: 'numeric', month: 'numeric' }) + '</td><td>' + x.recs.map(function (r) { return r.in; }).join(', ') + '</td><td>' + x.recs.map(function (r) { return r.out || '?'; }).join(', ') + '</td>' + [x.brk || '', x.work ? hm(x.work) : '', x.over ? hm(x.over) : '', x.night ? hm(x.night) : '', x.credit ? hm(x.credit) : ''].map(function (v) { return '<td class="num">' + v + '</td>'; }).join('') + '<td>' + esc(dayAbsence(x)) + '</td><td>' + marks(x) + '</td></tr>'; }).join('') + '</tbody><tfoot><tr><td colspan="3">' + L.total + '</td>' + [t.brk, hm(t.work), hm(t.over), hm(t.night), hm(t.credit)].map(function (v) { return '<td class="num">' + v + '</td>'; }).join('') + '<td colspan="2"></td></tr></tfoot></table><footer><span>' + L.signE + '</span><span>' + L.signC + '</span></footer><p class="made">' + f(L.made, { t: fmt(d.made.slice(0, 10)) + d.made.slice(10) }) + '</p></article>';
      });
    });
    box.innerHTML = h; window.print();
  }
  async function output(kind) {
    X.from = val('x-from'); X.to = val('x-to'); X.who = val('x-who');
    var d = await api('export', { from: X.from, to: X.to, email: X.who }), name = 'prihod-' + (d.from.slice(0, 7) === d.to.slice(0, 7) && d.from.slice(8) === '01' && d.to === Core.monthEnd(d.to.slice(0, 7)) ? d.from.slice(0, 7) : d.from + '-' + d.to) + (X.who && d.people[0] ? '-' + slug(d.people[0].name) : '');
    if (kind === 'print') return printRecords(d);
    var s = sheets(d); if (kind === 'xlsx') save(Xlsx.blob(s), name + '.xlsx'); else csv(s[0], name);
  }
  // A person's own month: same daily table, without the HR sheets.
  function ownData() { var m = V.month, run = 0, n = now(); return { company: D.set.company, made: n.date + ' ' + n.time, leaves: [], log: [], people: [{ name: m.emp.name, email: m.emp.email, days: m.days.filter(function (x) { run += x.open ? 0 : x.work + (x.expected ? x.credit : 0) - x.expected; x.running = run; return (x.workday && x.date <= n.date) || x.recs.length || x.leave.length || x.holiday; }), sum: m.sum, hours: 0 }] }; }

  // ---------- sign-in ----------
  function login(email) {
    $('#demo').hidden = true; document.documentElement.lang = lang;
    root.innerHTML = '<main class="login"><h1>' + L.in + '</h1>' + (email ? '<form id="fcode"><p>' + f(L.codeTxt, { e: esc(email) }) + '</p><label>' + L.code + '<input id="lcode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label><button class="btn">' + L.signIn + '</button><button type="button" class="link" data-relogin>' + L.other + '</button></form>' : '<div id="gsi"></div><form id="fmail"><p>' + L.loginTxt + '</p><label>' + L.email + '<input id="lmail" type="email" autocomplete="email" required></label><button class="btn">' + L.getCode + '</button></form><div class="row"><button class="link" data-lang="sl">Slovenščina</button><button class="link" data-lang="en">English</button></div>') + '</main>';
    if (email) { $('#lcode').focus(); $('#fcode').onsubmit = function (e) { e.preventDefault(); go(async function () { await enter(await api('codeLogin', { email: email, code: val('lcode') })); }); }; }
    else { $('#fmail').onsubmit = function (e) { e.preventDefault(); var m = val('lmail').trim(); go(async function () { await api('code', { email: m }); login(m); }); }; google(); }
  }
  async function enter(r) { setToken(r.token); await boot(); show('today'); }
  async function google() {
    try { cfg = cfg.vapid ? cfg : await api('config'); } catch (e) { return; }
    if (!cfg.clientId || !$('#gsi')) return;
    function draw() { if (!$('#gsi')) return; google_().initialize({ client_id: cfg.clientId, callback: function (r) { go(async function () { await enter(await api('google', { credential: r.credential })); }); } }); google_().renderButton($('#gsi'), { theme: 'filled_white', size: 'large', width: 300, locale: lang }); }
    function google_() { return window.google.accounts.id; }
    if (window.google && window.google.accounts) return draw();
    var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = draw; document.head.appendChild(s);
  }

  // ---------- clicks ----------
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; var d = b.dataset; beep.c && beep.c.resume();
    if (!beep.c) try { beep.c = new (window.AudioContext || window.webkitAudioContext)(); } catch (x) {}
    if ('x' in d) return dlg.close();
    if (d.adj) { adj = Math.max(-D.set.adjMax, Math.min(+D.set.adjMax, adj + +d.adj)); return tickUi(); }
    if (d.mode) { mode = d.mode; return today(); }
    if (d.type) { F.type = d.type; return leave(); }
    if (d.fm) { F.ym = nextMonth(F.ym, +d.fm); return leave(); }
    if (d.day) { if (!F.from || F.to) { F.from = d.day; F.to = ''; } else if (d.day < F.from) F.from = d.day; else F.to = d.day; leave(); var again = $('[data-day="' + d.day + '"]'); return again && again.focus({ preventScroll: true }); }
    if (d.own) { if (d.own === 'print') return printRecords(ownData()); return save(Xlsx.blob([sheets(ownData()).filter(function (s) { return s.name === L.xSheets.days; })[0]]), 'prihod-' + V.month.ym + '-' + slug(V.month.emp.name) + '.xlsx'); }
    if (d.preset) { X.who = val('x-who'); preset(d.preset); return go(hr); }
    if ('toexport' in d) { tab = 'export'; X.p = ''; X.from = ym + '-01'; X.to = Core.monthEnd(ym); return go(hr); }
    if ('relogin' in d) return login();
    if (d.lang) { lang = d.lang; L = I18N[lang]; put('prihod.lang', lang); if (!D) return login(); return go(async function () { D.prefs = (await api('prefsSave', { lang: lang })).prefs; show(); }); }
    if ('rec' in d) return recDialog(d.rec, d.d);
    if ('emp' in d) return empDialog(d.emp);
    if (d.pay) return payDialog(d.pay);
    if (d.payout) return payoutDialog(d.payout);
    if (d.unpay) { dlg.close(); return ask(L.remove, field(L.reasonNeed, 'd-why', { attr: ' maxlength="300"' }), L.remove, async function () { await api('payoutVoid', { id: d.unpay, reason: val('d-why') }); await hr(); }); }
    if (d.no) return ask(L.reject, field(L.reasonNeed, 'd-why', { attr: ' maxlength="300"' }), L.reject, async function () { V.team = await api('leaveDecide', { id: d.no, ok: false, reason: val('d-why') }); await boot(); team(); });
    if (d.hrcancel) return ask(L.cancelLeave, field(L.reason, 'd-why', { req: false }), L.remove, async function () { await api('leaveCancel', { id: d.hrcancel, reason: val('d-why') }); await person(V.who); });
    if (d.endleave) return ask(L.endLeave, field(L.to, 'd-to', { type: 'date', value: d.d }) + field(L.reasonNeed, 'd-why'), L.save, async function () { await api('leaveEdit', { id: d.endleave, to: val('d-to'), reason: val('d-why') }); await person(V.who); });
    if ('addleave' in d) return ask(L.addLeave + ', ' + esc(V.month.emp.name), '<label>' + L.absence + '<select id="d-type">' + Object.keys(Core.TYPES).map(function (k) { return '<option value="' + k + '">' + L.types[k] + '</option>'; }).join('') + '</select></label><div class="grid">' + field(lang === 'sl' ? 'Od' : 'From', 'd-from', { type: 'date', value: D.now.date }) + field(L.to, 'd-to', { type: 'date', value: D.now.date }) + '</div>' + field(L.note, 'd-note', { req: false }), L.save, async function () { await api('leaveCreate', { email: V.month.emp.email, type: val('d-type'), from: val('d-from'), to: val('d-to'), note: val('d-note') }); await person(V.who); });
    go(async function () {
      if (d.clock) {
        var t = Core.hhmm(Core.mins(now().time) + adj); b.disabled = true;
        try { took(await api('clock', { op: d.clock, adj: d.clock === 'in' || d.clock === 'out' ? adj : 0, mode: mode })); } catch (x) { if (x.code !== 'LOGIN' && x.code !== 'NO_ACCESS') { try { await boot(); } catch (y) {} today(); } throw x; }
        if (d.clock === 'in' || d.clock === 'out') adj = 0;
        if (navigator.vibrate) navigator.vibrate(40); today(); var q = $('#punch'); q.classList.add('stamp'); q.focus({ preventScroll: true });
        toast(d.clock === 'in' ? f(L.tIn, { t: D.open ? D.open.in : t }) : d.clock === 'out' ? f(L.tOut, { t: t }) : d.clock === 'breakStart' ? L.tB : L.tBe);
      } else if (d.go) { V.who = ''; if (d.go !== view) ym = ''; if (d.go === 'today' || d.go === 'leave') await boot(); await show(d.go); }
      else if (d.tab) { tab = d.tab; await hr(); }
      else if (d.ym) { ym = nextMonth(ym, +d.ym); if (V.who) await person(V.who); else await show(); }
      else if (d.person) { await person(d.person); scrollTo(0, 0); }
      else if (d.ok) { V.team = await api('leaveDecide', { id: d.ok, ok: true }); await boot(); team(); toast(L.saved); }
      else if (d.cancel) { took(await api('leaveCancel', { id: d.cancel })); leave(); toast(L.st.cancelled); }
      else if (d.out) await output(d.out);
      else if (d.push) await push(d.push === 'on');
      else if ('logout' in d) { if ('serviceWorker' in navigator) { var r = await navigator.serviceWorker.getRegistration(), s = r && r.pushManager && await r.pushManager.getSubscription(); if (s) { await api('pushRemove', { endpoint: s.endpoint }).catch(function () {}); await s.unsubscribe(); } } setToken(''); D = null; login(); }
      else if (d.skip) { Demo.skip(+d.skip); await boot(); remind(); await show(); }
      else if ('reset' in d) { Demo.reset(); put('prihod.sent.' + D.me.email, ''); mode = ''; ym = ''; await boot(); await show('today'); }
    });
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'who') { Demo.who(t.value); mode = ''; adj = 0; ym = ''; F.from = F.to = ''; V.emps = null; go(async function () { await boot(); await show(view === 'leave' || view === 'month' ? null : 'today'); }); }
    if (t.id === 'part') { F.part = t.checked; leave(); }
  });
  document.addEventListener('input', function (e) { if (e.target.id === 'lnote') F.note = e.target.value; if (e.target.id === 't1' || e.target.id === 't2') F[e.target.id] = e.target.value; });
  document.addEventListener('submit', function (e) {
    var id = e.target.id; if (['fixOut', 'leaveForm', 'prefs', 'rules'].indexOf(id) < 0) return; e.preventDefault();
    go(async function () {
      if (id === 'fixOut') { took(await api('fixOut', { time: val('fixTime') })); today(); }
      if (id === 'leaveForm') { var part = F.part && Core.TYPES[F.type].partial && (!F.to || F.to === F.from); took(await api('leaveCreate', { type: F.type, from: F.from, to: F.to || F.from, t1: part ? F.t1 : '', t2: part ? F.t2 : '', note: F.note })); F.from = F.to = F.note = ''; F.part = false; leave(); }
      if (id === 'prefs') D.prefs = (await api('prefsSave', { arrive: val('p-arrive'), leave: val('p-leave'), alerts: [].map.call(document.querySelectorAll('.al:checked'), function (x) { return x.value; }).join(',') })).prefs;
      if (id === 'rules') { var p = {}; new FormData(e.target).forEach(function (v, k) { p[k] = v; }); took(await api('settingsSave', p)); await hr(); }
      toast(L.saved);
    });
  });

  // ---------- start ----------
  setInterval(function () { tickUi(); remind(); }, 10000);
  document.addEventListener('visibilitychange', function () { if (document.hidden || !D || busy || dlg.open) return; go(async function () { await boot(); if (view === 'today') today(); }); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  if (isDemo) Demo.start();
  if (!isDemo && !token) login();
  else go(async function () { try { await boot(); } catch (e) { if (D || !token) throw e; root.innerHTML = '<div class="page"><p>' + (L.err[e.code] || L.err.SERVER) + '</p><div><button class="btn" onclick="location.reload()">' + (lang === 'sl' ? 'Poskusi znova' : 'Try again') + '</button></div></div>'; throw e; } await show(); remind(); });
})();
