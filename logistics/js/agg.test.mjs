// node --test logistics/js/agg.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as A from './agg.js';

const S = A.settingsFrom({});
const ms = (date, hh, mm = 0) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh - 2, mm); // EET
const order = (id, r, amt, pay = 'CASH', extra = {}) => ({ id, r, at: 1, amt, pay, ...extra });
const day = (date, extra = {}) => ({ date, status: 'DONE', orders: [], events: [], handedOver: {}, ...extra });

test('r2 rounds half away from zero like Calc.r2', () => {
  assert.equal(A.r2(1.005), 1.01);
  assert.equal(A.r2(0.285), 0.29);
  assert.equal(A.r2(-1.005), -1.01);
  assert.equal(A.r2(NaN), 0);
  assert.equal(Object.is(A.r2(-0.001), 0), true);
});

test('settingsFrom keeps the app defaults', () => {
  assert.equal(S.payLow, 1.33);
  assert.equal(S.payHigh, 1.99);
  assert.equal(S.tierLimit, 400);
  const s = A.settingsFrom({ payLow: 1.5, tierLimit: 10, startDate: 'bad', restaurants: [{ id: 'x', name: 'X' }, {}] });
  assert.equal(s.payLow, 1.5);
  assert.equal(s.tierLimit, 10);
  assert.equal(s.startDate, '');
  assert.equal(s.restaurants.length, 1);
});

test('km / fuel: manual and override win', () => {
  assert.equal(A.fuel(day('2026-01-01', { kmTracked: 101.234, ratePerKm: 0.2 })), 20.25);
  assert.equal(A.fuel(day('2026-01-01', { kmTracked: 100, kmManual: 50, ratePerKm: 0.2 })), 10);
  assert.equal(A.fuel(day('2026-01-01', { kmTracked: 100, fuelOverride: 7.5 })), 7.5);
});

test('pay tier counts orders earlier in the same month only (bonus orders included)', () => {
  const s = A.settingsFrom({ tierLimit: 3 });
  const days = [
    day('2026-01-30', { orders: [order(1, 'a', 0), order(2, 'a', 0)] }),
    day('2026-01-31', { orders: [order(3, 'a', 0)], bonusOrders: 1 }), // orders 3 (low) + 4 (high)
    day('2026-02-01', { orders: [order(4, 'a', 0)] }), // new month → low
  ];
  const l = new A.Ledger(days, s);
  assert.equal(l.summary(days[0]).orderPay, 2.66);
  assert.equal(l.summary(days[1]).orderPay, A.r2(1.33 + 1.99));
  assert.equal(l.summary(days[2]).orderPay, 1.33);
  assert.equal(A.tiered(0, 0, s), 0);
});

test('tips = extra cash after the count, with the carried start cash', () => {
  const s = A.settingsFrom({ startMoney: 30 });
  const d1 = day('2026-03-02', {
    orders: [order(1, 'a', 20), order(2, 'b', 10), order(3, 'a', 15, 'PAID', { tip: 2 })],
    handedOver: { a: 20 }, paper: 35, coins: 7, expenses: [{ id: 1, label: 'Храна', amount: 3 }], endedAt: ms('2026-03-02', 23),
  });
  // start 30, collected 30, handed 20, spent 3 → expected 37; counted 42 → tips 5
  const d2 = day('2026-03-03', { orders: [], paper: 32, coins: 0, endedAt: ms('2026-03-03', 23) });
  const l = new A.Ledger([d2, d1], s);
  const s1 = l.summary(d1);
  assert.equal(s1.startCash, 30);
  assert.equal(s1.tips, 5);
  assert.equal(s1.onlineTips, 2);
  assert.equal(s1.cashCollected, 30);
  assert.equal(s1.paidOnline, 15);
  assert.equal(s1.owed, 10);
  assert.equal(s1.net, A.r2(A.r2(3 * 1.33 * 0.78) + 0 + 5 - 3)); // order pay after 22 % tax; tips not taxed
  assert.equal(s1.grossNet, A.r2(3 * 1.33 + 0 + 5 - 3));
  // d2 starts with what d1 carried (42); counted 32 with nothing collected → tips −10
  assert.equal(l.summary(d2).startCash, 42);
  assert.equal(l.summary(d2).tips, -10);
});

