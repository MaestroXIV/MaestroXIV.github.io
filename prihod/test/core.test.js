const test = require('node:test'), A = require('node:assert/strict');
const Core = require('../core.js'), Mem = require('../memstore.js');
function setup(date = '2027-03-10', time = '08:00') {
  let n = 0; const w = { mails: [], pushes: [], now: { date, time } };
  const e = (email, name, x) => ({ email, name, role: 'employee', manager: '', hours: '8', vacDays: '25', carry: '0', carryYear: '2027', auto: 'no', autoSince: '', from: '2027-01-01', active: 'yes', ...x });
  w.store = Mem({ employees: [e('a@x.si', 'Ana', { manager: 'm@x.si' }), e('m@x.si', 'Miha'), e('h@x.si', 'Hana', { role: 'hr' }), e('s@x.si', 'Senior', { auto: 'yes', autoSince: '2027-01-01' }), e('off@x.si', 'Bivsi', { active: 'no' })] });
  const app = Core.app({ store: w.store, now: () => ({ ...w.now }), uuid: () => 'id' + ++n, mail: (...a) => w.mails.push(a), push: x => w.pushes.push(x) });
  w.app = app; w.do = (who, a, p) => app.handle(who + '@x.si', a, p);
  w.at = (t, d) => { w.now.time = t; if (d) w.now.date = d; return w; };
  w.recs = () => w.store.all('records:' + w.now.date.slice(0, 4)); w.leaves = () => w.store.all('leaves');
  w.day = (who, d) => w.do(who, 'month', { ym: d.slice(0, 7) }).days.find(x => x.date === d);
  return w;
}
const code = (c, f) => A.throws(f, e => { A.equal(e.code, c); return true; });

