// The "Logs" tab: every kind of log in one list, newest first.
//   server events (public.event_log, migration 0006): registrations, approvals, roles/teams, ЕГН reveals, day
//     uploads / deletes, settings changes, handovers, app releases;
//   from the uploaded days: the app's change log with the driver's notes (day.chg, app 2.7+), the change history of
//     every order (order.hist) and the order checks (day.audit);
//   handovers from public.handovers when the server has no event log yet.
// Pure — tested by logs.test.mjs. Every field is optional (old days / old servers don't have them).
import { fmtTime, sofiaDate } from './agg.js';
import { auditOf, historyRows } from './checks.js';
import { bi, tr } from './i18n.js';

/** Categories, in the order of the filter chips. */
export const CATS = ['admin', 'account', 'sync', 'changes', 'orders', 'checks', 'money', 'settings', 'app'];
export const CAT = bi({
  admin: ['Админ', 'Admin'], account: ['Профил', 'Account'], sync: ['Качване', 'Uploads'], changes: ['Промени в приложението', 'App changes'],
  orders: ['Поръчки', 'Orders'], checks: ['Проверки', 'Checks'], money: ['Пари', 'Money'], settings: ['Настройки', 'Settings'],
  app: ['Версии', 'Versions'],
});
const KIND_CAT = {
  'profile.registered': 'account', 'profile.edit': 'account', 'profile.prefs': 'account',
  'admin.approve': 'admin', 'admin.decline': 'admin', 'admin.member': 'admin', 'admin.egn_reveal': 'admin',
  'day.create': 'sync', 'day.upload': 'sync', 'day.delete': 'sync',
  'settings.change': 'settings', 'handover.add': 'money', 'handover.delete': 'money', 'release.publish': 'app',
};
const AREA_CAT = { CASH: 'money', TIPS: 'money', FUEL: 'money', SETTINGS: 'settings' };
export const AREA = bi({
  DAY: ['Ден', 'Day'], CASH: ['Пари', 'Cash'], ORDER: ['Поръчка', 'Order'], TIPS: ['Бакшиши', 'Tips'], SCHEDULE: ['График', 'Schedule'],
  FUEL: ['Гориво', 'Fuel'], SETTINGS: ['Настройки', 'Settings'], ZONE: ['Зони', 'Zones'], SHIFT: ['Смяна', 'Shift'],
});
export const SRC = bi({ MANUAL: ['ръчно', 'by hand'], AUTO: ['приложението', 'the app'], MCP: ['от Happy', 'from Happy'], GPS: ['по GPS', 'by GPS'] });
const ROLE = bi({ admin: ['администратор', 'administrator'], office: ['офис', 'office'], lead: ['бригадир', 'team lead'], driver: ['шофьор', 'driver'] });
const VEH = bi({ own_car: ['собствена кола', 'own car'], company_car: ['служебна кола', 'company car'], bike: ['мотор', 'bike'] });
const STATUS = bi({ ACTIVE: ['на смяна', 'on shift'], AWAITING: ['чака отчет', 'awaiting report'], DONE: ['затворен', 'closed'] });
const METHOD = bi({ OFFICE: ['в офиса', 'at the office'], BANK: ['в банка', 'at the bank'] });
const has = (o, k) => o != null && Object.hasOwn(o, k);
const str = (v) => (v == null || v === '' ? '—' : String(v));
const pair = (v) => (Array.isArray(v) && v.length === 2 ? v : null);
const changed = (v) => { const p = pair(v); return p && String(p[0] ?? '') !== String(p[1] ?? '') ? p : null; };
const money = (v) => (Number.isFinite(+v) ? `${(+v).toFixed(2)} €` : '—');
const ms = (v) => (typeof v === 'number' ? v : Date.parse(v));

/** Settings keys people can read (the rest show as they are). */
const SETTING = bi({
  payLow: ['Цена/поръчка', 'Per order'], payHigh: ['Цена след лимита', 'After the limit'], tierLimit: ['Лимит', 'Limit'],
  bikePayLow: ['Мотор: цена/поръчка', 'Bike: per order'], bikePayHigh: ['Мотор: след лимита', 'Bike: after the limit'],
  fuelPerKm: ['Гориво €/км', 'Fuel €/km'], salaryTaxPct: ['Данък заплата %', 'Salary tax %'], fuelTaxPct: ['Данък гориво %', 'Fuel tax %'],
  vehicle: ['Превоз', 'Vehicle'], uiLanguage: ['Език', 'Language'], settleMode: ['Отчет', 'Settlement'], settledThrough: ['Отчетено до', 'Settled through'],
  restaurants: ['Ресторанти', 'Restaurants'], zones: ['Зони', 'Zones'], startDate: ['Начална дата', 'Start date'],
});
const settingName = (k) => (has(SETTING, k) ? SETTING[k] : k);

