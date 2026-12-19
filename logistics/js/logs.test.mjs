// node --test logistics/js/logs.test.mjs — the Logs tab: server events, the day's change log, order history and checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from './agg.js';
import * as L from './logs.js';
import { setLang } from './i18n.js';

const at = (d, hh, mm = 0) => Date.UTC(2026, 11, d, hh - 2, mm); // EET
const names = { u1: 'Иван Иванов', ad: 'Админ Админов', t1: 'Екип Север' };
const name = (id) => names[id] || '';
const team = (id) => names[id] || '';
const s = A.settingsFrom({ restaurants: [{ id: 'a', name: 'Happy Ян Палах' }] });
const day = {
  date: '2026-12-15',
  orders: [
    { id: 1, ext: '4411', at: at(15, 12), hist: [{ t: at(15, 12), f: 'created', a: '', b: '4411', s: 'auto' }, { t: at(15, 12, 5), f: 'amt', a: '23.00', b: '23.50', s: 'screen' }] },
    { id: 2, at: at(15, 13) },
  ],
  audit: [
    { o: 1, c: 'pay_conflict', lv: 'error', m: 'разминаване', me: 'conflict' },
    { o: 2, c: 'x', lv: 'info', m: 'дреболия' },
    { o: null, c: 'summary', lv: 'info', m: 'Проверени 2 поръчки' },
  ],
  chg: [
    { t: at(15, 22), a: 'CASH', f: 'Cash', o: '10.00', n: '12.50', note: 'клиентът даде повече', s: 'MANUAL' },
    { t: at(15, 22, 1), a: 'DAY', f: 'Km', o: '', n: '88', note: '', s: 'GPS' },
    { t: 'bad' },
  ],
};

test('server events become readable lines in both languages', () => {
  setLang('bg');
  const ev = (kind, data, extra = {}) => L.eventEntry({ id: 1, at: '2026-12-15T10:00:00Z', kind, subject: 'u1', actor: 'ad', data, ...extra }, { name, team });
  assert.equal(ev('admin.approve', { name: 'Иван Иванов' }).text, 'Одобрен: Иван Иванов');
  assert.equal(ev('admin.approve', {}).cat, 'admin');
  assert.equal(ev('admin.member', { role: ['driver', 'lead'], team: [null, 't1'], approved: [true, true] }).text, 'Иван Иванов: роля шофьор → бригадир, екип без екип → Екип Север');
  assert.equal(ev('day.upload', { day: '2026-12-15', status: 'DONE', orders: 14, count: 3, app_version: '2.7' }).text, 'Ден 2026-12-15 обновен · затворен · 14 поръчки · 3 качвания · v2.7');
  const del = ev('day.delete', { day: '2026-12-14', orders: 2 });
  assert.equal(del.lv, 'warn');
  assert.equal(del.day, '2026-12-14');
  assert.equal(ev('settings.change', { keys: { payLow: [1.33, 1.4], zones: 'changed' } }).text, 'Настройки: Цена/поръчка 1.33 → 1.4, Зони');
  assert.equal(ev('handover.delete', { given: 2100, reason: 'грешна сума' }).text, 'Изтрит отчет 2100.00 €: грешна сума');
  assert.equal(ev('release.publish', { version: '2.7', required: true }, { subject: null }).cat, 'app');
  assert.equal(ev('admin.egn_reveal', {}).text, 'ЕГН разкрито: Иван Иванов');
  assert.equal(ev('unknown.kind', {}).text, 'unknown.kind');
  setLang('en');
  assert.equal(ev('admin.decline', { name: 'Ivan' }).text, 'Declined: Ivan');
  assert.equal(ev('profile.prefs', { vehicle: ['own_car', 'bike'], lang: ['bg', 'bg'] }).text, 'Profile: vehicle own car → bike');
  setLang('bg');
  assert.equal(L.eventEntry({ kind: 'x', at: 'not a date' }), null);
  assert.equal(L.eventEntry(null), null);
});