test('clock in and out with correction', () => {
  const w = setup(); w.at('08:03').do('a', 'clock', { op: 'in', adj: -3 });
  code('ALREADY_IN', () => w.do('a', 'clock', { op: 'in' })); code('ADJUST', () => w.do('a', 'clock', { op: 'out', adj: 6 }));
  w.at('16:10').do('a', 'clock', { op: 'out', adj: 5 });
  const r = w.recs()[0]; A.deepEqual([r.in, r.inReal, r.out, r.outReal], ['08:00', '08:03', '16:15', '16:10']);
  const d = w.day('a', '2027-03-10'); A.equal(d.work, 495); A.equal(d.over, 15);
  code('NOT_IN', () => w.do('a', 'clock', { op: 'out' }));
});
test('breaks: free up to 45 minutes, only the excess is taken off', () => {
  for (const [end, work, flag] of [['12:30', 480, false], ['12:45', 480, false], ['13:00', 465, true]]) {
    const w = setup(); w.do('a', 'clock', { op: 'in' }); w.at('12:00').do('a', 'clock', { op: 'breakStart' }); code('ON_BREAK', () => w.do('a', 'clock', { op: 'breakStart' }));
    w.at(end).do('a', 'clock', { op: 'breakEnd' }); w.at('16:00').do('a', 'clock', { op: 'out' });
    const d = w.day('a', '2027-03-10'); A.equal(d.work, work); A.equal(d.flags.includes('longBreak'), flag);
  }
});
test('clocking out ends a running break', () => { const w = setup(); w.do('a', 'clock', { op: 'in' }); w.at('15:50').do('a', 'clock', { op: 'breakStart' }); w.at('16:00').do('a', 'clock', { op: 'out' }); A.equal(w.recs()[0].breaks, '15:50-16:00'); });
test('night shift crosses midnight and the year', () => {
  const w = setup('2027-12-31', '22:00'); w.do('a', 'clock', { op: 'in' }); w.at('06:00', '2028-01-01').do('a', 'clock', { op: 'out' });
  const r = w.store.all('records:2027')[0]; A.equal(r.out, '06:00');
  const d = w.day('a', '2027-12-31'); A.equal(d.work, 480); A.equal(d.night, 420); A.equal(d.holidayWork, 360);
});
test('forgotten clock-out must be fixed first, and is logged', () => {
  const w = setup(); w.do('a', 'clock', { op: 'in' }); w.at('08:00', '2027-03-11');
  A.equal(w.do('a', 'boot').stale, true); code('STALE', () => w.do('a', 'clock', { op: 'in' })); code('STALE', () => w.do('a', 'clock', { op: 'out' }));
  A.ok(w.day('a', '2027-03-10').flags.includes('noOut'));
  w.do('a', 'fixOut', { time: '16:00' }); w.do('a', 'clock', { op: 'in' });
  A.equal(w.store.all('log').length, 1); A.ok(w.day('a', '2027-03-10').flags.includes('late'));
});
test('second arrival cannot overlap the first entry', () => { const w = setup(); w.do('a', 'clock', { op: 'in' }); w.at('12:00').do('a', 'clock', { op: 'out' }); w.at('12:02').do('a', 'clock', { op: 'in', adj: -5 }); A.equal(w.recs()[1].in, '12:00'); });
test('vacation goes to the manager, then HR', () => {
  const w = setup(); w.do('a', 'leaveCreate', { type: 'vacation', from: '2027-04-26', to: '2027-04-30' }); // 27 April is a holiday
  let l = w.leaves()[0]; A.equal(l.days, '4'); A.equal(l.status, 'manager'); A.equal(w.mails[0][0], 'm@x.si');
  code('FORBIDDEN', () => w.do('a', 'leaveDecide', { id: l.id, ok: true })); code('FORBIDDEN', () => w.do('s', 'leaveDecide', { id: l.id, ok: true }));
  w.do('m', 'leaveDecide', { id: l.id, ok: true }); A.equal(w.leaves()[0].status, 'hr'); code('FORBIDDEN', () => w.do('m', 'leaveDecide', { id: l.id, ok: true }));
  A.equal(w.do('a', 'boot').vac.left, 25); A.equal(w.do('a', 'boot').vac.pending, 4);
  w.do('h', 'leaveDecide', { id: l.id, ok: true }); A.equal(w.leaves()[0].status, 'ok'); A.equal(w.do('a', 'boot').vac.left, 21); A.equal(w.mails.at(-1)[0], 'a@x.si');
  code('OVERLAP', () => w.do('a', 'leaveCreate', { type: 'trip', from: '2027-04-28', to: '2027-04-28' }));
  w.do('a', 'leaveCancel', { id: l.id }); A.equal(w.do('a', 'boot').vac.left, 25);
});
test('rejecting needs a reason', () => { const w = setup(); w.do('a', 'leaveCreate', { type: 'wfh', from: '2027-03-12', to: '2027-03-12' }); const id = w.leaves()[0].id; code('REASON', () => w.do('m', 'leaveDecide', { id, ok: false })); w.do('m', 'leaveDecide', { id, ok: false, reason: 'Sestanek' }); A.equal(w.leaves()[0].status, 'rejected'); });
test('sick and emergency leave count at once and tell manager and HR', () => {
  const w = setup(); w.do('a', 'leaveCreate', { type: 'sick', from: '2027-03-10', to: '2027-03-11' }); A.equal(w.leaves()[0].status, 'ok'); A.deepEqual(w.mails.map(m => m[0]).sort(), ['h@x.si', 'm@x.si']);
  w.do('a', 'leaveCreate', { type: 'emergency', from: '2027-03-12', to: '2027-03-12', t1: '10:00', t2: '12:00' });
  w.at('08:00', '2027-03-12').do('a', 'clock', { op: 'in' }); w.at('14:00').do('a', 'clock', { op: 'out' });
  const d = w.day('a', '2027-03-12'); A.equal(d.work + d.credit, 480); A.equal(w.day('a', '2027-03-10').credit, 480);
});
test('cannot take more vacation than there is; old days end on 30 June', () => {
  const w = setup(); w.store.update('employees', 'a@x.si', { vacDays: '5', carry: '3' });
  code('NOT_ENOUGH_DAYS', () => w.do('a', 'leaveCreate', { type: 'vacation', from: '2027-07-05', to: '2027-07-12' })); // 6 days, only 5 valid in July
  w.do('a', 'leaveCreate', { type: 'vacation', from: '2027-05-03', to: '2027-05-12' }); // 8 days in May is fine
  code('NOT_ENOUGH_DAYS', () => w.do('a', 'leaveCreate', { type: 'vacation', from: '2027-05-13', to: '2027-05-13' }));
  const v = (d) => Core.vacation({ email: 'z', vacDays: '20', carry: '4', carryYear: '2027' }, [{ email: 'z', type: 'vacation', status: 'ok', from: '2027-03-01', to: '2027-03-02' }], Core.DEFAULTS, 2027, d).left;
  A.equal(v('2027-06-30'), 22); A.equal(v('2027-07-01'), 20);
});
test('unused days move to the next year', () => { const v = Core.vacation({ email: 'z', vacDays: '20', carry: '0', carryYear: '2027' }, [{ email: 'z', type: 'vacation', status: 'ok', from: '2027-03-01', to: '2027-03-05' }], Core.DEFAULTS, 2028, '2028-01-05'); A.equal(v.carry, 15); A.equal(v.left, 35); });
test('automatic 8-16', () => {
  const w = setup(); w.at('16:59').app.tick(); A.equal(w.recs().filter(r => r.date === '2027-03-10').length, 0); // before 17:00 today
  w.at('17:00').app.tick(); w.app.tick(); const r = w.recs().filter(r => r.date === '2027-03-10'); A.equal(r.length, 1); A.deepEqual([r[0].email, r[0].in, r[0].out, r[0].source], ['s@x.si', '08:00', '16:00', 'auto']);
  w.at('17:00', '2027-03-13').app.tick(); A.equal(w.recs().filter(r => r.date === '2027-03-13').length, 0); // Saturday
  for (const st of ['clock', 'leave', 'pending', 'hrRemoved']) {
    const v = setup();
    if (st === 'clock') v.at('09:00').do('s', 'clock', { op: 'in' });
    if (st === 'leave') v.do('s', 'leaveCreate', { type: 'sick', from: '2027-03-10', to: '2027-03-10' });
    if (st === 'pending') v.do('s', 'leaveCreate', { type: 'wfh', from: '2027-03-10', to: '2027-03-10' });
    if (st === 'hrRemoved') { v.at('17:00').app.tick(); const x = v.recs().find(r => r.date === '2027-03-10'); v.do('h', 'recordSave', { email: 's@x.si', id: x.id, date: x.date, remove: true, reason: 'ni delal' }); }
    v.at('17:05').app.tick(); A.equal(v.recs().filter(r => r.date === '2027-03-10' && r.source === 'auto' && r.status === 'ok').length, 0, st);
  }
});
test('switching automatic on does not fill the past', () => { const w = setup(); w.do('h', 'employeeSave', { email: 'a@x.si', name: 'Ana', role: 'employee', manager: 'm@x.si', hours: 8, vacDays: 25, carry: 0, auto: true, active: true, from: '2027-01-01' }); w.app.tick(); A.equal(w.recs().filter(r => r.email === 'a@x.si').length, 0); w.at('17:00').app.tick(); A.equal(w.recs().filter(r => r.email === 'a@x.si').length, 1); });
test('corrections need the right person and a reason, and stay in the log', () => {
  const w = setup('2027-03-11'); const p = { email: 'a@x.si', date: '2027-03-10', in: '08:00', out: '16:30', brk: 30 };
  code('FORBIDDEN', () => w.do('a', 'recordSave', { ...p, reason: 'x' })); code('REASON', () => w.do('h', 'recordSave', p));
  w.do('m', 'recordSave', { ...p, reason: 'pozabila' }); const r = w.recs()[0]; A.equal(r.breaks, '12:00-12:30');
  code('OVERLAP', () => w.do('h', 'recordSave', { ...p, in: '16:00', out: '17:00', reason: 'x' }));
  w.do('h', 'recordSave', { ...p, id: r.id, out: '15:00', reason: 'prej' }); A.equal(w.recs()[0].out, '15:00');
  w.do('h', 'recordSave', { ...p, id: r.id, remove: true, reason: 'dvojno' }); A.equal(w.recs().length, 1); A.equal(w.recs()[0].status, 'void');
  A.equal(w.store.all('log').length, 3); A.match(w.store.all('log')[1].before, /16:30/);
});
test('people see only what they may', () => {
  const w = setup(); for (const a of ['report', 'employees', 'log', 'settingsSave', 'employeeSave']) for (const who of ['a', 'm']) code('FORBIDDEN', () => w.do(who, a, { ym: '2027-03' }));
  code('FORBIDDEN', () => w.do('a', 'month', { email: 'm@x.si', ym: '2027-03' })); w.do('m', 'month', { email: 'a@x.si', ym: '2027-03' }); code('FORBIDDEN', () => w.do('m', 'month', { email: 's@x.si', ym: '2027-03' }));
  code('FORBIDDEN', () => w.do('a', 'team')); code('NO_ACCESS', () => w.do('off', 'boot')); code('NO_ACCESS', () => w.do('nobody', 'boot')); code('BAD_REQUEST', () => w.do('a', 'constructor'));
  code('FORBIDDEN', () => w.do('m', 'leaveCreate', { email: 'a@x.si', type: 'sick', from: '2027-03-10', to: '2027-03-10' })); A.equal(w.do('m', 'team').people.length, 1); A.equal(w.do('h', 'team').people.length, 4);
});
test('the last HR person cannot be removed', () => { const w = setup(); code('LAST_HR', () => w.do('h', 'employeeSave', { email: 'h@x.si', name: 'Hana', role: 'employee', hours: 8, vacDays: 25, active: true })); });
test('reminders are sent once', () => {
  const w = setup(); w.do('a', 'prefsSave', { arrive: '08:00', leave: '16:00', alerts: '7,8' }); w.pushes.length = 0;
  w.at('08:05').app.tick(); w.at('08:10').app.tick(); A.deepEqual(w.pushes, ['a@x.si']);
  w.do('a', 'clock', { op: 'in' }); w.at('15:10').app.tick(); w.at('15:15').app.tick(); A.equal(w.pushes.length, 2); w.at('16:10').app.tick(); A.equal(w.pushes.length, 4);
  A.equal(w.mails.length, 0); A.equal(w.do('a', 'notices').list.length, 2);
});
test('payroll report', () => {
  const w = setup('2027-03-02'); w.do('a', 'clock', { op: 'in' }); w.at('17:00').do('a', 'clock', { op: 'out' });
  w.do('h', 'leaveCreate', { email: 'a@x.si', type: 'vacation', from: '2027-03-03', to: '2027-03-03' }); w.at('09:00', '2027-04-02');
  const s = w.do('h', 'report', { ym: '2027-03' }).rows.find(r => r.email === 'a@x.si').sum;
  A.equal(s.workdays, 22); // Easter Monday 29 March
  A.equal(s.work, 540); A.equal(s.over, 60); A.equal(s.leave.vacation.days, 1); A.equal(s.paidHolidays, 1); A.equal(s.expected, 22 * 480); A.equal(s.balance, 540 + 480 - 22 * 480); A.equal(s.flags, 20);
});
test('push only to real push services', () => { const w = setup(); code('BAD_REQUEST', () => w.do('a', 'pushAdd', { endpoint: 'https://evil.example/x' })); code('BAD_REQUEST', () => w.do('a', 'pushAdd', { endpoint: 'https://evil.example/fcm.googleapis.com/' })); w.do('a', 'pushAdd', { endpoint: 'https://web.push.apple.com/abc' }); });
test('HR export: any period, one or all, across years, and logged', () => {
  const w = setup('2027-12-30'); for (const d of ['2027-12-30', '2027-12-31', '2028-01-03']) { w.at('08:00', d).do('a', 'clock', { op: 'in' }); w.at('17:00').do('a', 'clock', { op: 'out' }); }
  w.at('09:00', '2028-01-04').do('h', 'leaveCreate', { email: 'a@x.si', type: 'sick', from: '2028-01-04', to: '2028-01-04' });
  const x = w.do('h', 'export', { from: '2027-12-30', to: '2028-01-04' }), a = x.people.find(p => p.email === 'a@x.si');
  A.equal(a.sum.work, 27 * 60); A.equal(a.sum.over, 180); A.equal(a.sum.credit, 480); A.equal(a.days.at(-1).running, 180); A.equal(a.sum.balance, 180); A.equal(a.sum.paidHolidays, 0); // 1 and 2 January 2028 fall on a weekend
  A.equal(x.leaves.length, 1); A.equal(x.leaves[0].hrBy, 'Hana'); A.equal(w.store.all('log').at(-1).action, 'export'); A.equal(w.do('h', 'export', { from: '2027-12-30', to: '2028-01-04', email: 'm@x.si' }).people.length, 1);
  for (const who of ['a', 'm']) code('FORBIDDEN', () => w.do(who, 'export', { from: '2028-01-01', to: '2028-01-31' })); code('BAD_DATES', () => w.do('h', 'export', { from: '2027-01-01', to: '2028-12-31' }));
  const rep = w.do('h', 'report', { ym: '2027-12' }).rows.find(r => r.email === 'a@x.si').sum, ex = w.do('h', 'export', { from: '2027-12-01', to: '2027-12-31' }).people.find(p => p.email === 'a@x.si').sum; A.deepEqual(ex, rep);
});
const blank = (ym) => { const w = setup(ym + '-01'); const e = { email: 'z', name: 'Z', hours: '8', from: '', active: 'yes', auto: 'no' }; return Core.month(e, ym, [], [], Core.DEFAULTS, { date: '2028-01-01', time: '00:00' }); };
const calc = (gross, ym, o = {}, x, set) => Core.pay({ hours: '8' }, { gross, main: 'yes', ...o }, x, blank(ym), ym, { ...Core.DEFAULTS, ...set });
test('pay matches published 2026 and 2027 examples', () => {
  let r = calc(2000, '2026-06'); A.deepEqual([r.contrib, r.health, r.taxBase, r.tax, r.net, r.cost], [462, 39.36, 1035.98, 188.34, 1310.3, 2342]); // etocka.si
  r = calc(2500, '2027-01'); A.deepEqual([r.net, r.cost], [1607.36, 2927.5]); // izracunplace.si, without travel and meals
  r = calc(1481.88, '2026-06'); A.deepEqual([r.contrib, r.tax, r.net], [342.41, 101.99, 998.12]); A.ok(Math.abs(r.cost - 1751.17) < .015, r.cost); // minimum wage, lowest base
  A.equal(calc(2500, '2026-12').net, 1607.36); // December is paid in January, so on the 2027 scale
  A.ok(calc(2500, '2026-12', {}, null, { payNext: '0' }).net < 1607.36);
});
test('pay follows the records: travel, meals, reward, overtime, sick and unpaid leave', () => {
  const w = setup('2027-03-01'); w.do('h', 'paySave', { email: 'a@x.si', ym: '2027-03', gross: '2300', senior: 0, km: '20', ticket: 0, meal: '7,96', kids: 1, relief: 0, main: true, reward: '100', overtime: 4, refund: 50, deduct: 20 });
  for (const d of ['2027-03-01', '2027-03-02']) { w.at('08:00', d).do('a', 'clock', { op: 'in', mode: d.endsWith('2') ? 'wfh' : 'office' }); w.at('16:00').do('a', 'clock', { op: 'out' }); }
  w.do('h', 'leaveCreate', { email: 'a@x.si', type: 'sick', from: '2027-03-03', to: '2027-03-03' }); w.do('h', 'leaveCreate', { email: 'a@x.si', type: 'unpaid', from: '2027-03-04', to: '2027-03-04' }); w.at('09:00', '2027-04-01');
  const p = w.do('h', 'payroll', { ym: '2027-03' }).rows.find(r => r.email === 'a@x.si').r; // 23 weekdays, 184 hours, 12.50 an hour
  A.equal(p.travel, 8.4); A.equal(p.meal, 15.92); A.equal(p.sick, -20); A.equal(p.unpaid, -100); A.equal(p.overtime, 65); A.equal(p.gross, 2345); A.equal(p.payout, +(p.net + 8.4 + 15.92 + 50 - 20).toFixed(2)); A.equal(p.cost, +(2345 * 1.171 + 74.32).toFixed(2));
  for (const who of ['a', 'm']) for (const a of ['payroll', 'paySave']) code('FORBIDDEN', () => w.do(who, a, { ym: '2027-03', email: 'a@x.si' })); A.ok(!/2300/.test(JSON.stringify([w.do('a', 'boot'), w.do('m', 'team'), w.do('m', 'month', { email: 'a@x.si', ym: '2027-03' })])));
  A.equal(w.do('h', 'export', { from: '2027-03-01', to: '2027-03-31' }).pay.length, 1); A.equal(w.do('h', 'export', { from: '2027-03-02', to: '2027-03-31' }).pay.length, 0); A.ok(!/2300/.test(JSON.stringify(w.do('h', 'export', { from: '2027-04-01', to: '2027-04-30' }).log)));
});
test('a raise does not change older months, and too high travel is taxed', () => {
  const w = setup('2027-03-10'), b = { email: 'a@x.si', gross: 2000, senior: 0, km: 0, ticket: 0, meal: 0, kids: 0, relief: 0, main: true, reward: 0, overtime: 0, refund: 0, deduct: 0 }; w.do('h', 'paySave', { ...b, ym: '2027-01' }); w.do('h', 'paySave', { ...b, ym: '2027-03', gross: 2400 });
  const g = ym => w.do('h', 'payroll', { ym }).rows.find(r => r.email === 'a@x.si').r?.gross; A.deepEqual([g('2027-01'), g('2027-02'), g('2027-03')], [2000, 2000, 2400]); code('BAD_AMOUNT', () => w.do('h', 'paySave', { ...b, ym: '2027-03', gross: 'abc' }));
  w.do('a', 'clock', { op: 'in' }); w.at('16:00').do('a', 'clock', { op: 'out' }); w.do('h', 'paySave', { ...b, ym: '2027-03', gross: 2400, ticket: 200 }); const r = w.do('h', 'payroll', { ym: '2027-03' }).rows.find(r => r.email === 'a@x.si').r; A.deepEqual([r.travel, r.excess, r.gross], [140, 60, 2460]);
});
test('fixed arrangement: amount due, payments and running balance', () => {
  const w = setup('2027-01-20'), b = { email: 'a@x.si', gross: 2000, senior: 0, km: 0, ticket: 0, meal: 0, kids: 0, relief: 0, main: true, reward: 0, overtime: 0, refund: 0, deduct: 0 }, arr = ym => w.do('h', 'payroll', { ym }).rows.find(r => r.email === 'a@x.si').arr;
  w.do('h', 'paySave', { ...b, ym: '2027-01' }); A.equal(arr('2027-01'), null);
  w.do('h', 'paySave', { ...b, ym: '2027-02', fixed: 3000, costs: '100', expense: 50 }); w.at('09:00', '2027-04-05'); // payroll cost is 2342
  A.equal(arr('2027-01'), null); A.deepEqual(arr('2027-02'), { fixed: 3000, cost: 2342, costs: 150, due: 508, opening: 0, paid: 0, balance: 508 });
  A.equal(arr('2027-03').due, 558); A.equal(arr('2027-03').balance, 1066);
  w.do('h', 'payoutSave', { email: 'a@x.si', kind: 'opening', date: '2027-02-01', amount: 200, note: 'prej' }); w.do('h', 'payoutSave', { email: 'a@x.si', date: '2027-03-15', amount: '700,50', note: 'Račun 1' });
  A.equal(arr('2027-02').balance, 708); A.equal(arr('2027-03').paid, 700.5); A.equal(arr('2027-03').balance, 565.5); A.equal(arr('2027-04').balance, 1123.5); A.equal(arr('2027-06').balance, 1123.5); // future months add nothing
  const x = w.do('h', 'export', { from: '2027-02-01', to: '2027-03-31' }); A.equal(x.payouts.length, 2); A.equal(x.pay.filter(p => p.arr).at(-1).arr.balance, 565.5); A.ok(!x.log.some(l => l.action === 'payout'));
  const id = w.store.all('payouts')[1].id; code('REASON', () => w.do('h', 'payoutVoid', { id })); w.do('h', 'payoutVoid', { id, reason: 'napaka' }); A.equal(arr('2027-03').balance, 1266); A.equal(w.store.all('payouts').length, 2);
  code('BAD_AMOUNT', () => w.do('h', 'payoutSave', { email: 'a@x.si', date: '2027-03-15', amount: -5 })); code('BAD_DATES', () => w.do('h', 'payoutSave', { email: 'a@x.si', date: '2027-05-15', amount: 5 }));
  for (const who of ['a', 'm']) for (const a of ['payoutSave', 'payoutVoid']) code('FORBIDDEN', () => w.do(who, a, { email: 'a@x.si', date: '2027-03-01', amount: 5, id }));
  w.do('h', 'paySave', { ...b, ym: '2027-04', fixed: 0 }); A.equal(arr('2027-04').due, 0); A.equal(arr('2027-04').balance, 1266); // the debt stays after the arrangement ends
  w.do('h', 'paySave', { ...b, ym: '2027-03', fixed: 2000 }); A.equal(arr('2027-03').due, -342); // company spent more than agreed: lowers the balance
});
