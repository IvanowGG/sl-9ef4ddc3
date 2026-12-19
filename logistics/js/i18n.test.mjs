// node --test logistics/js/i18n.test.mjs — the language switch: Bulgarian by default, English labels of the pure
// helpers (checks, settle, office, handover, periods, timeline, dom formatting) and the audit `me` fallback.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lang, locale, setLang, tr, bi, onLang, plural } from './i18n.js';
import * as A from './agg.js';
import * as C from './checks.js';
import { settleRows, STATUS } from './settle.js';
import * as O from './office.js';
import { MODES } from './handover.js';
import { dateBg, weekday, hm, ROLE, STATUS as DAY_STATUS } from './dom.js';

afterEach(() => setLang('bg'));

const at = (date, hh, mm = 0) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh - 2, mm); // EET

test('default is Bulgarian in node (no localStorage), setLang / tr / bi / listeners', () => {
  assert.equal(lang(), 'bg');
  assert.equal(locale(), 'bg-BG');
  assert.equal(tr('Ден', 'Day'), 'Ден');
  const L = bi({ a: ['едно', 'one'] });
  assert.equal(L.a, 'едно');
  let seen = null;
  const off = onLang((l) => { seen = l; });
  setLang('en');
  assert.equal(seen, 'en');
  assert.equal(lang(), 'en');
  assert.equal(locale(), 'en-GB');
  assert.equal(tr('Ден', 'Day'), 'Day');
  assert.equal(tr('Само български'), 'Само български'); // no English → Bulgarian
  assert.equal(L.a, 'one');
  assert.deepEqual(Object.keys(L), ['a']);
  assert.throws(() => { 'use strict'; L.a = 'x'; });
  setLang('xx'); // anything else → bg
  assert.equal(lang(), 'bg');
  off();
  setLang('en');
  assert.equal(seen, 'bg'); // unsubscribed
  assert.equal(plural(1, 'ден', 'дни', 'day', 'days'), 'day');
  assert.equal(plural(3, 'ден', 'дни', 'day', 'days'), 'days');
});

test('checks labels in English', () => {
  setLang('en');
  assert.equal(C.PAY_FROM.card, 'from the order card');
  assert.equal(C.PAY_FROM.offer, 'from the offer list');
  assert.equal(C.R_FROM.current, 'current restaurant');
  assert.equal(C.R_FROM.redirect, 'last redirect');
  assert.equal(C.LEVEL.error, 'error');
  assert.equal(C.LEVEL.warn, 'warning');
  assert.equal(C.payText(undefined), 'cash');
  assert.equal(C.payText('PAID'), 'online');
  assert.equal(C.payText('XYZ'), 'XYZ');
  assert.match(C.flagText('pay_conflict'), /payment conflict/);
  assert.equal(C.flagText('new_flag'), 'new flag');
  assert.equal(C.flagText('toString'), 'toString'); // no prototype keys
  assert.equal(C.orderBadge({ chk: 2 }, undefined).title, 'the order card was read and matched 2 times');
  assert.equal(C.orderBadge({}, undefined).title, 'not confirmed by the order card');
});

test('change history in English', () => {
  setLang('en');
  const s = A.settingsFrom({ restaurants: [{ id: 'a', name: 'Happy Ян Палах' }, { id: 'b', name: 'Buratta' }] });
  const r = C.historyRows({ hist: [
    { t: 1, f: 'created', a: '', b: '', s: 'auto' },
    { t: 2, f: 'amt', a: '23.00', b: '23.50', s: 'screen' },
    { t: 3, f: 'r', a: 'a', b: 'b', s: 'manual' },
    { t: 4, f: 'pay', a: 'CASH', b: 'PAID', s: 'gps' },
  ] }, s);
  assert.deepEqual(r.map((x) => x.text), [
    'created · automatic',
    'amount 23.00 → 23.50 · from the screen',
    'restaurant Happy Ян Палах → Buratta · manual', // restaurant names are data: never translated
    'payment cash → online · by GPS',
  ]);
});

test('audit: English shows `me`, old days (only `m`) fall back to Bulgarian', () => {
  const day = { audit: [
    { o: 1, c: 'pay_assumed', lv: 'warn', m: 'плащането е предположено', me: 'the payment was assumed' },
    { o: 2, c: 'pay_conflict', lv: 'error', m: 'разминаване в плащането' },
    { o: null, c: 'summary', lv: 'info', m: '', me: '' },
  ] };
  assert.deepEqual(C.auditOf(day).map((a) => a.m), ['плащането е предположено', 'разминаване в плащането', 'summary']);
  setLang('en');
  assert.deepEqual(C.auditOf(day).map((a) => a.m), ['the payment was assumed', 'разминаване в плащането', 'summary']);
  assert.equal(C.auditMsg({ m: 'само м' }), 'само м');
  const byOrder = C.auditByOrder(day);
  assert.equal(C.orderBadge({}, byOrder.get('1')).title, 'the payment was assumed');
});