test('a late office handover leaves the wallet after the count it followed', () => {
  const s = A.settingsFrom({ startMoney: 30 });
  const fri = day('2026-03-06', { orders: [order(1, 'a', 20)], paper: 50, coins: 0, endedAt: ms('2026-03-06', 23),
    settlements: [{ id: 1, t: ms('2026-03-09', 10), r: 'a', a: 20, p: 'OFFICE', late: true }] });
  const sat = day('2026-03-07', { paper: 30, coins: 0, endedAt: ms('2026-03-07', 23) });
  const sun = day('2026-03-08', { paper: 30, coins: 0, endedAt: ms('2026-03-08', 23) });
  const mon = day('2026-03-09', { paper: 10, coins: 0, endedAt: ms('2026-03-09', 23) });
  const l = new A.Ledger([fri, sat, sun, mon], s);
  assert.equal(l.summary(fri).tips, 0); // 50 − 30 − 20
  assert.equal(l.summary(fri).owed, 0); // settled late
  assert.equal(l.carry(fri), 50);
  assert.equal(l.carry(sun), 10); // Monday-morning office handover comes off Sunday's count
  assert.equal(l.summary(mon).startCash, 10);
  assert.equal(l.summary(mon).tips, 0);
});

test('a day not closed gives no tips; declared owed wins', () => {
  const d = day('2026-04-01', { status: 'AWAITING', cashCounted: false, orders: [order(1, 'a', 20)], declaredOwed: { a: 12 }, handedOver: { a: 5 } });
  const l = new A.Ledger([d], S);
  assert.equal(l.summary(d).tips, null);
  assert.equal(A.collected(d), 17);
  assert.deepEqual(A.owedBy(d), { a: 12 });
  assert.equal(A.pending(d), true);
  assert.deepEqual(A.owedToOffice([d, day('2026-04-02', { settled: true, orders: [order(2, 'b', 9)] })]), { a: 12 });
});

test('periods', () => {
  assert.deepEqual(A.periodRange('week', '2026-12-17', S), { from: '2026-12-14', to: '2026-12-20', label: '14.12.2026 – 20.12.2026' });
  assert.equal(A.periodRange('month', '2026-02-10', S).to, '2026-02-28');
  assert.equal(A.periodRange('month', '2028-02-10', S).to, '2028-02-29');
  assert.equal(A.periodRange('all', '2026-12-17', S, [{ date: '2026-05-01' }]).from, '2026-05-01');
  assert.equal(A.periodRange('all', '2026-12-17', { startDate: '2026-06-01' }, [{ date: '2026-05-01' }]).from, '2026-06-01');
  assert.equal(A.shiftAnchor('month', '2026-01-31', 1), '2026-02-01');
  assert.equal(A.shiftAnchor('week', '2026-01-01', -1), '2025-12-25');
  assert.equal(A.weekStart('2026-12-20'), '2026-12-14'); // Sunday → Monday before
});

test('hours of day are Sofia time; delivery times; timeline is sorted', () => {
  const d = day('2026-12-01', {
    startedAt: ms('2026-12-01', 10, 30), endedAt: ms('2026-12-01', 23),
    orders: [order(1, 'a', 10, 'CASH', { at: ms('2026-12-01', 12, 0), left: ms('2026-12-01', 12, 10), arr: ms('2026-12-01', 12, 25), del: ms('2026-12-01', 12, 28) })],
    events: [{ t: ms('2026-12-01', 11), ty: 'ENTER_ZONE', odo: 0, z: 'zz' }],
    parking: [{ in: ms('2026-12-01', 13), out: ms('2026-12-01', 13, 45) }],
  });
  assert.equal(A.hourOf(ms('2026-12-01', 12, 0)), 12);
  const h = A.byHour([d], S);
  assert.equal(h[12].orders, 1);
  assert.equal(h[12].pay, 1.33);
  const dt = A.deliveryTimes([d]);
  assert.deepEqual([dt.taken, dt.road, dt.door], [28, 18, 3]);
  const tl = A.timeline(d, S);
  assert.equal(tl[0].label, 'Начало на смяната');
  assert.equal(tl.at(-1).label, 'Край на смяната');
  assert.ok(tl.every((x, i) => i === 0 || tl[i - 1].t <= x.t));
  assert.ok(tl.some((x) => x.kind === 'parking' && x.detail === '45 мин'));
  assert.equal(A.hours(d), 12.5);
});