test('a day gives its change log (with notes), order history and checks', () => {
  setLang('bg');
  const chg = L.changeEntries(day, 'u1');
  assert.equal(chg.length, 2);
  assert.equal(chg[0].cat, 'money');
  assert.equal(chg[0].text, 'Пари · Cash: 10.00 → 12.50');
  assert.equal(chg[0].note, 'клиентът даде повече');
  assert.equal(chg[0].src, 'ръчно');
  assert.equal(chg[1].text, 'Ден · Km: 88');
  assert.equal(chg[1].cat, 'changes');

  const ord = L.orderEntries(day, s, 'u1');
  assert.deepEqual(ord.map((e) => e.text), ['#4411 · приета', '#4411 · сума 23.00 → 23.50']);

  const chk = L.checkEntries(day, 'u1');
  assert.deepEqual(chk.map((e) => [e.lv, e.text]), [['error', '#4411 · разминаване'], ['info', 'денят · Проверени 2 поръчки']]);
  assert.equal(chk[0].at, at(15, 12)); // at the order's time
});

test('everything merged newest first; handovers only when the server has no event log', () => {
  const ho = [{ id: 'h1', at: at(15, 16), method: 'OFFICE', given: 100, change: 0, days: ['2026-12-15'], note: '', deleted: true, deletedReason: 'грешка', by: 'ad' }];
  const withEvents = L.buildLogs({ events: [{ id: 9, at: new Date(at(16, 9)).toISOString(), kind: 'day.upload', subject: 'u1', data: { day: '2026-12-15' } }], days: [day], settings: s, handovers: ho, subject: 'u1', name, team });
  assert.equal(withEvents[0].kind, 'day.upload');
  assert.ok(withEvents.every((e, i, a) => i === 0 || a[i - 1].at >= e.at));
  assert.equal(withEvents.filter((e) => e.cat === 'money' && e.kind.startsWith('handover')).length, 0);
  const noServer = L.buildLogs({ events: null, days: [day], settings: s, handovers: ho, subject: 'u1', name, team });
  assert.deepEqual(noServer.filter((e) => e.kind.startsWith('handover')).map((e) => e.kind).sort(), ['handover.add', 'handover.delete']);
});

test('filters: category, Sofia dates, warnings only, text (also notes and names)', () => {
  const all = L.buildLogs({ events: [{ id: 1, at: '2026-12-10T08:00:00Z', kind: 'admin.approve', subject: 'u1', actor: 'ad', data: {} }], days: [day], settings: s, subject: 'u1', name, team });
  assert.ok(L.filterLogs(all, { cats: new Set(['admin']) }).every((e) => e.cat === 'admin'));
  assert.equal(L.filterLogs(all, { from: '2026-12-15', to: '2026-12-15' }).some((e) => e.kind === 'admin.approve'), false);
  assert.equal(L.filterLogs(all, { to: '2026-12-10' }).length, 1);
  assert.ok(L.filterLogs(all, { lv: 'warn' }).every((e) => e.lv !== 'info'));
  assert.equal(L.filterLogs(all, { q: 'ДАДЕ ПОВЕЧЕ' }).length, 1);
  assert.equal(L.filterLogs(all, { q: 'иванов', name }).length, all.length); // the person's name is searched too
  assert.equal(L.filterLogs(all, { q: 'админ', name }).length, 1); // and who did it
  const counts = L.countByCat(all);
  assert.equal(counts.admin, 1);
  assert.equal(counts.orders, 2);
});

test('groups by day, periods and CSV', () => {
  const all = L.buildLogs({ days: [day], settings: s, subject: 'u1' });
  const g = L.groupByDate(all);
  assert.equal(g.length, 1);
  assert.equal(g[0].date, '2026-12-15');
  assert.equal(L.periodFrom('7', '2026-12-19'), '2026-12-13');
  assert.equal(L.periodFrom('30', '2026-12-19'), '2026-11-20');
  assert.equal(L.periodFrom('all', '2026-12-19'), '');
  const csv = L.toCsv(all.slice(0, 1), name);
  assert.ok(csv.startsWith('﻿"Дата";"Час"'));
  assert.ok(csv.includes('"Иван Иванов"'));
});