test('settle status texts in English', () => {
  setLang('en');
  assert.deepEqual({ ...STATUS }, {
    RESTAURANT: 'Handed in at the restaurant', CLOSED: 'Closed – to the office', MISSED: 'Deadline missed – to the office',
    OFFICE: 'Handed in at the office', BANK: 'Deposited at the bank', WAITING: 'Waiting',
  });
  const D = '2026-12-15';
  const day = {
    date: D, status: 'DONE',
    orders: [{ id: 1, r: 'yp', at: at(D, 12), amt: 20, pay: 'CASH' }, { id: 2, r: 'mg', at: at(D, 12), amt: 10, pay: 'CASH' }],
    restClosed: { mg: at(D, 21, 30) },
  };
  const rows = settleRows(day, [{ id: 'yp', name: 'Happy Ян Палах', until: 1395 }, { id: 'mg', name: 'Happy Морска гара' }], at(D, 23, 30));
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.yp.statusText, 'Deadline missed – to the office');
  assert.equal(by.yp.untilText, 'until 23:15');
  assert.equal(by.mg.statusText, 'Closed – to the office');
  setLang('bg');
  assert.equal(settleRows(day, [], at(D, 12))[0].untilText, 'до 23:50');
  assert.equal(STATUS.WAITING, 'Чака');
});

test('office status and deadline in English', () => {
  setLang('en');
  const open = O.officeStatus(at('2026-12-15', 12), 600, 1020);
  assert.equal(open.hours, 'Mon–Fri 10:00–17:00');
  assert.equal(O.officeStatus(at('2026-12-15', 8), 600, 1020).nextOpenText, 'today 10:00');
  assert.equal(O.officeStatus(at('2026-12-15', 18), 600, 1020).nextOpenText, 'tomorrow 10:00');
  assert.equal(O.officeStatus(at('2026-12-18', 17, 30), 600, 1020).nextOpenText, 'Monday 21/12 10:00');
  assert.equal(O.officeDeadline('2026-12-15', 1020).text, 'Wed 16/12 17:00');
  setLang('bg');
  assert.equal(O.officeDeadline('2026-12-15', 1020).text, 'ср 16.12 17:00');
});

test('handover modes, periods, timeline and dom formatting in English', () => {
  setLang('en');
  assert.deepEqual(Object.values(MODES), ['At the restaurants', 'At the office', 'Bank (ATM deposit)']);
  const S = A.settingsFrom(null);
  assert.equal(A.periodRange('month', '2026-12-17', S).label, 'December 2026');
  assert.equal(A.periodRange('week', '2026-12-17', S).label, '14/12/2026 – 20/12/2026');
  assert.equal(A.periodRange('all', '2026-12-17', { startDate: '2026-10-01' }).label, 'since 01/10/2026');
  assert.equal(A.PLACE.OFFICE, 'office');
  const tl = A.timeline({ date: '2026-12-15', startedAt: at('2026-12-15', 10), endedAt: at('2026-12-15', 20), autoStopped: true,
    orders: [{ id: 1, r: 'x', at: at('2026-12-15', 11), del: at('2026-12-15', 11, 30), amt: 12, pay: 'PAID', cust: 'Иван' }],
    settlements: [{ t: at('2026-12-15', 19), r: 'x', a: 12, p: 'BANK', late: true }] }, S);
  assert.deepEqual(tl.map((e) => e.label), ['Shift start', 'Order №1 taken', 'Order №1 delivered', 'Deposited at the bank', 'Shift end (automatic)']);
  assert.equal(tl[1].detail, 'x · paid 12.00');
  assert.equal(tl[2].detail, 'Иван'); // customer name: data
  assert.equal(tl[3].detail, 'x · 12.00 · late');
  assert.equal(dateBg('2026-12-05'), '05/12/2026');
  assert.equal(weekday('2026-12-15'), 'Tue');
  assert.equal(hm(1.999), '2 h 00 min');
  assert.equal(ROLE.lead, 'Team lead');
  assert.equal(DAY_STATUS.AWAITING, 'awaiting report');
  setLang('bg');
  assert.equal(A.periodRange('month', '2026-12-17', S).label, 'декември 2026');
  assert.equal(dateBg('2026-12-05'), '5.12.2026');
  assert.equal(weekday('2026-12-15'), 'вт');
  assert.equal(hm(1.999), '2 ч 00 мин');
});