/**
 * One server event → a log line.
 * ctx: { name(id) → person's name or '', team(id) → team name or '' }
 */
export function eventEntry(e, ctx = {}) {
  if (!e || typeof e !== 'object' || !e.kind) return null;
  const at = ms(e.at);
  if (!Number.isFinite(at)) return null;
  const d = e.data && typeof e.data === 'object' ? e.data : {};
  const name = (id) => (id && ctx.name?.(id)) || (id ? tr('непознат', 'unknown') : tr('системата', 'the system'));
  const team = (id) => (id ? ctx.team?.(id) || '?' : tr('без екип', 'no team'));
  const who = d.name || name(e.subject);
  let text, lv = 'info';
  switch (e.kind) {
    case 'profile.registered':
      text = tr(`Регистрация: ${who} (${has(ROLE, d.role) ? ROLE[d.role] : str(d.role)})`, `Registered: ${who} (${has(ROLE, d.role) ? ROLE[d.role] : str(d.role)})`)
        + (d.approved === false ? tr(' – чака одобрение', ' – waiting for approval') : '');
      break;
    case 'admin.approve': text = tr(`Одобрен: ${who}`, `Approved: ${who}`); break;
    case 'admin.decline': text = tr(`Отказан: ${who}`, `Declined: ${who}`); lv = 'warn'; break;
    case 'admin.member': {
      const parts = [];
      const r = changed(d.role); if (r) parts.push(tr('роля ', 'role ') + r.map((x) => (has(ROLE, x) ? ROLE[x] : str(x))).join(' → '));
      const t = changed(d.team); if (t) parts.push(tr('екип ', 'team ') + t.map(team).join(' → '));
      const a = changed(d.approved); if (a) parts.push(a[1] ? tr('одобрен', 'approved') : tr('одобрението е спряно', 'approval removed'));
      text = `${name(e.subject)}: ${parts.join(', ') || tr('промяна', 'changed')}`;
      break;
    }
    case 'admin.egn_reveal': text = tr(`ЕГН разкрито: ${name(e.subject)}`, `EGN revealed: ${name(e.subject)}`); lv = 'warn'; break;
    case 'profile.edit': {
      const parts = [];
      const n = changed(d.name); if (n) parts.push(n.map(str).join(' → '));
      const p = changed(d.phone); if (p) parts.push(tr('телефон ', 'phone ') + p.map(str).join(' → '));
      text = tr('Профил: ', 'Profile: ') + (parts.join(', ') || '—');
      break;
    }
    case 'profile.prefs': {
      const parts = [];
      const v = changed(d.vehicle); if (v) parts.push(tr('превоз ', 'vehicle ') + v.map((x) => (has(VEH, x) ? VEH[x] : str(x))).join(' → '));
      const l = changed(d.lang); if (l) parts.push(tr('език ', 'language ') + l.map((x) => str(x).toUpperCase()).join(' → '));
      text = tr('Профил: ', 'Profile: ') + (parts.join(', ') || '—');
      break;
    }
    case 'day.create':
    case 'day.upload': {
      const st = has(STATUS, d.status) ? ` · ${STATUS[d.status]}` : '';
      const n = Number.isFinite(+d.orders) ? tr(` · ${d.orders} поръчки`, ` · ${d.orders} orders`) : '';
      const v = d.app_version ? ` · v${d.app_version}` : '';
      const c = +d.count > 1 ? tr(` · ${d.count} качвания`, ` · ${d.count} uploads`) : '';
      text = (e.kind === 'day.create' ? tr(`Нов ден ${str(d.day)}`, `New day ${str(d.day)}`) : tr(`Ден ${str(d.day)} обновен`, `Day ${str(d.day)} updated`)) + st + n + c + v;
      break;
    }
    case 'day.delete':
      text = tr(`Ден ${str(d.day)} изтрит от телефона`, `Day ${str(d.day)} deleted on the phone`)
        + (Number.isFinite(+d.orders) ? tr(` (${d.orders} поръчки)`, ` (${d.orders} orders)`) : '');
      lv = 'warn';
      break;
    case 'settings.change': {
      if (d.first) { text = tr('Настройките са качени за първи път', 'Settings uploaded for the first time'); break; }
      const keys = d.keys && typeof d.keys === 'object' ? Object.entries(d.keys) : [];
      const parts = keys.slice(0, 8).map(([k, v]) => (pair(v) ? `${settingName(k)} ${str(v[0])} → ${str(v[1])}` : settingName(k)));
      text = tr('Настройки: ', 'Settings: ') + (parts.join(', ') || '—') + (keys.length > 8 ? ` … +${keys.length - 8}` : '');
      break;
    }
    case 'handover.add':
      text = tr(`Предадени ${money(d.given)} ${has(METHOD, d.method) ? METHOD[d.method] : ''}`, `Handed in ${money(d.given)} ${has(METHOD, d.method) ? METHOD[d.method] : ''}`).trim()
        + (+d.change > 0 ? tr(`, ресто ${money(d.change)}`, `, change ${money(d.change)}`) : '')
        + (Array.isArray(d.days) && d.days.length ? tr(` · ${d.days.length} дни`, ` · ${d.days.length} days`) : '')
        + (d.note ? ` · ${d.note}` : '');
      break;
    case 'handover.delete':
      text = tr(`Изтрит отчет ${money(d.given)}`, `Deleted handover ${money(d.given)}`) + (d.reason ? `: ${d.reason}` : '');
      lv = 'warn';
      break;
    case 'release.publish':
      text = tr(`Публикувана версия ${str(d.version)}`, `Published version ${str(d.version)}`)
        + (d.required ? tr(' (задължителна)', ' (required)') : '') + (d.notes ? ` · ${d.notes}` : '');
      break;
    default:
      text = e.kind;
  }
  return {
    id: `e${e.id ?? `${e.kind}|${at}|${e.subject}`}`, at, cat: KIND_CAT[e.kind] || 'account', kind: e.kind, lv, text,
    subject: e.subject || null, actor: e.actor || null, day: d.day ? String(d.day) : null, backfill: !!d.backfill,
  };
}

