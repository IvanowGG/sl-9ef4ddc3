// node --test logistics/js/settle.test.mjs — restaurant icons / deadlines and the per-restaurant settlement of a day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from './rest.js';
import { settleRows, STATUS } from './settle.js';

const at = (date, hh, mm = 0) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh - 2, mm); // EET

test('brand: own field first, then guessed from the name, else a letter', () => {
  assert.equal(R.brandOf({ id: 'x', name: 'Нещо', brand: 'burrata' }), 'burrata');
  assert.equal(R.brandOf({ id: 'x', name: 'Happy Ян Палах', brand: '' }), 'happy');
  assert.equal(R.brandOf({ id: 'x', name: 'Хепи Морска' }), 'happy');
  assert.equal(R.brandOf({ id: 'x', name: 'Buratta Морска гара' }), 'burrata');
  assert.equal(R.brandOf({ id: 'x', name: 'Бурата' }), 'burrata');
  assert.equal(R.brandOf({ id: 'x', name: 'Captain Cook' }), 'captain_cook');
  assert.equal(R.brandOf({ id: 'x', name: 'Капитан Кук' }), 'captain_cook');
  assert.equal(R.brandOf({ id: 'x', name: 'Пицария Мария', brand: 'unknown' }), '');
  assert.equal(R.brandOf(null), '');
  const img = R.iconSpec({ id: 'a', name: 'Happy Севастопол' });
  assert.deepEqual([img.kind, img.src], ['img', 'img/rest_happy.png']);
  const l = R.iconSpec({ id: 'p', name: '  пицария' });
  assert.equal(l.kind, 'letter');
  assert.equal(l.letter, 'П');
  assert.match(l.color, /^#[0-9a-f]{6}$/);
  assert.equal(R.iconSpec({ id: 'p', name: 'Пицария' }).color, R.iconSpec({ id: 'p', name: 'друго' }).color); // colour by id: stable
  assert.equal(R.findRestaurant([{ id: 'a', name: 'A' }], 'zz').name, 'zz');
});

test('until: own value, else 23:50', () => {
  assert.equal(R.untilOf({ until: 1395 }), 1395);
  assert.equal(R.untilOf({}), 1430);
  assert.equal(R.untilOf({ until: 'x' }), 1430);
  assert.equal(R.minText(1395), '23:15');
  assert.equal(R.minText(600), '10:00');
});

const D = '2026-12-15';
const rests = [
  { id: 'yp', name: 'Happy Ян Палах', until: 1395, brand: 'happy' },
  { id: 'mg', name: 'Happy Морска гара' },
  { id: 'bu', name: 'Buratta' },
  { id: 'cc', name: 'Captain Cook' },
  { id: 'sv', name: 'Happy Севастопол' },
];
const o = (id, r, amt, pay = 'CASH') => ({ id, r, at: at(D, 12), amt, pay });
const day = {
  date: D, status: 'DONE',
  orders: [o(1, 'yp', 20), o(2, 'yp', 5.5), o(3, 'mg', 10), o(4, 'bu', 12), o(5, 'cc', 8), o(6, 'sv', 30), o(7, 'sv', 9, 'PAID'), o(8, 'xx', 4)],
  handedOver: { yp: 25.5 },
  settlements: [
    { id: 1, t: at(D, 22, 40), r: 'yp', a: 25.5, p: 'RESTAURANT', late: false },
    { id: 2, t: at('2026-12-16', 11), r: 'sv', a: 30, p: 'OFFICE', late: true },
    { id: 3, t: at('2026-12-16', 12), r: 'xx', a: 4, p: 'BANK', late: true },
  ],
  restClosed: { mg: at(D, 21, 30) },
};

test('settlement rows: every status', () => {
  const rows = settleRows(day, rests, at(D, 23, 30)); // after 23:15 (Ян Палах), before 23:50 (the others)
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.deepEqual(rows.map((r) => r.id), ['sv', 'yp', 'bu', 'mg', 'cc', 'xx']); // most cash first; PAID not counted
  assert.equal(by.sv.cash, 30);
  assert.deepEqual([by.yp.status, by.yp.statusText, by.yp.handed, by.yp.handedAt, by.yp.untilText, by.yp.toOffice],
    ['RESTAURANT', STATUS.RESTAURANT, 25.5, at(D, 22, 40), 'до 23:15', false]);
  assert.deepEqual([by.mg.status, by.mg.closedAt, by.mg.owed, by.mg.toOffice], ['CLOSED', at(D, 21, 30), 10, true]);
  assert.deepEqual([by.bu.status, by.bu.untilText, by.bu.deadline], ['WAITING', 'до 23:50', at(D, 23, 50)]);
  assert.equal(by.sv.status, 'OFFICE');
  assert.equal(by.sv.office, 30);
  assert.equal(by.xx.status, 'BANK');
  assert.equal(by.xx.name, 'xx');
  const later = settleRows(day, rests, at('2026-12-16', 0, 5));
  assert.equal(later.find((r) => r.id === 'bu').status, 'MISSED');
  assert.equal(later.find((r) => r.id === 'bu').statusText, 'Изпуснат срок – към офиса');
  assert.equal(later.find((r) => r.id === 'mg').status, 'CLOSED'); // closed wins over the deadline
});

test('Ян Палах misses at 23:15 when nothing was handed over', () => {
  const d = { date: D, status: 'ACTIVE', orders: [o(1, 'yp', 20)] };
  assert.equal(settleRows(d, rests, at(D, 23, 14))[0].status, 'WAITING');
  assert.equal(settleRows(d, rests, at(D, 23, 16))[0].status, 'MISSED');
});

test('later at the restaurant, settled day, declared amounts, old days without the new fields', () => {
  const late = { date: D, status: 'DONE', orders: [o(1, 'mg', 10)], settlements: [{ id: 1, t: at('2026-12-16', 10), r: 'mg', a: 10, p: 'RESTAURANT', late: true }] };
  const r = settleRows(late, rests, at('2026-12-17', 0))[0];
  assert.deepEqual([r.status, r.handed, r.lateRest, r.owed], ['RESTAURANT', 10, 10, 0]);
  const settled = { date: D, status: 'DONE', settled: true, orders: [o(1, 'mg', 10)] };
  assert.equal(settleRows(settled, rests, at('2026-12-17', 0))[0].status, 'OFFICE');
  const declared = { date: D, status: 'DONE', orders: [], handedOver: { mg: 5 }, declaredOwed: { mg: 7 } };
  const dr = settleRows(declared, [], at(D, 12))[0];
  assert.deepEqual([dr.cash, dr.handed, dr.owed, dr.until], [12, 5, 7, 1430]);
  assert.deepEqual(settleRows({ date: D, orders: [o(1, 'mg', 0)] }, rests), []);
  assert.deepEqual(settleRows(null, rests), []);
});
