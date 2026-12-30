/* Demo: the real rules (core.js) on made-up people, kept in this browser only. */
var Demo = (function () {
  var KEY = 'prihod.demo.3', st;
  function real() { return new Date(Date.now() + st.shift * 6e4); }
  function now() { var s = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Ljubljana', dateStyle: 'short', timeStyle: 'short' }).format(real()); return { date: s.slice(0, 10), time: s.slice(11, 16) }; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
  function seed() {
    st = { shift: 0, who: 'ana@demo.si', data: {} };
    var n = now(), y = n.date.slice(0, 4), id = 0, start = Core.addDays(n.date.slice(0, 8) + '01', -1).slice(0, 8) + '01', r = 7;
    function rnd(k) { r = (r * 16807) % 2147483647; return r % k; }
    function e(m, name, x) { return Object.assign({ email: m + '@demo.si', name: name, role: 'employee', manager: 'marko@demo.si', hours: '8', vacDays: '24', carry: '3', carryYear: y, auto: 'no', autoSince: '', from: '2024-01-01', active: 'yes' }, x); }
    var E = st.data.employees = [e('ana', 'Ana Kovač'), e('marko', 'Marko Zupan', { manager: 'petra@demo.si', vacDays: '28', carry: '5' }), e('petra', 'Petra Novak', { role: 'hr', manager: 'igor@demo.si' }), e('igor', 'Igor Hribar', { manager: '', vacDays: '30', auto: 'yes', autoSince: '2024-01-01' }), e('luka', 'Luka Golob'), e('nina', 'Nina Krajnc', { hours: '6', vacDays: '22' }), e('tilen', 'Tilen Vidmar'), e('sara', 'Sara Bizjak', { vacDays: '26' })];
    function work(from, k) { for (var d = from; ; d = Core.addDays(d, 1)) if (Core.isWorkday(d) && !--k) return d; }
    var t = n.date;
    function back(k) { for (var d = Core.addDays(t, -1); ; d = Core.addDays(d, -1)) if (Core.isWorkday(d) && !--k) return d; }
    function lv(m, type, from, to, status, x) { var p = E.filter(function (q) { return q.email === m + '@demo.si'; })[0]; return Object.assign({ id: 'l' + ++id, email: p.email, name: p.name, type: type, from: from, to: to, t1: '', t2: '', days: String(Core.workdays(from, to)), note: '', status: status, managerBy: '', managerAt: '', hrBy: '', hrAt: '', reason: '', created: from + ' 08:00' }, x); }
    var w3 = work(start, 3), w6 = work(start, 6), f = work(Core.addDays(t, 6), 1), g = work(Core.addDays(t, 14), 1);
    st.data.leaves = [lv('ana', 'vacation', w3, Core.addDays(w3, 1), 'ok'), lv('luka', 'sick', w6, Core.addDays(w6, 2), 'ok'), lv('sara', 'vacation', Core.addDays(t, -1), Core.addDays(t, 3), 'ok'),
      lv('tilen', 'wfh', t, t, 'ok'), lv('luka', 'vacation', f, Core.addDays(f, 4), 'manager', { note: 'Smučanje' }), lv('nina', 'trip', g, Core.addDays(g, 1), 'hr', { managerBy: 'marko@demo.si', note: 'Sejem' }), lv('ana', 'wfh', g, g, 'manager')];
    var recs = {};
    function rec(p, d, a, b, br, src) { var k = 'records:' + d.slice(0, 4); (st.data[k] = st.data[k] || []).push({ id: 'r' + ++id, date: d, name: p.name, email: p.email, in: a, out: b, breaks: br, mode: 'office', source: src || 'user', inReal: a, outReal: b, note: '', status: 'ok', updated: '' }); }
    for (var d = start; d < t; d = Core.addDays(d, 1)) if (Core.isWorkday(d)) E.forEach(function (p) {
      if (st.data.leaves.some(function (l) { return l.email === p.email && l.status === 'ok' && l.from <= d && l.to >= d; })) return;
      if (p.auto === 'yes') return rec(p, d, '08:00', '16:00', '', 'auto');
      if (p.email === 'tilen@demo.si' && d === back(3)) return;
      var a = 455 + rnd(50), b = a + p.hours * 60 - 5 + rnd(35), c = 690 + rnd(60), len = d === back(4) && p.email === 'luka@demo.si' ? 58 : 22 + rnd(14);
      rec(p, d, Core.hhmm(a), Core.hhmm(b), Core.hhmm(c) + '-' + Core.hhmm(c + len));
    });
    var m = Core.mins(n.time);
    if (Core.isWorkday(t)) [['marko', 470], ['petra', 482], ['tilen', 491], ['nina', 505]].forEach(function (x, i) { if (m > x[1] + 5 && m < 960) rec(E.filter(function (q) { return q.email === x[0] + '@demo.si'; })[0], t, Core.hhmm(x[1]), '', i === 3 && m > 540 ? Core.hhmm(m - 9) + '-' : ''); });
    st.data.prefs = E.map(function (p) { return { email: p.email, lang: 'sl', arrive: '08:00', leave: '16:00', alerts: '8' }; });
    // made-up but realistic pay: gross, seniority %, km one way, bus ticket, children
    var P = { ana: [2350, 3, 14, 0, 1], marko: [3400, 6, 22, 0, 2], petra: [2700, 5, 6, 0, 0], igor: [4800, 9, 31, 0, 2], luka: [1950, 1, 0, 45, 0], nina: [1650, 2.5, 9, 0, 1], tilen: [2150, 2, 18, 0, 0], sara: [2500, 4, 47, 0, 3] }, last = Core.addDays(t.slice(0, 8) + '01', -1).slice(0, 7), cur = t.slice(0, 7);
    st.data.pay = E.map(function (p) { var q = P[p.email.split('@')[0]]; return { id: p.email + '|' + last, email: p.email, name: p.name, from: last, gross: '' + q[0], senior: '' + q[1], km: '' + q[2], ticket: '' + q[3], meal: '7.96', kids: '' + q[4], relief: '0', main: 'yes', fixed: { 'marko@demo.si': '6000', 'igor@demo.si': '8200' }[p.email] || '0', costs: p.email === 'marko@demo.si' ? '380' : '0' }; });
    st.data.payouts = [['igor', last + '-02', 'opening', 500, 'Dolg pred uvedbo aplikacije'], ['igor', cur + '-01', 'paid', 1200, 'Račun 11/2026']].filter(function (q) { return q[1] <= t; }).map(function (q, i) { var p = E.filter(function (z) { return z.email === q[0] + '@demo.si'; })[0]; return { id: 'o' + i, date: q[1], email: p.email, name: p.name, kind: q[2], amount: '' + q[3], note: q[4], status: 'ok', by: 'petra@demo.si' }; });
    st.data.payMonth = [['ana', last, 150, 0, 0, 0, 'Uspešen projekt'], ['tilen', last, 0, 6, 0, 0, ''], ['marko', last, 300, 0, 86, 0, 'Vodenje ekipe, službena pot'], ['ana', cur, 100, 4, 0, 0, 'Uvajanje sodelavca'], ['sara', cur, 250, 0, 0, 0, 'Nov kupec'], ['luka', cur, 0, 0, 0, 40, 'Posojilo'], ['nina', cur, 120, 0, 0, 0, '']].map(function (q) { var p = E.filter(function (z) { return z.email === q[0] + '@demo.si'; })[0]; return { id: p.email + '|' + q[1], email: p.email, name: p.name, ym: q[1], reward: '' + q[2], overtime: '' + q[3], refund: '' + q[4], deduct: '' + q[5], note: q[6], expense: '0' }; });
    save();
  }
  function load() { try { st = JSON.parse(localStorage.getItem(KEY)); } catch (e) {} if (!st || !st.data || !st.data.employees) seed(); }
  function app() { return Core.app({ store: MemStore(st.data), now: now, uuid: function () { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }, mail: function () {}, push: function () {} }); }
  return {
    start: load, reset: seed, now: now,
    who: function (w) { if (w) { st.who = w; save(); } return st.who; },
    people: function () { return st.data.employees.slice(0, 4); },
    skip: function (m) { st.shift += m; app().tick(); save(); },
    call: function (a, p) { app().tick(); var r = app().handle(st.who, a, p); save(); return JSON.parse(JSON.stringify(r)); }
  };
})();