/** The app's change log of a day (day.chg) → log lines. */
export function changeEntries(day, subject = null) {
  return (Array.isArray(day?.chg) ? day.chg : []).filter((c) => c && typeof c === 'object' && Number.isFinite(c.t)).map((c, i) => {
    const area = has(AREA, c.a) ? AREA[c.a] : str(c.a);
    const empty = (v) => v == null || v === '';
    const what = empty(c.o) && empty(c.n) ? '' : empty(c.o) ? `: ${c.n}` : `: ${c.o} → ${str(c.n)}`;
    return {
      id: `c|${day.date}|${c.t}|${i}`, at: c.t, cat: AREA_CAT[c.a] || 'changes', kind: 'app.change', lv: 'info',
      text: `${area} · ${c.f || '—'}${what}`, note: c.note ? String(c.note) : '', src: has(SRC, c.s) ? SRC[c.s] : '',
      subject, actor: subject, day: day.date,
    };
  });
}

/** The change history of every order of a day (order.hist) → log lines. */
export function orderEntries(day, settings, subject = null) {
  const out = [];
  (Array.isArray(day?.orders) ? day.orders : []).forEach((o, k) => {
    const no = o?.ext ? `#${o.ext}` : `${tr('поръчка', 'order')} ${k + 1}`;
    historyRows(o, settings).forEach((r, i) => {
      if (r.t == null) return;
      out.push({
        id: `o|${day.date}|${o?.id ?? k}|${i}`, at: r.t, cat: 'orders', kind: 'order.change', lv: 'info',
        text: `${no} · ${r.field === 'created' ? tr('приета', 'taken') : r.text.split(' · ')[0]}`, src: r.src, subject, actor: subject, day: day.date,
      });
    });
  });
  return out;
}

