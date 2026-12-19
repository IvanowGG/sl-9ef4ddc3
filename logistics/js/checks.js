// Order checks and order detail texts: the app's own audit of a day (day.audit), how often each order's card
// was read and agreed (order.chk), where pay type / restaurant came from, flags and the change history (hist).
// Pure — tested by checks.test.mjs. Every field is optional (old days don't have them).
// Labels follow the site language (i18n.js); day.audit[].me is the English message (old days: only m).
import { fmtTime, restaurantName } from './agg.js';
import { bi, lang, tr } from './i18n.js';

export const PAY_FROM = bi({
  card: ['от картата на поръчката', 'from the order card'], offer: ['от списъка с курсове', 'from the offer list'],
  assumed: ['предположено', 'assumed'], manual: ['ръчно', 'manual'], screen: ['от екрана', 'from the screen'],
});
export const R_FROM = bi({
  card: ['от картата на поръчката', 'from the order card'], screen: ['от екрана', 'from the screen'],
  current: ['текущ ресторант', 'current restaurant'], redirect: ['последно пренасочване', 'last redirect'], manual: ['ръчно', 'manual'],
});
export const FLAGS = bi({
  pay_conflict: ['плащането се разминава (картата и екранът казват различно)', 'payment conflict (the card and the screen disagree)'],
  eur_bgn_mismatch: ['сумата в евро и в лева не си съответстват', 'the EUR and BGN amounts do not match'],
  amount_unlabeled: ['сумата е прочетена без валута', 'the amount was read without a currency'],
  pay_assumed: ['начинът на плащане е предположен', 'the payment method was assumed'],
});
export const FIELDS = bi({
  created: ['създадена', 'created'], amt: ['сума', 'amount'], pay: ['плащане', 'payment'], r: ['ресторант', 'restaurant'],
  addr: ['адрес', 'address'], cust: ['клиент', 'customer'], tip: ['бакшиш', 'tip'],
  bags: ['торби', 'bags'], note: ['бележка', 'note'], ext: ['Happy №', 'Happy #'], del: ['доставена', 'delivered'],
});
export const SOURCES = bi({ screen: ['от екрана', 'from the screen'], manual: ['ръчно', 'manual'], auto: ['автоматично', 'automatic'], gps: ['по GPS', 'by GPS'] });
export const LEVEL = bi({ error: ['грешка', 'error'], warn: ['внимание', 'warning'], info: ['инфо', 'info'] });
const PAY = bi({ CASH: ['в брой', 'cash'], PAID: ['онлайн', 'online'], CARD: ['с карта', 'by card'] });
const has = (o, k) => Object.hasOwn(o, k);

export const payText = (p) => (has(PAY, p || 'CASH') ? PAY[p || 'CASH'] : String(p));
export const flagText = (f) => (has(FLAGS, f) ? FLAGS[f] : String(f).replace(/_/g, ' '));

const LV = new Set(['error', 'warn', 'info']);
/** The message of an audit item in the current language: English mode shows `me` (new) or else `m`. */
export const auditMsg = (a) => String((lang() === 'en' && a?.me) || a?.m || a?.c || '');

/** day.audit, cleaned: [{ o, c, lv, m }] (unknown level → info; m already in the current language). */
export function auditOf(day) {
  return (Array.isArray(day?.audit) ? day.audit : []).filter((a) => a && typeof a === 'object')
    .map((a) => ({ o: a.o ?? null, c: String(a.c || ''), lv: LV.has(a.lv) ? a.lv : 'info', m: auditMsg(a) }));
}

/** orderId → { error, warn, info, items } */
export function auditByOrder(day) {
  const m = new Map();
  for (const a of auditOf(day)) {
    if (a.o == null) continue;
    const k = String(a.o);
    if (!m.has(k)) m.set(k, { error: 0, warn: 0, info: 0, items: [] });
    const x = m.get(k);
    x[a.lv]++;
    x.items.push(a);
  }
  return m;
}

/** "картата на поръчката е прочетена и съвпада 3 пъти" */
export const checkedText = (n) => tr(`картата на поръчката е прочетена и съвпада ${n} ${n === 1 ? 'път' : 'пъти'}`,
  `the order card was read and matched ${n} ${n === 1 ? 'time' : 'times'}`);

/**
 * Badge of one order: error (✖) > warn (⚠ + count) > checked (✓ ×chk) > unknown (?).
 * → { kind: 'error'|'warn'|'ok'|'unknown', text, title }
 */
export function orderBadge(order, audit) {
  const a = audit || { error: 0, warn: 0, info: 0, items: [] };
  const chk = Number.isInteger(order?.chk) && order.chk > 0 ? order.chk : 0;
  const msgs = a.items.filter((x) => x.lv !== 'info').map((x) => x.m).join(' · ');
  if (a.error > 0) return { kind: 'error', text: a.error > 1 ? `✖ ${a.error}` : '✖', title: msgs || LEVEL.error };
  if (a.warn > 0) return { kind: 'warn', text: `⚠ ${a.warn}`, title: msgs || LEVEL.warn };
  if (chk > 0) return { kind: 'ok', text: `✓ ×${chk}`, title: checkedText(chk) };
  return { kind: 'unknown', text: '?', title: tr('не е потвърдена от картата на поръчката', 'not confirmed by the order card') };
}

/** Problem orders (with an error or warn entry) over days → { count, errors, warns, days: [{ date, count, errors, warns }] } (newest first). */
export function problemOrders(days) {
  const out = { count: 0, errors: 0, warns: 0, days: [] };
  for (const d of Array.isArray(days) ? days : []) {
    let n = 0; let e = 0; let w = 0;
    for (const x of auditByOrder(d).values()) {
      if (x.error) { n++; e++; } else if (x.warn) { n++; w++; }
    }
    if (n) out.days.push({ date: d.date, count: n, errors: e, warns: w });
    out.count += n; out.errors += e; out.warns += w;
  }
  out.days.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return out;
}

/** A history value for people: restaurant ids → names, pay codes → words, epoch ms → time. */
function valueText(field, v, settings) {
  if (v == null || v === '') return '—';
  const s = String(v);
  if (field === 'r') return settings ? restaurantName(settings, s) : s;
  if (field === 'pay') return has(PAY, s) ? PAY[s] : s;
  if (field === 'del' && /^\d{12,}$/.test(s)) return fmtTime(+s);
  return s;
}

/** order.hist → [{ t, time, field, label, a, b, src, text }] oldest first. text = "сума 23.00 → 23.50 · от екрана". */
export function historyRows(order, settings) {
  return (Array.isArray(order?.hist) ? order.hist : []).filter((e) => e && typeof e === 'object')
    .map((e) => {
      const field = String(e.f || '');
      const label = has(FIELDS, field) ? FIELDS[field] : field;
      const src = has(SOURCES, e.s) ? SOURCES[e.s] : (e.s ? String(e.s) : '');
      const a = valueText(field, e.a, settings);
      const b = valueText(field, e.b, settings);
      const empty = (v) => v == null || v === '';
      // "created" / a first value: "доставена: 21:40"; a change: "сума 23.00 → 23.50"
      const change = field === 'created' ? (empty(e.b) ? label : `${label}: ${b}`) : empty(e.a) ? `${label}: ${b}` : `${label} ${a} → ${b}`;
      const t = Number.isFinite(e.t) ? e.t : null;
      return { t, time: fmtTime(t), field, label, a, b, src, text: [change, src].filter(Boolean).join(' · ') };
    })
    .sort((x, y) => (x.t ?? 0) - (y.t ?? 0));
}
