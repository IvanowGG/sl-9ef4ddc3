// Tiny DOM helpers. Text always goes in as text nodes (never innerHTML) — names, addresses etc. come from users.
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
export const dateBg = (iso) => (iso ? `${+iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—');
const WD = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export const weekday = (iso) => WD[new Date(iso + 'T00:00:00Z').getUTCDay()];
export const hm = (hours) => {
  if (hours == null || !Number.isFinite(hours)) return '—';
  const m = Math.round(hours * 60); // 1,999 ч → "2 ч 00 мин", not "1 ч 60 мин"
  return `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, '0')} мин`;
};

export const ROLE = { admin: 'Администратор', office: 'Офис', lead: 'Бригадир', driver: 'Шофьор' };
export const STATUS = { ACTIVE: 'на смяна', AWAITING: 'чака отчет', DONE: 'затворен' };
export const fullName = (p) => (p ? `${p.first_name} ${p.last_name}` : '—');

export function card(title, ...body) {
  return h('section', { class: 'card' }, title ? h('h2', null, title) : null, ...body);
}

export function table(headers, rows, opts = {}) {
  return h('div', { class: opts.scroll ? 'table-wrap scroll' : 'table-wrap' },
    h('table', { class: opts.class || '' },
      h('thead', null, h('tr', null, headers.map((x) => h('th', { class: x.num ? 'num' : '' }, x.label ?? x)))),
      h('tbody', null, rows.length ? rows : h('tr', null, h('td', { colspan: headers.length, class: 'muted' }, opts.empty || 'Няма данни.')))));
}

export const td = (v, num = false, extra = {}) => h('td', { class: num ? 'num' : '', ...extra }, v);
