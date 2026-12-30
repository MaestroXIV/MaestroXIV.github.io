// Zgrajeno z build.sh iz core.js, vapid.js in Code.js. Ne urejaj tukaj.
/* Prihod: all the rules of the app, in one file with no dependencies.
   The same file runs in Google Apps Script (real use), in the browser (demo) and in Node (tests).
   Times are local 'HH:MM', dates 'YYYY-MM-DD', always Europe/Ljubljana, given by env.now(). */
var Core = (function () {
  'use strict';

  // Tab name and Slovenian column headers for every table. The first column is the row id.
  var TABLES = {
    employees: { tab: 'Zaposleni', cols: { email: 'E-pošta', name: 'Ime', role: 'Vloga', manager: 'Vodja (e-pošta)', hours: 'Ur na dan', vacDays: 'Dopust na leto', carry: 'Preneseni dopust', carryYear: 'Prenos velja za leto', auto: 'Samodejno 8-16', autoSince: 'Samodejno od', from: 'Zaposlen od', active: 'Aktiven' } },
    records: { tab: 'Ure', cols: { id: 'ID', date: 'Datum', name: 'Ime', email: 'E-pošta', in: 'Prihod', out: 'Odhod', breaks: 'Odmori', mode: 'Način dela', source: 'Vir', inReal: 'Prihod: čas klika', outReal: 'Odhod: čas klika', note: 'Opomba', status: 'Status', updated: 'Spremenjeno' } },
    leaves: { tab: 'Odsotnosti', cols: { id: 'ID', email: 'E-pošta', name: 'Ime', type: 'Vrsta', from: 'Od', to: 'Do', t1: 'Od ure', t2: 'Do ure', days: 'Delovnih dni', note: 'Opomba', status: 'Status', managerBy: 'Vodja odločil', managerAt: 'Vodja kdaj', hrBy: 'Kadrovska odločila', hrAt: 'Kadrovska kdaj', reason: 'Razlog', created: 'Oddano' } },
    log: { tab: 'Dnevnik sprememb', cols: { id: 'ID', at: 'Kdaj', by: 'Kdo', action: 'Dejanje', target: 'Zaposleni', before: 'Prej', after: 'Potem', reason: 'Razlog' } },
    pay: { tab: 'Plače', cols: { id: 'ID', email: 'E-pošta', name: 'Ime', from: 'Velja od meseca', gross: 'Bruto plača', senior: 'Dodatek na delovno dobo (%)', km: 'Km do dela (ena smer)', ticket: 'Mesečna vozovnica', meal: 'Malica na dan', kids: 'Otroci (olajšava)', relief: 'Druge olajšave na mesec', main: 'Glavni delodajalec', fixed: 'Fiksni dogovor na mesec', costs: 'Drugi stroški podjetja na mesec' }, added: ['fixed', 'costs'] },
    payouts: { tab: 'Izplačila po dogovoru', cols: { id: 'ID', date: 'Datum', email: 'E-pošta', name: 'Ime', kind: 'Vrsta', amount: 'Znesek', note: 'Opomba', status: 'Status', by: 'Vpisal' } },
    payMonth: { tab: 'Nagrade in povračila', cols: { id: 'ID', email: 'E-pošta', name: 'Ime', ym: 'Mesec', reward: 'Nagrada (bruto)', overtime: 'Odobrene nadure', refund: 'Druga povračila', deduct: 'Odtegljaji', note: 'Opomba', expense: 'Enkratni strošek podjetja' }, added: ['expense'] },
    settings: { tab: 'Nastavitve', cols: { key: 'Nastavitev', value: 'Vrednost' } },
    prefs: { tab: 'Opomniki', cols: { email: 'E-pošta', lang: 'Jezik', arrive: 'Opomnik prihod', leave: 'Opomnik odhod', alerts: 'Opozorila po urah' } },
    push: { tab: 'Naprave', cols: { id: 'ID', email: 'E-pošta', endpoint: 'Naslov naprave', created: 'Dodano' } },
    notices: { tab: 'Obvestila', cols: { id: 'ID', email: 'E-pošta', at: 'Kdaj', key: 'Ključ', title: 'Naslov', body: 'Besedilo' } }
  };

  var DEFAULTS = { company: 'Prihod', breakMin: '30', breakBuffer: '15', adjMax: '5', autoIn: '08:00', autoOut: '16:00', autoAfter: '17:00', carryExpiry: '06-30', overtimePct: '30', nightPct: '30', sundayPct: '50', holidayPct: '50', sickPct: '80', kmRate: '0.21', payNext: '1' };

  // approve: manager, then HR. credit: counts as paid hours although nothing is clocked.
  var TYPES = {
    vacation: { approve: true, credit: true },
    sick: { approve: false, credit: true },
    emergency: { approve: false, credit: true, partial: true },
    wfh: { approve: true, credit: false, work: true },
    trip: { approve: true, credit: true, work: true },
    unpaid: { approve: true, credit: false }
  };

  var MAX_SHIFT = 16 * 60;

  // ---------- small helpers ----------
  function fail(code, extra) { var e = new Error(code); e.code = code; e.extra = extra; throw e; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function mins(t) { return +t.slice(0, 2) * 60 + +t.slice(3, 5); }
  function hhmm(m) { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function utc(d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }
  function fromUtc(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(d, n) { return fromUtc(utc(d) + n * 864e5); }
  function dayDiff(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
  function weekday(d) { return new Date(utc(d)).getUTCDay(); } // 0 = Sunday
  function monthEnd(ym) { return fromUtc(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)); }
  function isDate(d) { return typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(utc(d)) && fromUtc(utc(d)) === d; }
  function isTime(t) { return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }
  function isMonth(m) { return typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m); }
  function text(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max || 300); }
  function mail(v) { return text(v, 120).toLowerCase(); }

  // ---------- Slovenian work-free days ----------
  function easter(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return y + '-' + pad(Math.floor(n / 31)) + '-' + pad(n % 31 + 1);
  }
  var FIXED = { '01-01': 'Novo leto', '01-02': 'Novo leto', '02-08': 'Prešernov dan', '04-27': 'Dan upora proti okupatorju', '05-01': 'Praznik dela', '05-02': 'Praznik dela', '06-25': 'Dan državnosti', '08-15': 'Marijino vnebovzetje', '10-31': 'Dan reformacije', '11-01': 'Dan spomina na mrtve', '12-25': 'Božič', '12-26': 'Dan samostojnosti in enotnosti' };
  function holiday(d) {
    if (FIXED[d.slice(5)]) return FIXED[d.slice(5)];
    var e = easter(+d.slice(0, 4));
    if (d === e) return 'Velika noč';
    if (d === addDays(e, 1)) return 'Velikonočni ponedeljek';
    if (d === addDays(e, 49)) return 'Binkošti';
    return '';
  }
  function isWorkday(d) { var w = weekday(d); return w !== 0 && w !== 6 && !holiday(d); }
  function workdays(from, to) { var n = 0; for (var d = from; d <= to; d = addDays(d, 1)) if (isWorkday(d)) n++; return n; }

  // ---------- working time ----------
  function parseBreaks(s) { return s ? s.split(';').map(function (x) { var p = x.split('-'); return { a: p[0], b: p[1] || '' }; }) : []; }
  function joinBreaks(l) { return l.map(function (b) { return b.a + '-' + b.b; }).join(';'); }
  function rel(rec, t) { var m = mins(t); return m < mins(rec.in) ? m + 1440 : m; } // minutes from midnight of the day of arrival
  function nowRel(rec, now) { return dayDiff(rec.date, now.date) * 1440 + mins(now.time); }
  function endRel(rec, now) { return rec.out ? rel(rec, rec.out) : Math.max(mins(rec.in), nowRel(rec, now)); }
  function isStale(rec, now) { return !rec.out && nowRel(rec, now) - mins(rec.in) > MAX_SHIFT; }

  function overlap(a, b, c, d) { return Math.max(0, Math.min(b, d) - Math.max(a, c)); }

  // Everything about one person on one day.
  function day(emp, date, recs, leaves, set, now) {
    var daily = Math.round(+emp.hours * 60), r = { date: date, holiday: holiday(date), workday: isWorkday(date), span: 0, brk: 0, work: 0, credit: 0, over: 0, night: 0, sunday: 0, holidayWork: 0, expected: 0, leave: [], recs: [], flags: [] };
    recs.forEach(function (x) {
      if (x.email !== emp.email || x.date !== date || x.status === 'void') return;
      r.recs.push(x);
      if (isStale(x, now)) { r.flags.push('noOut'); return; }
      var a = mins(x.in), b = endRel(x, now);
      r.span += b - a;
      if (!x.out) r.open = true;
      r.night += overlap(a, b, 0, 360) + overlap(a, b, 1380, 1800); // 23:00 to 06:00
      if (weekday(date) === 0) r.sunday += Math.min(b, 1440) - a;
      if (weekday(addDays(date, 1)) === 0) r.sunday += Math.max(0, b - 1440);
      if (r.holiday) r.holidayWork += Math.min(b, 1440) - a;
      if (holiday(addDays(date, 1))) r.holidayWork += Math.max(0, b - 1440);
      parseBreaks(x.breaks).forEach(function (k) { r.brk += (k.b ? rel(x, k.b) : Math.max(rel(x, k.a), b)) - rel(x, k.a); });
      if (x.source === 'auto') r.flags.push('auto');
      if (x.source === 'late') r.flags.push('late');
    });
    r.recs.sort(function (a, b) { return a.in < b.in ? -1 : 1; });
    var limit = +set.breakMin + +set.breakBuffer;
    if (r.brk > limit) r.flags.push('longBreak');
    r.work = Math.max(0, r.span - Math.max(0, r.brk - limit)); // the break is paid time; only what runs past the buffer is taken off
    leaves.forEach(function (l) {
      if (l.email !== emp.email || l.status !== 'ok' || l.from > date || l.to < date) return;
      var t = TYPES[l.type], c = 0;
      if (r.workday) {
        if (l.t1) c = Math.min(daily, mins(l.t2) - mins(l.t1));
        else if (l.type === 'trip' || (l.type === 'wfh' && emp.auto === 'yes')) c = Math.max(0, daily - r.work);
        else if (t.credit) c = daily;
        if (r.recs.length && !t.work && !l.t1) r.flags.push('workOnLeave');
      }
      r.credit += c;
      r.leave.push({ type: l.type, min: c, partial: !!l.t1, id: l.id });
    });
    var employed = !emp.from || date >= emp.from;
    var done = date < now.date || (date === now.date && r.recs.length > 0 && !r.open) || (date === now.date && r.leave.some(function (l) { return !l.partial && l.type !== 'wfh'; }));
    r.expected = r.workday && employed && done ? daily : 0;
    if (r.leave.some(function (l) { return l.type === 'unpaid'; })) r.expected = 0;
    r.over = r.workday ? Math.max(0, r.work - daily) : r.work;
    if (r.workday && employed && date < now.date && !r.recs.length && !r.leave.some(function (l) { return l.min || l.type === 'unpaid'; })) r.flags.push('missing');
    return r;
  }

  function month(emp, ym, recs, leaves, set, now) { return period(emp, ym + '-01', monthEnd(ym), recs, leaves, set, now); }
  function dayBalance(x) { return x.open ? 0 : x.work + (x.expected ? x.credit : 0) - x.expected; }
  function period(emp, from, to, recs, leaves, set, now) {
    recs = recs.filter(function (r) { return r.email === emp.email && r.date >= from && r.date <= to; });
    leaves = leaves.filter(function (l) { return l.email === emp.email && l.from <= to && l.to >= from; });
    var out = { days: [], sum: { workdays: 0, worked: 0, work: 0, regular: 0, over: 0, night: 0, sunday: 0, holidayWork: 0, brk: 0, credit: 0, expected: 0, paidHolidays: 0, balance: 0, flags: 0, leave: {} } }, s = out.sum;
    Object.keys(TYPES).forEach(function (t) { s.leave[t] = { days: 0, min: 0 }; });
    for (var d = from; d <= to; d = addDays(d, 1)) {
      var x = day(emp, d, recs, leaves, set, now);
      out.days.push(x);
      if (x.workday) s.workdays++;
      if (x.recs.length) s.worked++;
      if (x.holiday && weekday(d) % 6 && (!emp.from || d >= emp.from)) s.paidHolidays++;
      ['work', 'over', 'night', 'sunday', 'holidayWork', 'brk', 'credit', 'expected'].forEach(function (k) { s[k] += k === 'credit' && !x.expected ? 0 : x[k]; });
      s.flags += x.flags.filter(function (f) { return f !== 'auto'; }).length;
      x.leave.forEach(function (l) { if (x.workday) { s.leave[l.type].days += l.partial ? 0 : 1; s.leave[l.type].min += l.min; } });
    }
    s.regular = s.work - s.over;
    // An open day has hours but no target yet, so it stays out of the balance.
    s.balance = out.days.reduce(function (n, x) { return n + dayBalance(x); }, 0);
    return out;
  }

  // ---------- vacation ----------
  function countDays(leaves, email, from, to, statuses) {
    return leaves.reduce(function (n, l) {
      if (l.email !== email || l.type !== 'vacation' || statuses.indexOf(l.status) < 0) return n;
      var a = l.from > from ? l.from : from, b = l.to < to ? l.to : to;
      return a <= b ? n + workdays(a, b) : n;
    }, 0);
  }
  function vacation(emp, leaves, set, year, today, extra) {
    var y = +year, days = +emp.vacDays || 0, carry = 0, base = +emp.carryYear || y;
    if (y === base) carry = +emp.carry || 0;
    else if (y > base) carry = Math.max(0, vacation(emp, leaves, set, y - 1, (y - 1) + '-12-31').left);
    var exp = y + '-' + (set.carryExpiry || '12-31'), all = extra ? leaves.concat([extra]) : leaves;
    function used(st) { return [countDays(all, emp.email, y + '-01-01', exp, st), countDays(all, emp.email, addDays(exp, 1), y + '-12-31', st)]; }
    var u = used(['ok']), p = used(['ok', 'manager', 'hr']);
    function left(x) {
      var early = days + carry - x[0] - x[1], late = days - Math.max(0, x[0] - carry) - x[1];
      return { now: today > exp ? late : early, min: Math.min(early, late) };
    }
    return { year: y, days: days, carry: carry, carryLeft: today > exp ? 0 : Math.max(0, carry - u[0]), expires: exp, used: u[0] + u[1], pending: p[0] + p[1] - u[0] - u[1], left: left(u).now, over: left(p).min < 0 };
  }

  // ---------- pay ----------
  // Yearly figures by the year of payment. Sources are listed in README. Unknown years use the latest known one.
  var TAX = {
    2026: { steps: [[0, 0, .16], [810.12, 129.62, .26], [2382.70, 538.49, .33], [4765.41, 1324.78, .39], [6862.19, 2142.50, .5]], relief: 462.66, extraTo: 1480.51, extra: 1736.03, kids: [249.65, 271.40, 452.67, 633.94, 815.21], kidStep: 181.27 },
    2027: { steps: [[0, 0, .16], [860.55, 137.69, .26], [2531.03, 572.01, .33], [5062.05, 1407.25, .39], [7289.36, 2275.90, .5]], relief: 491.46, extraTo: 1572.68, extra: 1844.10, kids: [265.19, 288.29, 480.85, 673.40, 865.96], kidStep: 192.56 }
  };
  var EMP_RATE = .231, CO_RATE = .171, LOW_EMP = .0024, MEAL_FREE = 7.96, KM_FREE = .21, COMMUTE_FREE = 140;
  function cents(x) { return Math.round((x + (x < 0 ? -1e-7 : 1e-7)) * 100) / 100; }
  function healthFee(ym) { return ym < '2026-03' ? 37.17 : 39.36; } // fixed monthly health contribution, by month of work
  function lowBase(ym) { return ym < '2026-02' ? 1436.95 : 1521.62; } // lowest base for contributions, by month of payment (one month later)
  function shift(ym, n) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7); }
  function nr(v) { return +String(v == null || v === '' ? 0 : v).replace(',', '.'); }
  // rows of the month come from period(); p is the pay row valid that month; x holds the one-time items of that month.
  function pay(emp, p, x, m, ym, set) {
    x = x || {};
    var paid = nr(set.payNext) ? shift(ym, 1) : ym, T = TAX[paid.slice(0, 4)] || TAX[Object.keys(TAX).pop()], s = m.sum, r = { ym: ym, paid: paid }, all = 0, employed = 0, office = 0, meals = 0, unpaid = 0;
    m.days.forEach(function (d) {
      var wd = weekday(d.date) % 6 > 0;
      if (wd) { all++; if (!emp.from || d.date >= emp.from) employed++; }
      if (d.workday && d.leave.some(function (l) { return l.type === 'unpaid'; })) unpaid++;
      if (d.recs.some(function (q) { return q.mode === 'office'; })) office++;
      if (d.work >= 240) meals++;
    });
    var gross = nr(p.gross) * (1 + nr(p.senior) / 100), hour = all ? gross / (all * nr(emp.hours)) : 0, part = all ? employed / all : 0;
    function pct(k) { return nr(set[k]) / 100; }
    r.base = cents(nr(p.gross) * part); r.senior = cents(gross * part) - r.base;
    r.unpaid = -cents(hour * unpaid * nr(emp.hours));
    r.sick = -cents(hour * s.leave.sick.min / 60 * (1 - pct('sickPct')));
    r.overtime = cents(hour * nr(x.overtime) * (1 + pct('overtimePct')));
    r.extras = cents(hour * (s.night * pct('nightPct') + s.sunday * pct('sundayPct') + s.holidayWork * pct('holidayPct')) / 60);
    r.reward = cents(nr(x.reward));
    // travel and meals: free of tax up to the limits, the rest counts as pay
    var km = nr(p.km), way = 2 * km * office, travel = cents(way * nr(set.kmRate) + (office ? nr(p.ticket) : 0)), free = office && km >= 1 ? Math.max(COMMUTE_FREE, cents(way * KM_FREE)) : office && nr(p.ticket) ? COMMUTE_FREE : 0;
    r.officeDays = office; r.mealDays = meals; r.travel = Math.min(travel, free);
    var meal = cents(nr(p.meal) * meals); r.meal = Math.min(meal, cents(MEAL_FREE * meals));
    r.excess = cents(travel - r.travel + meal - r.meal);
    r.gross = cents(r.base + r.senior + r.unpaid + r.sick + r.overtime + r.extras + r.reward + r.excess);
    var main = p.main !== 'no', low = main && r.gross > 0 ? Math.max(0, cents(lowBase(ym) * part * (all ? 1 - unpaid / all : 0) * Math.min(1, nr(emp.hours) / 8) - r.gross)) : 0;
    r.contrib = cents(r.gross * EMP_RATE + low * LOW_EMP);
    r.health = main && r.gross > 0 ? healthFee(ym) : 0;
    var relief = main ? T.relief + (r.gross <= T.extraTo ? Math.max(0, T.extra - 1.17259 * r.gross) : 0) + nr(p.relief) : 0;
    if (main) for (var i = 0; i < nr(p.kids); i++) relief += i < 5 ? T.kids[i] : T.kids[4] + (i - 4) * T.kidStep;
    r.taxBase = Math.max(0, cents(r.gross - r.contrib - r.health - relief));
    var step = T.steps.filter(function (q) { return r.taxBase >= q[0]; }).pop();
    r.tax = main ? cents(step[1] + (r.taxBase - step[0]) * step[2]) : cents(r.taxBase * .25);
    r.net = cents(r.gross - r.contrib - r.health - r.tax);
    r.refund = cents(nr(x.refund)); r.deduct = cents(nr(x.deduct));
    r.payout = cents(r.net + r.travel + r.meal + r.refund - r.deduct);
    r.company = cents(r.gross * CO_RATE + low * (EMP_RATE + CO_RATE - LOW_EMP));
    r.cost = cents(r.gross + r.company + r.travel + r.meal + r.refund);
    r.senior = cents(r.senior);
    return r;
  }

  // ---------- reminders ----------
  // Returns the reminders due now for one person. Each is due for 30 minutes and sent once, by key.
  function due(emp, prefs, recs, leaves, set, now) {
    var res = [], t = mins(now.time), d = day(emp, now.date, recs, leaves, set, now);
    var open = recs.filter(function (r) { return r.email === emp.email && r.status !== 'void' && !r.out && !isStale(r, now); })[0];
    function hit(at) { var x = t - mins(at); return x >= 0 && x < 30; }
    if (prefs.arrive && isWorkday(now.date) && !d.recs.length && !open && !d.leave.some(function (l) { return !l.partial && l.type !== 'wfh'; }) && hit(prefs.arrive)) res.push({ key: 'arrive:' + now.date, msg: 'arrive' });
    if (prefs.leave && open && hit(prefs.leave)) res.push({ key: 'leave:' + now.date, msg: 'leave' });
    if (open) {
      var w = open.date === now.date ? d.work : day(emp, open.date, recs, leaves, set, now).work;
      (prefs.alerts || '').split(',').forEach(function (h) { if (h && w >= h * 60 && w < h * 60 + 30) res.push({ key: 'h' + h + ':' + open.date, msg: 'hours', h: h }); });
    }
    return res;
  }

  var TXT = {
    sl: {
      types: { vacation: 'dopust', sick: 'bolniška', emergency: 'izredna odsotnost', wfh: 'delo od doma', trip: 'službena pot', unpaid: 'neplačan dopust' },
      arrive: ['Ne pozabi na Prihod', 'Danes še nimaš zabeleženega prihoda.'], leave: ['Čas za Odhod', 'Ko končaš, zabeleži odhod.'],
      hours: ['{h} ur dela', 'Danes delaš že {h} ur.'],
      request: ['Nova prošnja: {type}', '{name} prosi za: {type}, {range}. Čaka na tvojo odobritev.'],
      recorded: ['{name}: {type}', '{name} je zabeležil/a: {type}, {range}.'],
      approved: ['Odobreno: {type}', '{type}, {range}: odobreno.'], rejected: ['Zavrnjeno: {type}', '{type}, {range}: zavrnjeno. {reason}'],
      cancelled: ['Preklicano: {type}', '{name}: {type}, {range}, je preklicano.'], open: 'Odpri aplikacijo'
    },
    en: {
      types: { vacation: 'vacation', sick: 'sick leave', emergency: 'emergency leave', wfh: 'working from home', trip: 'work trip', unpaid: 'unpaid leave' },
      arrive: ["Don't forget to clock in", 'You have no arrival recorded today.'], leave: ['Time to clock out', 'Clock out when you finish.'],
      hours: ['{h} hours worked', 'You have worked {h} hours today.'],
      request: ['New request: {type}', '{name} asks for {type}, {range}. It is waiting for your approval.'],
      recorded: ['{name}: {type}', '{name} recorded {type}, {range}.'],
      approved: ['Approved: {type}', '{type}, {range}: approved.'], rejected: ['Rejected: {type}', '{type}, {range}: rejected. {reason}'],
      cancelled: ['Cancelled: {type}', '{name}: {type}, {range}, was cancelled.'], open: 'Open the app'
    }
  };
  function message(lang, key, v) {
    var L = TXT[lang] || TXT.sl;
    return L[key].map(function (s) { return s.replace(/\{(\w+)\}/g, function (_, k) { return k === 'type' ? L.types[v.type] : (v[k] == null ? '' : v[k]); }).trim(); }).map(function (s) { return s.charAt(0).toUpperCase() + s.slice(1); });
  }
  function slDate(d) { return +d.slice(8) + '. ' + +d.slice(5, 7) + '. ' + d.slice(0, 4); }
  function range(l) { return (l.from === l.to ? slDate(l.from) : slDate(l.from) + ' - ' + slDate(l.to)) + (l.t1 ? ', ' + l.t1 + '-' + l.t2 : ''); }

  // ---------- requests from the app ----------
  function app(env) {
    var S = env.store;
    function settings() { var o = {}; Object.keys(DEFAULTS).forEach(function (k) { o[k] = DEFAULTS[k]; }); S.all('settings').forEach(function (r) { if (r.key in DEFAULTS && r.value !== '') o[r.key] = r.value; }); return o; }
    function emps() { return S.all('employees'); }
    function emp(email) { return emps().filter(function (e) { return e.email === email; })[0]; }
    function active(e) { return !!e && e.active === 'yes'; }
    function prefsOf(email) { return S.all('prefs').filter(function (p) { return p.email === email; })[0] || { email: email, lang: 'sl', arrive: '', leave: '', alerts: '8' }; }
    function recsOf(d) { return S.all('records:' + d.slice(0, 4)); }
    function stamp() { var n = env.now(); return n.date + ' ' + n.time; }
    function log(by, action, target, before, after, reason) { S.insert('log', { id: env.uuid(), at: stamp(), by: by, action: action, target: target, before: before || '', after: after || '', reason: reason || '' }); }
    function notify(email, key, v, dedupe, quiet) {
      var m = message(prefsOf(email).lang, key, v || {});
      S.insert('notices', { id: env.uuid(), email: email, at: stamp(), key: dedupe || '', title: m[0], body: m[1] });
      env.push(email);
      if (!quiet) env.mail(email, m[0], m[1]);
    }
    function hrs() { return emps().filter(function (e) { return active(e) && e.role === 'hr'; }); }
    function canSee(me, email) { var e = emp(email); return !!e && (me.email === email || me.role === 'hr' || e.manager === me.email); }
    function canFix(me, email) { return me.role === 'hr' || (me.email !== email && canSee(me, email)); }
    function openRec(email, now) {
      var l = recsOf(now.date), prev = addDays(now.date, -31);
      if (prev.slice(0, 4) !== now.date.slice(0, 4)) l = recsOf(prev).concat(l);
      return l.filter(function (r) { return r.email === email && r.status !== 'void' && !r.out; })[0];
    }
    function recText(r) { return r ? r.date + ' ' + r.in + '-' + r.out + (r.breaks ? ' (' + r.breaks + ')' : '') : ''; }
    function team(me) { return emps().filter(function (e) { return active(e) && (me.role === 'hr' || e.manager === me.email); }); }
    function isManager(me) { return me.role === 'hr' || emps().some(function (e) { return e.manager === me.email && active(e); }); }
    // Whose turn is it? Nobody decides on their own request, unless they are the only HR person.
    function mayDecide(me, l) {
      if (l.status !== 'manager' && l.status !== 'hr') return false;
      var e = emp(l.email); if (!e) return false;
      if (l.email === me.email) return l.status === 'hr' && me.role === 'hr' && hrs().length === 1;
      return me.role === 'hr' || (l.status === 'manager' && e.manager === me.email);
    }

    function payRow(rows, email, ym) { return rows.filter(function (r) { return r.email === email && r.from <= ym; }).sort(function (a, b) { return a.from < b.from ? -1 : 1; }).pop() || null; }
    // Fixed arrangement: the agreed monthly amount, minus everything the company spends on the person that month
    // (payroll cost and other costs), is the amount due. It is paid separately. The balance is all that was due minus all that was paid.
    var dues = {};
    function due1(e, ym) {
      var k = e.email + '|' + ym; if (dues[k]) return dues[k];
      var p = payRow(S.all('pay'), e.email, ym), x = S.all('payMonth').filter(function (r) { return r.id === k; })[0], end = monthEnd(ym), o = { fixed: 0, cost: 0, costs: 0, due: 0 };
      if (p && nr(p.fixed) > 0 && (!e.from || e.from <= end)) {
        var set = settings(), r = pay(e, p, x, month(e, ym, recsOf(ym), S.all('leaves'), set, env.now()), ym, set);
        o.fixed = nr(p.fixed); o.cost = r.cost; o.costs = cents(nr(p.costs) + nr(x && x.expense)); o.due = cents(o.fixed - o.cost - o.costs);
      }
      return dues[k] = o;
    }
    function arrangement(e, ym) {
      var from = S.all('pay').filter(function (r) { return r.email === e.email && nr(r.fixed) > 0; }).map(function (r) { return r.from; }).sort()[0], outs = S.all('payouts').filter(function (o) { return o.email === e.email && o.status !== 'void'; }), now = env.now().date.slice(0, 7), last = ym < now ? ym : now;
      if ((!from || from > ym) && !outs.some(function (o) { return o.date.slice(0, 7) <= ym; })) return null;
      var bal = 0, paid = 0, opening = 0, d = ym <= now ? due1(e, ym) : { fixed: 0, cost: 0, costs: 0, due: 0 };
      if (from) for (var q = from; q <= last; q = shift(q, 1)) bal += due1(e, q).due;
      outs.forEach(function (o) { var m = o.date.slice(0, 7), v = nr(o.amount); if (m > ym) return; if (o.kind === 'opening') { bal += v; if (m === ym) opening += v; } else { bal -= v; if (m === ym) paid += v; } });
      return { fixed: d.fixed, cost: d.cost, costs: d.costs, due: d.due, opening: cents(opening), paid: cents(paid), balance: cents(bal) };
    }

    // Pay of everybody for one whole month. Nothing is stored: it follows the records, so a corrected entry corrects the pay.
    function payroll(ym, one) {
      var recs = recsOf(ym), leaves = S.all('leaves'), set = settings(), now = env.now(), rows = S.all('pay'), extra = S.all('payMonth'), end = monthEnd(ym);
      return emps().filter(function (e) { return one ? e.email === one : (active(e) && (!e.from || e.from <= end)) || recs.some(function (r) { return r.email === e.email && r.date.slice(0, 7) === ym && r.status !== 'void'; }) || (arrangement(e, ym) || { balance: 0 }).balance !== 0; }).map(function (e) {
        var p = payRow(rows, e.email, ym), x = extra.filter(function (r) { return r.id === e.email + '|' + ym; })[0] || null, m = month(e, ym, recs, leaves, set, now);
        return { email: e.email, name: e.name, ym: ym, setup: p, extra: x, over: m.sum.over, issues: m.sum.flags, arr: arrangement(e, ym), payouts: S.all('payouts').filter(function (o) { return o.email === e.email; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }), r: p ? pay(e, p, x, m, ym, set) : null };
      });
    }

    var act = {
      boot: function (me) {
        var now = env.now(), set = settings(), leaves = S.all('leaves'), recs = recsOf(now.date), o = openRec(me.email, now);
        return {
          now: now, me: me, set: set, prefs: prefsOf(me.email), manager: isManager(me),
          open: o || null, stale: !!o && isStale(o, now),
          recs: recs.filter(function (r) { return r.email === me.email && r.date === now.date && r.status !== 'void'; }),
          leaves: leaves.filter(function (l) { return l.email === me.email && l.to >= (now.date.slice(0, 4) - 1) + '-01-01'; }),
          vac: vacation(me, leaves, set, now.date.slice(0, 4), now.date),
          vacNext: vacation(me, leaves, set, +now.date.slice(0, 4) + 1, now.date),
          todo: leaves.filter(function (l) { return mayDecide(me, l) && (l.status === 'hr' || emp(l.email).manager === me.email); }).length
        };
      },

      clock: function (me, p) {
        var now = env.now(), set = settings(), adj = Math.round(+p.adj || 0), o = openRec(me.email, now);
        if (Math.abs(adj) > +set.adjMax) fail('ADJUST');
        var t = Math.min(1439, Math.max(0, mins(now.time) + adj));
        if (o && isStale(o, now)) fail('STALE');
        if (p.op === 'in') {
          if (o) fail('ALREADY_IN');
          var mode = p.mode === 'wfh' || p.mode === 'trip' ? p.mode : 'office';
          // never let the correction overlap an earlier entry of the same day
          recsOf(now.date).forEach(function (r) { if (r.email === me.email && r.date === now.date && r.status !== 'void' && r.out && r.out >= r.in) t = Math.max(t, Math.min(mins(r.out), mins(now.time))); });
          S.insert('records:' + now.date.slice(0, 4), { id: env.uuid(), date: now.date, name: me.name, email: me.email, in: hhmm(t), out: '', breaks: '', mode: mode, source: 'user', inReal: now.time, outReal: '', note: '', status: 'ok', updated: stamp() });
        } else {
          if (!o) fail('NOT_IN');
          var b = parseBreaks(o.breaks), last = b[b.length - 1], running = last && !last.b, patch = { updated: stamp() };
          if (p.op === 'breakStart') {
            if (running) fail('ON_BREAK');
            b.push({ a: nowRel(o, now) < mins(o.in) ? o.in : now.time, b: '' });
          } else if (p.op === 'breakEnd') {
            if (!running) fail('NOT_ON_BREAK');
            last.b = now.time;
          } else if (p.op === 'out') {
            var end = Math.max(dayDiff(o.date, now.date) * 1440 + t, mins(o.in));
            if (last) end = Math.max(end, rel(o, last.b || last.a));
            if (running) last.b = hhmm(end);
            patch.out = hhmm(end); patch.outReal = now.time;
          } else fail('BAD_REQUEST');
          patch.breaks = joinBreaks(b);
          S.update('records:' + o.date.slice(0, 4), o.id, patch);
        }
        return act.boot(me);
      },

      // The person forgot to clock out: they enter the time, the entry is marked and logged.
      fixOut: function (me, p) {
        var now = env.now(), o = openRec(me.email, now);
        if (!o || !isStale(o, now)) fail('NOT_IN');
        if (!isTime(p.time)) fail('BAD_TIME');
        var end = rel(o, p.time), b = parseBreaks(o.breaks), last = b[b.length - 1];
        if (end === mins(o.in) || end - mins(o.in) > MAX_SHIFT) fail('BAD_TIME');
        if (last && end < rel(o, last.b || last.a)) fail('BAD_TIME');
        if (last && !last.b) last.b = hhmm(Math.min(end, rel(o, last.a) + +settings().breakMin));
        S.update('records:' + o.date.slice(0, 4), o.id, { out: p.time, outReal: stamp(), source: 'late', breaks: joinBreaks(b), updated: stamp() });
        log(me.email, 'fixOut', me.email, recText(o), o.date + ' ' + o.in + '-' + p.time, '');
        return act.boot(me);
      },

      month: function (me, p) {
        var email = mail(p.email || me.email); if (!isMonth(p.ym)) fail('BAD_REQUEST');
        if (!canSee(me, email)) fail('FORBIDDEN');
        var m = month(emp(email), p.ym, recsOf(p.ym), S.all('leaves'), settings(), env.now());
        m.emp = { email: email, name: emp(email).name }; m.ym = p.ym; m.canFix = canFix(me, email);
        return m;
      },

      leaveCreate: function (me, p) {
        var now = env.now(), t = TYPES[p.type], target = me;
        if (p.email && mail(p.email) !== me.email) { if (me.role !== 'hr') fail('FORBIDDEN'); target = emp(mail(p.email)); if (!target) fail('FORBIDDEN'); }
        var byHr = target !== me;
        if (!t || !isDate(p.from) || !isDate(p.to) || p.to < p.from || dayDiff(p.from, p.to) > 366) fail('BAD_DATES');
        if (!byHr && dayDiff(p.from, now.date) > 31) fail('TOO_OLD');
        var t1 = '', t2 = '';
        if (t.partial && (p.t1 || p.t2)) { if (!isTime(p.t1) || !isTime(p.t2) || p.t2 <= p.t1 || p.from !== p.to) fail('BAD_TIME'); t1 = p.t1; t2 = p.t2; }
        var n = workdays(p.from, p.to), leaves = S.all('leaves');
        if (!n && p.type !== 'trip') fail('NO_WORKDAYS');
        if (leaves.some(function (l) { return l.email === target.email && l.status !== 'rejected' && l.status !== 'cancelled' && l.from <= p.to && l.to >= p.from && !(t1 && l.t1 && (l.t1 >= t2 || l.t2 <= t1)); })) fail('OVERLAP');
        var hasManager = target.manager && target.manager !== target.email && active(emp(target.manager));
        var l = { id: env.uuid(), email: target.email, name: target.name, type: p.type, from: p.from, to: p.to, t1: t1, t2: t2, days: String(t1 ? 0 : n), note: text(p.note), status: byHr || !t.approve ? 'ok' : hasManager ? 'manager' : 'hr', managerBy: '', managerAt: '', hrBy: byHr ? me.email : '', hrAt: byHr ? stamp() : '', reason: '', created: stamp() };
        if (p.type === 'vacation') for (var y = +p.from.slice(0, 4); y <= +p.to.slice(0, 4); y++) if (vacation(target, leaves, settings(), y, now.date, { email: l.email, type: l.type, from: l.from, to: l.to, status: 'hr' }).over) fail('NOT_ENOUGH_DAYS');
        S.insert('leaves', l);
        var v = { type: l.type, name: l.name, range: range(l) };
        if (byHr) { log(me.email, 'leaveByHr', l.email, '', l.type + ' ' + range(l), ''); notify(l.email, 'approved', v); }
        else if (l.status === 'manager') notify(target.manager, 'request', v);
        else if (l.status === 'hr') hrs().forEach(function (h) { notify(h.email, 'request', v); });
        else {
          var to = {}; if (hasManager) to[target.manager] = 1; hrs().forEach(function (h) { to[h.email] = 1; }); delete to[me.email];
          Object.keys(to).forEach(function (e) { notify(e, 'recorded', v); });
        }
        return act.boot(me);
      },

      leaveDecide: function (me, p) {
        var l = S.all('leaves').filter(function (x) { return x.id === p.id; })[0];
        if (!l) fail('GONE'); if (l.status !== 'manager' && l.status !== 'hr') fail('DECIDED'); if (!mayDecide(me, l)) fail('FORBIDDEN');
        var v = { type: l.type, name: l.name, range: range(l), reason: text(p.reason) }, patch = { reason: v.reason }, isMgr = emp(l.email).manager === me.email, was = l.status;
        if (l.status === 'manager' && isMgr) { patch.managerBy = me.email; patch.managerAt = stamp(); }
        if (me.role === 'hr') { patch.hrBy = me.email; patch.hrAt = stamp(); }
        if (!p.ok) { if (!v.reason) fail('REASON'); patch.status = 'rejected'; }
        else patch.status = me.role === 'hr' ? 'ok' : 'hr';
        S.update('leaves', l.id, patch);
        log(me.email, p.ok ? 'leaveApprove' : 'leaveReject', l.email, l.type + ' ' + v.range + ' [' + was + ']', '[' + patch.status + ']', v.reason || (was === 'manager' && !isMgr ? 'HR brez vodje' : ''));
        if (patch.status === 'hr') hrs().forEach(function (h) { notify(h.email, 'request', v); });
        else notify(l.email, p.ok ? 'approved' : 'rejected', v);
        return act.team(me);
      },

      leaveCancel: function (me, p) {
        var l = S.all('leaves').filter(function (x) { return x.id === p.id; })[0];
        if (!l) fail('GONE');
        var own = l.email === me.email;
        if (!own && me.role !== 'hr') fail('FORBIDDEN');
        if (l.status === 'cancelled' || l.status === 'rejected') fail('DECIDED');
        if (own && me.role !== 'hr' && l.status === 'ok' && l.from < env.now().date) fail('STARTED');
        S.update('leaves', l.id, { status: 'cancelled', reason: text(p.reason) });
        log(me.email, 'leaveCancel', l.email, l.type + ' ' + range(l) + ' [' + l.status + ']', '[cancelled]', text(p.reason));
        var to = {}, e = emp(l.email); if (e && e.manager) to[e.manager] = 1; if (l.status !== 'manager') hrs().forEach(function (h) { to[h.email] = 1; }); if (!own) to[l.email] = 1; delete to[me.email];
        Object.keys(to).forEach(function (x) { if (active(emp(x))) notify(x, 'cancelled', { type: l.type, name: l.name, range: range(l) }); });
        return own ? act.boot(me) : { ok: true };
      },

      // Shorten or extend, for example when a sick leave ends. HR only.
      leaveEdit: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN');
        var all = S.all('leaves'), l = all.filter(function (x) { return x.id === p.id; })[0];
        if (!l || l.t1) fail('GONE'); if (!isDate(p.to) || p.to < l.from || dayDiff(l.from, p.to) > 366) fail('BAD_DATES'); if (!text(p.reason)) fail('REASON');
        if (all.some(function (x) { return x.id !== l.id && x.email === l.email && x.status !== 'rejected' && x.status !== 'cancelled' && x.from <= p.to && x.to >= l.from; })) fail('OVERLAP');
        S.update('leaves', l.id, { to: p.to, days: String(workdays(l.from, p.to)) });
        log(me.email, 'leaveEdit', l.email, l.type + ' ' + range(l), l.type + ' ' + range({ from: l.from, to: p.to }), text(p.reason));
        return { ok: true };
      },

      team: function (me) {
        if (!isManager(me)) fail('FORBIDDEN');
        var now = env.now(), set = settings(), leaves = S.all('leaves'), recs = recsOf(now.date), t = team(me), names = {};
        t.forEach(function (e) { names[e.email] = 1; });
        return {
          now: now,
          people: t.map(function (e) {
            var d = day(e, now.date, recs, leaves, set, now), o = openRec(e.email, now), b = o ? parseBreaks(o.breaks) : [], onBreak = b.length && !b[b.length - 1].b;
            var full = d.leave.filter(function (l) { return !l.partial; })[0];
            return { email: e.email, name: e.name, state: o && !isStale(o, now) ? (onBreak ? 'break' : 'in') : full && full.type !== 'wfh' ? 'away' : d.recs.length ? 'done' : 'out', mode: o ? o.mode : '', leave: d.leave.length ? d.leave[0].type : '', in: d.recs[0] ? d.recs[0].in : '', out: o || !d.recs.length ? '' : d.recs[d.recs.length - 1].out, work: d.work, stale: !!o && isStale(o, now) };
          }),
          requests: leaves.filter(function (l) { return mayDecide(me, l); }).map(function (l) {
            var e = emp(l.email), c = {}; Object.keys(l).forEach(function (k) { c[k] = l[k]; });
            c.left = vacation(e, leaves, set, l.from.slice(0, 4), now.date).left; c.managerName = (emp(e.manager) || {}).name || '';
            c.skipsManager = l.status === 'manager' && e.manager !== me.email;
            c.also = leaves.filter(function (x) { return x.email !== l.email && names[x.email] && x.status === 'ok' && !TYPES[x.type].work && x.from <= l.to && x.to >= l.from; }).map(function (x) { return x.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
            return c;
          }),
          upcoming: leaves.filter(function (l) { return names[l.email] && l.status === 'ok' && l.to >= now.date && l.from <= addDays(now.date, 60); }).sort(function (a, b) { return a.from < b.from ? -1 : 1; })
        };
      },

      // Add, change or remove an entry. Always with a reason, always logged, never really deleted.
      recordSave: function (me, p) {
        var email = mail(p.email), e = emp(email), now = env.now(), reason = text(p.reason);
        if (!e || !canFix(me, email)) fail('FORBIDDEN'); if (!isDate(p.date) || p.date > now.date) fail('BAD_DATES'); if (!reason) fail('REASON');
        var tab = 'records:' + p.date.slice(0, 4), list = recsOf(p.date), old = p.id ? list.filter(function (r) { return r.id === p.id; })[0] : null;
        if (p.id && (!old || old.email !== email || old.date !== p.date)) fail('GONE');
        if (p.remove) {
          if (!old) fail('GONE');
          S.update(tab, old.id, { status: 'void', updated: stamp() }); log(me.email, 'recordRemove', email, recText(old), '', reason);
        } else {
          if (!isTime(p.in) || !isTime(p.out) || p.in === p.out) fail('BAD_TIME');
          var n = { date: p.date, in: p.in, out: p.out }, a = mins(p.in), b = rel(n, p.out);
          if (b - a > MAX_SHIFT || nowRel(n, now) < b) fail('BAD_TIME');
          if (list.some(function (r) { return r.email === email && r.date === p.date && r.status !== 'void' && r.id !== p.id && overlap(a, b, mins(r.in), endRel(r, now)) > 0; })) fail('OVERLAP');
          var brk = Math.round(+p.brk || 0); if (brk < 0 || brk >= b - a) fail('BAD_TIME');
          var had = old ? parseBreaks(old.breaks) : [], same = had.length && had.every(function (k) { return k.b && rel(n, k.a) >= a && rel(n, k.b) <= b; }) && had.reduce(function (s, k) { return s + rel(n, k.b) - rel(n, k.a); }, 0) === brk;
          var start = Math.min(a + 240, b - brk);
          n.breaks = same ? old.breaks : brk ? hhmm(start) + '-' + hhmm(start + brk) : '';
          n.source = 'hr'; n.note = reason; n.updated = stamp();
          if (old) S.update(tab, old.id, n);
          else { n.id = env.uuid(); n.name = e.name; n.email = email; n.mode = 'office'; n.status = 'ok'; n.inReal = n.outReal = ''; S.insert(tab, n); }
          log(me.email, old ? 'recordEdit' : 'recordAdd', email, recText(old), recText(n), reason);
        }
        return act.month(me, { email: email, ym: p.date.slice(0, 7) });
      },

      report: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN'); if (!isMonth(p.ym)) fail('BAD_REQUEST');
        var recs = recsOf(p.ym), leaves = S.all('leaves'), set = settings(), now = env.now();
        return { ym: p.ym, rows: emps().filter(function (e) { return active(e) || recs.some(function (r) { return r.email === e.email && r.date.slice(0, 7) === p.ym; }); }).map(function (e) {
          var m = month(e, p.ym, recs, leaves, set, now);
          return { email: e.email, name: e.name, hours: e.hours, sum: m.sum, vacLeft: vacation(e, leaves, set, p.ym.slice(0, 4), now.date).left, days: p.detail ? m.days : undefined, issues: m.days.filter(function (d) { return d.flags.some(function (f) { return f !== 'auto'; }); }).map(function (d) { return { date: d.date, flags: d.flags }; }) };
        }) };
      },

      // Everything HR needs for payroll, the legal record or an inspection, for any period up to a year.
      // Not a read: who exported what is written to the change log.
      payroll: function (me, p) { if (me.role !== 'hr') fail('FORBIDDEN'); if (!isMonth(p.ym)) fail('BAD_REQUEST'); return { ym: p.ym, rows: payroll(p.ym) }; },

      // Regular pay is valid from the chosen month on, so a raise never changes older months.
      paySave: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN'); if (!isMonth(p.ym)) fail('BAD_REQUEST');
        var e = emp(mail(p.email)); if (!e) fail('GONE');
        function amount(v, max) { var n = nr(v); if (!(n >= 0 && n <= max)) fail('BAD_AMOUNT'); return String(Math.round(n * 100) / 100); }
        var id = e.email + '|' + p.ym, rows = S.all('pay'), old = payRow(rows, e.email, p.ym);
        var n = { gross: amount(p.gross, 1e5), senior: amount(p.senior, 100), km: amount(p.km, 500), ticket: amount(p.ticket, 2000), meal: amount(p.meal, 50), kids: String(Math.floor(+amount(p.kids, 15))), relief: amount(p.relief, 5000), fixed: amount(p.fixed, 1e5), costs: amount(p.costs, 1e5), main: p.main ? 'yes' : 'no' };
        var x = { reward: amount(p.reward, 1e5), overtime: amount(p.overtime, 200), refund: amount(p.refund, 1e5), deduct: amount(p.deduct, 1e5), expense: amount(p.expense, 1e5), note: text(p.note) };
        if (!(+n.gross > 0)) fail('BAD_AMOUNT');
        var diff = Object.keys(n).filter(function (k) { return !old || (old[k] || '0') !== n[k]; });
        if (diff.length) {
          if (rows.some(function (r) { return r.id === id; })) S.update('pay', id, n);
          else { n.id = id; n.email = e.email; n.name = e.name; n.from = p.ym; S.insert('pay', n); }
          log(me.email, 'pay', e.email, old ? diff.map(function (k) { return TABLES.pay.cols[k] + ': ' + old[k]; }).join(', ') : '', p.ym + ' ' + diff.map(function (k) { return TABLES.pay.cols[k] + ': ' + n[k]; }).join(', '), '');
        }
        var was = S.all('payMonth').filter(function (r) { return r.id === id; })[0], ch = Object.keys(x).filter(function (k) { return ((was && was[k]) || (k === 'note' ? '' : '0')) !== x[k]; });
        if (ch.length) {
          if (was) S.update('payMonth', id, x); else S.insert('payMonth', Object.assign({ id: id, email: e.email, name: e.name, ym: p.ym }, x));
          log(me.email, 'payMonth', e.email, was ? ch.map(function (k) { return TABLES.payMonth.cols[k] + ': ' + was[k]; }).join(', ') : '', p.ym + ' ' + ch.map(function (k) { return TABLES.payMonth.cols[k] + ': ' + x[k]; }).join(', '), '');
        }
        return act.payroll(me, { ym: p.ym });
      },

      // Money paid to a person under the arrangement, or what was owed before the app was used.
      payoutSave: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN');
        var e = emp(mail(p.email)), n = cents(nr(p.amount)), kind = p.kind === 'opening' ? 'opening' : 'paid'; if (!e) fail('GONE');
        if (!isDate(p.date) || p.date > env.now().date) fail('BAD_DATES'); if (!(n > 0 && n <= 1e6)) fail('BAD_AMOUNT');
        S.insert('payouts', { id: env.uuid(), date: p.date, email: e.email, name: e.name, kind: kind, amount: String(n), note: text(p.note), status: 'ok', by: me.email });
        log(me.email, 'payout', e.email, '', p.date + ' ' + kind + ' ' + n, text(p.note));
        return { ok: true };
      },
      payoutVoid: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN');
        var o = S.all('payouts').filter(function (x) { return x.id === p.id; })[0]; if (!o || o.status === 'void') fail('GONE'); if (!text(p.reason)) fail('REASON');
        S.update('payouts', o.id, { status: 'void' }); log(me.email, 'payoutVoid', o.email, o.date + ' ' + o.kind + ' ' + o.amount, '', text(p.reason));
        return { ok: true };
      },

      export: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN');
        if (!isDate(p.from) || !isDate(p.to) || p.to < p.from || dayDiff(p.from, p.to) > 366) fail('BAD_DATES');
        var one = mail(p.email), recs = [], leaves = S.all('leaves'), set = settings(), now = env.now(), names = {};
        if (one && !emp(one)) fail('GONE');
        for (var y = +p.from.slice(0, 4); y <= +p.to.slice(0, 4); y++) recs = recs.concat(recsOf(String(y)));
        recs = recs.filter(function (r) { return r.date >= p.from && r.date <= p.to; });
        emps().forEach(function (e) { names[e.email] = e.name; });
        var out = {
          from: p.from, to: p.to, company: set.company, made: stamp(), by: me.name,
          people: emps().filter(function (e) { return one ? e.email === one : active(e) || recs.some(function (r) { return r.email === e.email; }); }).map(function (e) {
            var m = period(e, p.from, p.to, recs, leaves, set, now), run = 0;
            m.days.forEach(function (x) { run += dayBalance(x); x.running = run; });
            return { name: e.name, email: e.email, hours: e.hours, sum: m.sum, vacLeft: vacation(e, leaves, set, p.to.slice(0, 4), now.date).left, days: m.days.filter(function (x) { return (x.workday && x.date <= now.date && (!e.from || x.date >= e.from)) || x.recs.length || x.leave.length || x.holiday; }) };
          }),
          leaves: leaves.filter(function (l) { return (!one || l.email === one) && l.from <= p.to && l.to >= p.from; }).map(function (l) { var c = {}; Object.keys(l).forEach(function (k) { c[k] = l[k]; }); c.managerBy = names[l.managerBy] || l.managerBy; c.hrBy = names[l.hrBy] || l.hrBy; return c; }),
          log: S.all('log').filter(function (l) { var d = l.at.slice(0, 10); return d >= p.from && d <= p.to && (!one || l.target === one) && ['export', 'pay', 'payMonth', 'payout', 'payoutVoid'].indexOf(l.action) < 0; }).map(function (l) { return { at: l.at, by: names[l.by] || l.by, action: l.action, target: names[l.target] || l.target, before: l.before, after: l.after, reason: l.reason }; }),
          pay: []
        };
        // money only for whole months
        for (var q = p.from.slice(0, 7); q <= p.to.slice(0, 7); q = shift(q, 1)) if (q + '-01' >= p.from && monthEnd(q) <= p.to) out.pay = out.pay.concat(payroll(q, one).filter(function (z) { return z.r || z.arr; }));
        out.pay.forEach(function (z) { delete z.payouts; });
        out.payouts = S.all('payouts').filter(function (o) { return o.status !== 'void' && (!one || o.email === one) && o.date >= p.from && o.date <= p.to; });
        log(me.email, 'export', one, '', slDate(p.from) + ' - ' + slDate(p.to), '');
        return out;
      },

      employees: function (me) { if (me.role !== 'hr') fail('FORBIDDEN'); var l = S.all('leaves'), s = settings(), n = env.now(); return { list: emps().map(function (e) { var c = {}; Object.keys(e).forEach(function (k) { c[k] = e[k]; }); c.vac = vacation(e, l, s, n.date.slice(0, 4), n.date); return c; }) }; },

      employeeSave: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN');
        var now = env.now(), email = mail(p.email), old = emp(email), hours = +String(p.hours).replace(',', '.'), v = Math.round(+p.vacDays), c = Math.round(+p.carry || 0);
        if (!/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(email)) fail('BAD_EMAIL'); if (p.isNew && old) fail('EXISTS'); if (!p.isNew && !old) fail('GONE');
        var manager = mail(p.manager), role = p.role === 'hr' ? 'hr' : 'employee';
        if (!text(p.name)) fail('BAD_NAME'); if (!(hours > 0 && hours <= 12)) fail('BAD_HOURS'); if (!(v >= 0 && v <= 99) || !(c >= 0 && c <= 99)) fail('BAD_DAYS');
        if (manager && (manager === email || !emp(manager))) fail('BAD_MANAGER'); if (p.from && !isDate(p.from)) fail('BAD_DATES');
        if (old && old.role === 'hr' && active(old) && (role !== 'hr' || !p.active) && hrs().length === 1) fail('LAST_HR');
        var n = { email: email, name: text(p.name, 80), role: role, manager: manager, hours: String(hours), vacDays: String(v), carry: String(c), carryYear: /^20\d\d$/.test(p.carryYear) ? String(p.carryYear) : now.date.slice(0, 4), auto: p.auto ? 'yes' : 'no', autoSince: p.auto ? (old && old.auto === 'yes' ? old.autoSince : now.date) : '', from: p.from || '', active: p.active ? 'yes' : 'no' };
        var diff = Object.keys(n).filter(function (k) { return !old || old[k] !== n[k]; });
        if (old) S.update('employees', email, n); else S.insert('employees', n);
        if (diff.length) log(me.email, old ? 'employeeEdit' : 'employeeAdd', email, old ? diff.map(function (k) { return k + '=' + old[k]; }).join(', ') : '', diff.map(function (k) { return k + '=' + n[k]; }).join(', '), '');
        return act.employees(me);
      },

      log: function (me) { if (me.role !== 'hr') fail('FORBIDDEN'); return { list: S.all('log').slice(-300).reverse() }; },

      settingsSave: function (me, p) {
        if (me.role !== 'hr') fail('FORBIDDEN');
        var old = settings(), ok = { company: function (v) { return v.length > 0; }, breakMin: num(0, 120), breakBuffer: num(0, 120), adjMax: num(0, 30), autoIn: isTime, autoOut: isTime, autoAfter: isTime, carryExpiry: function (v) { return isDate('2025-' + v); }, overtimePct: num(0, 300), nightPct: num(0, 300), sundayPct: num(0, 300), holidayPct: num(0, 300), sickPct: num(0, 100), kmRate: function (v) { return /^\d([.,]\d{1,3})?$/.test(v); }, payNext: num(0, 1) }, n = {};
        function num(a, b) { return function (v) { return /^\d+$/.test(v) && +v >= a && +v <= b; }; }
        Object.keys(DEFAULTS).forEach(function (k) { n[k] = p[k] == null ? old[k] : text(p[k], 60); if (!ok[k](n[k])) fail('BAD_SETTING'); });
        if (n.autoOut <= n.autoIn || n.autoAfter < n.autoOut) fail('BAD_SETTING');
        Object.keys(n).forEach(function (k) {
          if (n[k] === old[k]) return;
          if (S.all('settings').some(function (r) { return r.key === k; })) S.update('settings', k, { value: n[k] }); else S.insert('settings', { key: k, value: n[k] });
          log(me.email, 'settings', '', k + '=' + old[k], k + '=' + n[k], '');
        });
        return act.boot(me);
      },

      prefsSave: function (me, p) {
        var old = prefsOf(me.email), n = { email: me.email, lang: p.lang === 'en' || p.lang === 'sl' ? p.lang : old.lang };
        ['arrive', 'leave'].forEach(function (k) { n[k] = p[k] == null ? old[k] : p[k] === '' ? '' : isTime(p[k]) ? p[k] : fail('BAD_TIME'); });
        n.alerts = p.alerts == null ? old.alerts : String(p.alerts).split(',').filter(function (h) { return /^(7|8|9)$/.test(h); }).join(',');
        if (S.all('prefs').some(function (x) { return x.email === me.email; })) S.update('prefs', me.email, n); else S.insert('prefs', n);
        return { prefs: n };
      },

      pushAdd: function (me, p) {
        var u = String(p.endpoint || '');
        // Only the real push services, so nobody can make the server call other addresses.
        if (u.length > 1000 || !/^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//.test(u)) fail('BAD_REQUEST');
        S.prune('push', function (r) { return r.endpoint === u; });
        S.insert('push', { id: env.uuid(), email: me.email, endpoint: u, created: stamp() });
        return { ok: true };
      },
      pushRemove: function (me, p) { S.prune('push', function (r) { return r.email === me.email && r.endpoint === p.endpoint; }); return { ok: true }; },
      notices: function (me) {
        var n = env.now(), cut = n.date + ' ' + hhmm(Math.max(0, mins(n.time) - 10));
        return { list: S.all('notices').filter(function (x) { return x.email === me.email && x.at >= cut; }).slice(-3) };
      }
    };

    var READ = { boot: 1, month: 1, team: 1, report: 1, payroll: 1, employees: 1, log: 1, notices: 1 };

    return {
      isRead: function (a) { return !!READ[a]; },
      findEmployee: function (email) { var e = emp(mail(email)); return active(e) ? e : null; },
      handle: function (email, action, params) {
        dues = {}; // worked out afresh on every request
        var me = emp(mail(email));
        if (!active(me)) fail('NO_ACCESS');
        if (!Object.prototype.hasOwnProperty.call(act, action)) fail('BAD_REQUEST');
        return act[action](me, params || {});
      },
      // Runs every five minutes: automatic 8-16 entries and reminders.
      tick: function () {
        var now = env.now(), set = settings(), leaves = S.all('leaves'), y = addDays(now.date, -1), done = 0;
        [y, now.date].forEach(function (d) {
          if (!isWorkday(d) || (d === now.date && now.time < set.autoAfter)) return;
          var recs = recsOf(d);
          emps().forEach(function (e) {
            if (!active(e) || e.auto !== 'yes' || (e.autoSince && d < e.autoSince) || (e.from && d < e.from)) return;
            if (recs.some(function (r) { return r.email === e.email && r.date === d; })) return; // clocked, or HR removed the entry
            if (openRec(e.email, now)) return;
            if (leaves.some(function (l) { return l.email === e.email && l.status !== 'rejected' && l.status !== 'cancelled' && l.from <= d && l.to >= d; })) return;
            S.insert('records:' + d.slice(0, 4), { id: env.uuid(), date: d, name: e.name, email: e.email, in: set.autoIn, out: set.autoOut, breaks: '', mode: 'office', source: 'auto', inReal: '', outReal: '', note: '', status: 'ok', updated: stamp() });
            done++;
          });
        });
        var recs = recsOf(now.date); if (y.slice(0, 4) !== now.date.slice(0, 4)) recs = recs.concat(recsOf(y));
        var sent = {}; S.all('notices').forEach(function (n) { if (n.key) sent[n.email + '|' + n.key] = 1; });
        emps().forEach(function (e) {
          if (!active(e)) return;
          due(e, prefsOf(e.email), recs, leaves, set, now).forEach(function (r) { if (!sent[e.email + '|' + r.key]) notify(e.email, r.msg, r, r.key, true); });
        });
        var old = addDays(now.date, -7); S.prune('notices', function (n) { return n.at.slice(0, 10) < old; });
        return done;
      }
    };
  }

  return { TABLES: TABLES, DEFAULTS: DEFAULTS, TYPES: TYPES, app: app, day: day, month: month, period: period, pay: pay, vacation: vacation, due: due, message: message, holiday: holiday, isWorkday: isWorkday, workdays: workdays, addDays: addDays, weekday: weekday, monthEnd: monthEnd, mins: mins, hhmm: hhmm, parseBreaks: parseBreaks, nowRel: nowRel, dayDiff: dayDiff };
})();
/* Signs web push messages (ES256). Apps Script has no elliptic curve functions, so the curve is here.
   Messages carry no content: the phone fetches the text itself, with its own sign-in. */