test('totals, best days and week compare', () => {
  const sums = [
    { date: '2026-12-07', orders: 10, bonusOrders: 0, orderPay: 13.3, km: 50, fuel: 10, tips: 5, onlineTips: 0, spent: 0, net: 28.3, cashCollected: 0, paidOnline: 0, cashOrders: 0, paidOrders: 0, bags: 0, hours: 8, owed: 0, status: 'DONE', startedAt: 1 },
    { date: '2026-12-14', orders: 20, bonusOrders: 0, orderPay: 26.6, km: 80, fuel: 16, tips: null, onlineTips: 1, spent: 2, net: 40.6, cashCollected: 0, paidOnline: 0, cashOrders: 0, paidOrders: 0, bags: 0, hours: null, owed: 3, status: 'AWAITING', startedAt: 1 },
  ];
  const t = A.totals(sums);
  assert.equal(t.days, 2);
  assert.equal(t.closed, 1);
  assert.equal(t.orders, 30);
  assert.equal(t.tips, 5);
  assert.equal(t.net, 68.9);
  const w = A.weekCompare(sums, '2026-12-17');
  assert.equal(w.cur.orders, 20);
  assert.equal(w.prev.orders, 10);
  assert.equal(A.bestDays(sums, 1)[0].date, '2026-12-14');
});

test('demo fixture: every closed day gives back the tips it was generated with (0…14 €)', () => {
  const fx = JSON.parse(readFileSync(new URL('../demo/fixture.json', import.meta.url), 'utf8'));
  let checked = 0;
  for (const [uid, days] of Object.entries(fx.days)) {
    const s = A.settingsFrom(fx.settings[uid]);
    const sums = A.summarize(days, s);
    for (const x of sums) {
      if (x.status !== 'DONE') { assert.equal(x.tips, null); continue; }
      assert.ok(x.tips >= -0.001 && x.tips <= 14.001, `${uid} ${x.date} tips ${x.tips}`);
      // Every closed day is handed over – except the ones the demo leaves open for the office / bank ledger.
      const ho = (fx.handovers?.[uid] || []).filter((h) => !h.deleted).flatMap((h) => h.days);
      const open = !x.settled && x.date > (fx.settings[uid].settledThrough || '9999') && !ho.includes(x.date);
      if (!open) assert.equal(x.owed, 0, `${uid} ${x.date} settled`);
      else assert.ok(x.owed > 0, `${uid} ${x.date} open for the ledger`);
      checked++;
    }
    const rest = A.byRestaurant(days, s);
    assert.ok(rest.every((r) => !r.name.includes('_')), 'restaurant names resolved');
    const t = A.totals(sums);
    assert.ok(t.orders > 0 && t.orderPay > 0 && t.km > 0);
    const mp = A.mapPoints(days);
    assert.ok(mp.deliveries.length === t.orders);
  }
  assert.ok(checked > 100);
});

test('phone → login e-mail (same rule as normalize_phone in SQL)', async () => {
  const { normalizePhone, phoneToEmail, prettyPhone } = await import('./phone.js');
  assert.equal(normalizePhone('0888 123 456'), '359888123456');
  assert.equal(normalizePhone('+359 888 123 456'), '359888123456');
  assert.equal(normalizePhone('00359888123456'), '359888123456');
  assert.equal(normalizePhone('888123456'), '359888123456');
  assert.equal(normalizePhone('12'), null);
  assert.equal(phoneToEmail('0888123456'), '359888123456@phone.shiftledger.app');
  assert.equal(prettyPhone('359888123456'), '+359 888 123 456');
});

test('restaurant rounding (roundOff / late rd) clears the debt like Settle.kt', () => {
  const orders = [{ r: 'a', amt: 31.01, pay: 'CASH' }, { r: 'b', amt: 31.06, pay: 'CASH' }];
  // In the shift: a took 31.00 (+0.01 rounded), b took 31.10 (−0.04).
  const d = { date: '2026-12-19', status: 'DONE', orders, handedOver: { a: 31, b: 31.1 }, roundOff: { a: 0.01, b: -0.04 } };
  assert.deepEqual(A.owedBy(d), {});
  // Late: settled after the count, rounding on the settlement.
  const late = { date: '2026-12-19', status: 'DONE', orders: [orders[0]], settlements: [{ r: 'a', a: 31, rd: 0.01, late: true, p: 'RESTAURANT' }] };
  assert.deepEqual(A.owedBy(late), {});
  // Declared debt: collected includes the rounding.
  const dec = { date: '2026-12-19', status: 'DONE', handedOver: { a: 31 }, roundOff: { a: 0.01 }, declaredOwed: { a: 5 } };
  assert.equal(A.collected(dec), 36.01);
});