/** The order checks of a day (day.audit) → log lines (warnings and errors; the day summary too). */
export function checkEntries(day, subject = null) {
  const orders = new Map((Array.isArray(day?.orders) ? day.orders : []).map((o, k) => [String(o?.id), { o, k }]));
  const noon = Date.parse(`${day?.date}T10:00:00Z`);
  return auditOf(day).filter((a) => a.lv !== 'info' || a.o == null).map((a, i) => {
    const x = a.o == null ? null : orders.get(String(a.o));
    const at = Number.isFinite(x?.o?.at) ? x.o.at : noon;
    const no = x ? (x.o?.ext ? `#${x.o.ext}` : `${tr('поръчка', 'order')} ${x.k + 1}`) : tr('денят', 'the day');
    return { id: `a|${day.date}|${i}`, at, cat: 'checks', kind: 'order.check', lv: a.lv, text: `${no} · ${a.m}`, subject, actor: subject, day: day.date };
  }).filter((e) => Number.isFinite(e.at));
}

/** Handovers (public.handovers) → log lines; only used while the server has no event log. */
export function handoverEntries(list, subject = null) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || !Number.isFinite(x.at)) continue;
    const e = eventEntry({ id: `h${x.id}`, at: x.at, kind: 'handover.add', subject, actor: x.by || null,
      data: { method: x.method, given: x.given, change: x.change, days: x.days, note: x.note } });
    if (e) out.push(e);
    if (x.deleted) {
      const d = eventEntry({ id: `hd${x.id}`, at: x.deletedAt || x.at, kind: 'handover.delete', subject, actor: x.deletedBy || null,
        data: { given: x.given, reason: x.deletedReason } });
      if (d) out.push(d);
    }
  }
  return out;
}

/**
 * Everything in one list, newest first.
 * { events: server rows | null, days, settings, handovers, subject, name, team }
 * days / handovers belong to `subject` (one driver); events can be anybody's.
 */
export function buildLogs({ events = null, days = [], settings = null, handovers = null, subject = null, name, team } = {}) {
  const ctx = { name, team };
  const out = [];
  for (const e of events || []) { const x = eventEntry(e, ctx); if (x) out.push(x); }
  for (const d of days || []) {
    if (!d?.date) continue;
    out.push(...changeEntries(d, subject), ...orderEntries(d, settings, subject), ...checkEntries(d, subject));
  }
  if (events == null && handovers) out.push(...handoverEntries(handovers, subject));
  return out.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

/**
 * Filter: { cats: Set | null (all), from / to: 'yyyy-mm-dd' (Sofia calendar, inclusive), q: text, lv: 'warn' = warnings and errors only }.
 * The text search looks at the line, the note and the person's name.
 */
export function filterLogs(list, { cats = null, from = '', to = '', q = '', lv = '', name } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  return list.filter((e) => {
    if (cats && !cats.has(e.cat)) return false;
    if (lv === 'warn' && e.lv === 'info') return false;
    const d = sofiaDate(e.at);
    if (from && d < from) return false;
    if (to && d > to) return false;
    if (!needle) return true;
    const hay = [e.text, e.note, e.src, e.day, name?.(e.subject), name?.(e.actor)].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** Counts per category (for the chips). */
export function countByCat(list) {
  const m = Object.fromEntries(CATS.map((c) => [c, 0]));
  for (const e of list) m[e.cat] = (m[e.cat] || 0) + 1;
  return m;
}

/** Lines grouped by Sofia calendar day: [{ date, items }] newest first. */
export function groupByDate(list) {
  const out = [];
  for (const e of list) {
    const d = sofiaDate(e.at);
    if (!out.length || out[out.length - 1].date !== d) out.push({ date: d, items: [] });
    out[out.length - 1].items.push(e);
  }
  return out;
}

export const timeOf = (e) => fmtTime(e.at);

/** First day of a period that ends today: '7' | '30' | '90' | 'all'. */
export function periodFrom(period, today) {
  const n = { 7: 6, 30: 29, 90: 89 }[period];
  if (n == null) return '';
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - n);
  return t.toISOString().slice(0, 10);
}

/** Lines to CSV (Excel opens it; ; separated, BOM). */
export function toCsv(list, name = () => '') {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = [tr('Дата', 'Date'), tr('Час', 'Time'), tr('Вид', 'Kind'), tr('Човек', 'Person'), tr('Направил', 'By'), tr('Запис', 'Entry'), tr('Бележка', 'Note'), tr('Ниво', 'Level')];
  const rows = list.map((e) => [sofiaDate(e.at), fmtTime(e.at), CAT[e.cat] || e.cat, name(e.subject), name(e.actor), e.text, e.note || '', e.lv]);
  return '﻿' + [head, ...rows].map((r) => r.map(q).join(';')).join('\r\n');
}
