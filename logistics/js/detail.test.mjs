// node --test logistics/js/detail.test.mjs — chart axis, day detail tables and the settlement columns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from './agg.js';
import { niceScale } from './charts.js';

const ms = (date, h, m = 0) => Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+02:00`);

test('axis ticks are round and never repeat', () => {
  // the bug: max 2.66 gave labels 0, 1, 1, 2, 2 (and 2,2,1,1,0 top-down)
  assert.deepEqual(niceScale(2.66).ticks, [0, 1, 2, 3]);
  assert.deepEqual(niceScale(1.99).ticks, [0, 0.5, 1, 1.5, 2]);
  assert.equal(niceScale(1.99).decimals, 1);
  assert.deepEqual(niceScale(0).ticks, [0, 1]);
  assert.deepEqual(niceScale(0.3).ticks, [0, 0.5]);
  assert.deepEqual(niceScale(187).ticks, [0, 50, 100, 150, 200]);
  assert.deepEqual(niceScale(1234).ticks, [0, 500, 1000, 1500]);
  for (let v = 0.01; v < 5000; v *= 1.37) {
    const s = niceScale(v);
    assert.ok(s.max >= v, `max ${v}`);
    assert.ok(s.ticks.length >= 2 && s.ticks.length <= 6, `count ${v}`);
    assert.equal(new Set(s.ticks.map((t) => t.toFixed(s.decimals))).size, s.ticks.length, `distinct ${v}`);
    assert.ok([0.5, 1, 2, 5].some((m) => Math.abs(s.step / m - Math.round(s.step / m)) < 1e-9 && Number.isInteger(Math.log10(s.step / m))), `round ${v}`);
  }
});

const D = '2026-12-15';
const day = {
  date: D, status: 'DONE', startedAt: ms(D, 10), endedAt: ms(D, 14), breakMin: 0, kmTracked: 40, cashCounted: true,
  orders: [
    { id: 2, r: 'b', at: ms(D, 12), amt: 10, pay: 'PAID', del: ms(D, 12, 30), tip: 1.5 },
    { id: 1, r: 'a', at: ms(D, 10, 30), left: ms(D, 10, 40), arr: ms(D, 10, 55), del: ms(D, 11), amt: 25.5, pay: 'CASH', ext: '123', cust: 'Иван', addr: 'ул. Опълченска 5', bags: 2, leg: 3.14 },
    { id: 3, r: 'a', at: ms(D, 13), amt: 8 },
  ],
  events: [
    { t: ms(D, 10, 20), ty: 'ARRIVE_RESTAURANT', r: 'a' }, { t: ms(D, 10, 40), ty: 'LEAVE_RESTAURANT', r: 'a' },
    { t: ms(D, 11, 50), ty: 'ARRIVE_RESTAURANT', r: 'b' }, { t: ms(D, 11, 55), ty: 'LEAVE_RESTAURANT', r: 'b' },
    { t: ms(D, 12, 50), ty: 'ARRIVE_RESTAURANT', r: 'a' }, { t: ms(D, 13, 0), ty: 'LEAVE_RESTAURANT', r: 'a' },
  ],
  parking: [{ in: ms(D, 13, 30), out: ms(D, 13, 45), al: true }, { in: ms(D, 11, 10) }],
  settlements: [
    { id: 1, t: ms('2026-12-16', 9), r: 'a', a: 20, p: 'RESTAURANT', late: true, n: '' },
    { id: 2, t: ms('2026-12-17', 0, 30), r: 'a', a: 5.5, p: 'BANK', late: true, n: '' },
  ],
};
const s = A.settingsFrom({ restaurants: [{ id: 'a', name: 'Севастопол' }, { id: 'b', name: 'Морска' }] });

test('orders table: sorted, times and minutes, missing → null', () => {
  const r = A.orderRows(day, s);
  assert.deepEqual(r.map((x) => x.id), [1, 2, 3]);
  const o = r[0];
  assert.equal(o.restaurant, 'Севастопол');
  assert.equal(o.ext, '123');
  assert.equal(o.pay, 'CASH');
  assert.equal(o.bags, 2);
  assert.equal(o.leg, 3.1);
  assert.deepEqual([o.toLeft, o.road, o.door, o.total], [10, 15, 5, 30]);
  assert.equal(r[1].pay, 'PAID');
  assert.equal(r[1].tip, 1.5);
  assert.deepEqual([r[1].toLeft, r[1].road, r[1].door, r[1].total], [null, null, null, 30]);
  assert.equal(r[2].pay, 'CASH'); // missing pay = cash (like the app)
  assert.deepEqual([r[2].del, r[2].total, r[2].bags, r[2].tip], [null, null, null, null]);
});

test('day stats: €/h, orders/h, km/order, busy and idle time', () => {
  const l = new A.Ledger([day], s);
  const x = l.summary(day);
  const st = A.dayStats(day, x);
  assert.equal(st.hours, 4);
  assert.equal(st.perHour, A.r2(x.net / 4));
  assert.equal(st.ordersPerHour, 0.8);
  assert.equal(st.kmPerOrder, 13.3);
  assert.equal(st.busyMin, 60);
  assert.equal(st.idleMin, 180);
  assert.equal(st.avgGapMin, 60); // 11:00 delivered → 12:00 next
  const none = A.dayStats({ date: D, orders: [] }, { hours: null, orders: 0, bonusOrders: 0, km: 0, net: 0 });
  assert.deepEqual([none.perHour, none.ordersPerHour, none.kmPerOrder, none.idleMin, none.avgGapMin], [null, null, null, null, null]);
});

test('parking and restaurant waits', () => {
  const p = A.parkingRows(day);
  assert.deepEqual(p.map((x) => [x.min, x.alarm]), [[null, false], [15, true]]);
  const r = A.restaurantTimes([day], s);
  assert.deepEqual(r.map((x) => [x.name, x.visits, x.avgWait, x.maxWait, x.avgToLeft]), [
    ['Севастопол', 2, 15, 20, 10], ['Морска', 1, 5, 5, null]]);
});

test('settled at the restaurant later is not "at the office"; bank is shown as bank; Sofia dates', () => {
  const r = A.byRestaurant([day], s).find((x) => x.id === 'a');
  assert.equal(r.cash, 33.5);
  assert.equal(r.handed, 20);     // later at the restaurant
  assert.equal(r.lateRest, 20);
  assert.equal(r.late, 5.5);      // bank / office only
  assert.equal(r.owed, 8);
  const hist = A.settlementHistory([day], s);
  assert.deepEqual(hist.map((x) => x.place), ['банка', 'ресторант']);
  assert.equal(A.sofiaDate(ms('2026-12-17', 0, 30)), '2026-12-17'); // 22:30 UTC the day before
  assert.ok(A.timeline(day, s).some((e) => e.label === 'Внесено в банка'));
});