var Vapid = (function () {
  'use strict';
  var B = BigInt, P = B('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), N = B('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    G = [B('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')], Z = B(0), O = B(1), T = B(2), H = B(3);
  function mod(a, m) { var r = a % m; return r < Z ? r + m : r; }
  function inv(a, m) { var r = m, q, n = mod(a, m), t = Z, u = O, x; while (n) { q = r / n; x = r - q * n; r = n; n = x; x = t - q * u; t = u; u = x; } return mod(t, m); }
  function add(a, b) {
    if (!a) return b; if (!b) return a; var s;
    if (a[0] === b[0]) { if (a[1] !== b[1]) return null; s = mod((H * a[0] * a[0] - H) * inv(T * a[1], P), P); } else s = mod((b[1] - a[1]) * inv(b[0] - a[0], P), P);
    var x = mod(s * s - a[0] - b[0], P); return [x, mod(s * (a[0] - x) - a[1], P)];
  }
  function mul(k) { var r = null, p = G; while (k) { if (k & O) r = add(r, p); p = add(p, p); k = k >> O; } return r; }
  function hex(n) { var s = n.toString(16); while (s.length < 64) s = '0' + s; return s; }
  function bytes(h) { var o = []; for (var i = 0; i < h.length; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; }
  function num(b) { return B('0x' + b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('')); }
  // io: { sha256(string) -> bytes, hmac(bytes, bytes) -> bytes, b64(bytes or string) -> base64url without padding }
  return {
    privateFrom: function (b) { return hex(mod(num(b), N - O) + O); },
    publicKey: function (priv, io) { var q = mul(B('0x' + priv)); return io.b64([4].concat(bytes(hex(q[0]) + hex(q[1])))); },
    jwt: function (priv, claims, io) {
      var head = io.b64('{"typ":"JWT","alg":"ES256"}') + '.' + io.b64(JSON.stringify(claims)), z = io.sha256(head), d = B('0x' + priv), e = mod(num(z), N);
      for (var i = 0; ; i++) {
        var k = mod(num(io.hmac(z.concat([i]), bytes(priv))), N); if (!k) continue;
        var r = mod(mul(k)[0], N); if (!r) continue;
        var s = mod(inv(k, N) * (e + r * d), N); if (!s) continue;
        return head + '.' + io.b64(bytes(hex(r) + hex(s)));
      }
    }
  };
})();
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
