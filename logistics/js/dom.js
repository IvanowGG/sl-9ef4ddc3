// Tiny DOM helpers. Text always goes in as text nodes (never innerHTML) — names, addresses etc. come from users.
import { tr, bi, lang } from './i18n.js';
import { normVehicle, VEHICLE, VEHICLE_ICON } from './pay.js';
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const clear = (el, ...kids) => { el.replaceChildren(); append(el, kids); return el; };

const nf2 = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf1 = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 0 });
export const money = (v, cur = '€') => (v == null ? '—' : `${nf2.format(v)} ${cur}`);
export const n1 = (v) => (v == null ? '—' : nf1.format(v));
export const n0 = (v) => (v == null ? '—' : nf0.format(v));
/** yyyy-mm-dd → "5.12.2026" (bg) / "05/12/2026" (en-GB). */
export const dateBg = (iso) => (!iso ? '—' : lang() === 'en'
  ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
  : `${+iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`);
const WD = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekday = (iso) => (lang() === 'en' ? WD_EN : WD)[new Date(iso + 'T00:00:00Z').getUTCDay()];
export const hm = (hours) => {
  if (hours == null || !Number.isFinite(hours)) return '—';
  const m = Math.round(hours * 60); // 1,999 ч → "2 ч 00 мин", not "1 ч 60 мин"
  return `${Math.floor(m / 60)} ${tr('ч', 'h')} ${String(m % 60).padStart(2, '0')} ${tr('мин', 'min')}`;
};

export const ROLE = bi({ admin: ['Администратор', 'Administrator'], office: ['Офис', 'Office'], lead: ['Бригадир', 'Team lead'], driver: ['Шофьор', 'Driver'] });
export const STATUS = bi({ ACTIVE: ['на смяна', 'on shift'], AWAITING: ['чака отчет', 'awaiting report'], DONE: ['затворен', 'closed'] });
export const fullName = (p) => (p ? `${p.first_name} ${p.last_name}` : '—');
/** Small vehicle label: "🚗 Own car" (missing → own car). short = icon only, the name in the tooltip. */
export const vehicleBadge = (v, short = false) => {
  const k = normVehicle(v);
  return h('span', { class: `veh veh-${k}`, title: VEHICLE[k] }, VEHICLE_ICON[k], short ? null : ` ${VEHICLE[k]}`);
};

export function card(title, ...body) {
  return h('section', { class: 'card' }, title ? h('h2', null, title) : null, ...body);
}

export function table(headers, rows, opts = {}) {
  return h('div', { class: opts.scroll ? 'table-wrap scroll' : 'table-wrap' },
    h('table', { class: opts.class || '' },
      h('thead', null, h('tr', null, headers.map((x) => h('th', { class: x.num ? 'num' : '' }, x.label ?? x)))),
      h('tbody', null, rows.length ? rows : h('tr', null, h('td', { colspan: headers.length, class: 'muted' }, opts.empty || tr('Няма данни.', 'No data.'))))));
}

export const td = (v, num = false, extra = {}) => h('td', { class: num ? 'num' : '', ...extra }, v);
