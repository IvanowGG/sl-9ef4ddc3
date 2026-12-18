// node --test logistics/js/checks.test.mjs — order checks (day.audit, chk), labels and the change history.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from './agg.js';
import * as C from './checks.js';

const at = (hh, mm = 0) => Date.UTC(2026, 11, 15, hh - 2, mm); // EET
const s = A.settingsFrom({ restaurants: [{ id: 'a', name: 'Happy Ян Палах' }, { id: 'b', name: 'Buratta' }] });
const day = {
  date: '2026-12-15',
  orders: [
    { id: 1, chk: 3 }, { id: 2, chk: 2 }, { id: 3, chk: 1 }, { id: 4 }, { id: 5, chk: 0 },
  ],
  audit: [
    { o: 2, c: 'pay_assumed', lv: 'warn', m: 'Плащането е предположено' },
    { o: 3, c: 'pay_conflict', lv: 'error', m: 'Разминаване в плащането' },
    { o: 3, c: 'x', lv: 'warn', m: 'още нещо' },
    { o: 5, c: 'amount_unlabeled', lv: 'info', m: 'Сума без валута' },
    { o: null, c: 'day', lv: 'info', m: 'Проверени 5 поръчки' },
    { o: 1, c: 'odd', lv: 'nonsense', m: 'непознато ниво' },
  ],
};

test('badges: error > warn > checked > unknown', () => {
  const m = C.auditByOrder(day);
  const b = (id) => C.orderBadge(day.orders.find((x) => x.id === id), m.get(String(id)));
  assert.deepEqual([b(1).kind, b(1).text], ['ok', '✓ ×3']);  // unknown level counts as info
  assert.deepEqual([b(2).kind, b(2).text], ['warn', '⚠ 1']);
  assert.deepEqual([b(3).kind, b(3).text], ['error', '✖']);
  assert.match(b(3).title, /Разминаване/);
  assert.deepEqual([b(4).kind, b(4).text], ['unknown', '?']);
  assert.equal(b(5).kind, 'unknown'); // info only, never confirmed
  assert.equal(C.orderBadge({}, undefined).kind, 'unknown');
});

test('problem orders over days (old days without audit count 0)', () => {
  const p = C.problemOrders([day, { date: '2026-12-16', orders: [] }, { ...day, date: '2026-12-17' }]);
  assert.deepEqual([p.count, p.errors, p.warns], [4, 2, 2]);
  assert.deepEqual(p.days.map((x) => [x.date, x.count]), [['2026-12-17', 2], ['2026-12-15', 2]]);
  assert.deepEqual(C.problemOrders(undefined), { count: 0, errors: 0, warns: 0, days: [] });
  assert.equal(C.auditOf({ audit: 'x' }).length, 0);
});

test('labels in Bulgarian', () => {
  assert.equal(C.PAY_FROM.card, 'от картата на поръчката');
  assert.equal(C.PAY_FROM.offer, 'от списъка с курсове');
  assert.equal(C.R_FROM.current, 'текущ ресторант');
  assert.equal(C.R_FROM.redirect, 'последно пренасочване');
  assert.equal(C.payText(undefined), 'в брой');
  assert.equal(C.payText('PAID'), 'онлайн');
  assert.match(C.flagText('pay_conflict'), /плащането/);
  assert.equal(C.flagText('new_flag'), 'new flag');
});

test('change history as a timeline', () => {
  const o = {
    id: 9,
    hist: [
      { t: at(21, 14), f: 'amt', a: '23.00', b: '23.50', s: 'screen' },
      { t: at(21, 2), f: 'created', a: '', b: '', s: 'auto' },
      { t: at(21, 20), f: 'r', a: 'a', b: 'b', s: 'manual' },
      { t: at(21, 21), f: 'pay', a: 'CASH', b: 'PAID', s: 'screen' },
      { t: at(21, 40), f: 'del', a: '', b: String(at(21, 40)), s: 'gps' },
      null,
    ],
  };
  const r = C.historyRows(o, s);
  assert.deepEqual(r.map((x) => x.time), ['21:02', '21:14', '21:20', '21:21', '21:40']);
  assert.equal(r[0].text, 'създадена · автоматично');
  assert.equal(r[1].text, 'сума 23.00 → 23.50 · от екрана');
  assert.equal(r[2].text, 'ресторант Happy Ян Палах → Buratta · ръчно');
  assert.equal(r[3].text, 'плащане в брой → онлайн · от екрана');
  assert.equal(r[4].text, 'доставена: 21:40 · по GPS');
  assert.deepEqual(C.historyRows({}, s), []);
});

test('made-up order numbers ("~…") are not shown', () => {
  assert.equal(A.extNo({ ext: '~17' }), '');
  assert.equal(A.extNo({ ext: '57490' }), '57490');
  assert.equal(A.extNo({}), '');
  const r = A.orderRows({ orders: [{ id: 1, at: 5, ext: '~1' }] }, s);
  assert.equal(r[0].ext, '');
  assert.equal(A.mapPoints([{ date: 'x', orders: [{ id: 1, ext: '~1', dest: [43.2, 27.9] }] }]).deliveries[0].ext, '');
});
