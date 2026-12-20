// Pure aggregation of Shift Ledger day JSON (work_days.data) — no DOM, no network. Tested by agg.test.mjs.
//
// The rules are ported 1:1 from the app (app/src/main/java/com/shiftledger/app/data):
//   Calc.kt   – km, fuel (km × ratePerKm or fuelOverride), cash, carry-over, tips (= extra cash after the count), net
//   Work.kt   – Pay.tiered: orders 1..tierLimit of a month pay payLow, later ones payHigh; bonusOrders are paid too
//   Settle.kt – owed per restaurant, late (office) handovers, what is still owed to the office
//   pay.js    – vehicle of the day (own car / company car / bike), fuel money only for an own car, bike extra per
//               order, taxes (salary 22 %, fuel 9 % by default); "net" uses the after-tax amounts
// Settings (payLow / payHigh / tierLimit / rates / restaurants / zones / taxes) come from user_settings.data.

import { tr, bi, lang } from './i18n.js';
import { paySettingsFrom, dayPay, dayVehicle, rates, PAY_DEFAULTS } from './pay.js';

export const TZ = 'Europe/Sofia';

export const DEFAULTS = Object.freeze({
  currency: '€',
  defaultRate: 0.20,
  carryOverCash: true,
  defaultStartCash: 0,
  startDate: '',
  startMoney: null,
  payLow: 1.33,
  payHigh: 1.99,
  tierLimit: 400,
  dailyTarget: 0,
  restaurants: [],
  zones: [],
  vehicle: 'own_car',
  ...PAY_DEFAULTS,
});

const num = (v, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Settings JSON (Json.settingsToJson) → the fields the dashboard needs, with the app's defaults. */
export function settingsFrom(json) {
  const o = json && typeof json === 'object' ? json : {};
  return {
    currency: typeof o.currency === 'string' ? o.currency : DEFAULTS.currency,
    defaultRate: num(o.defaultRate, DEFAULTS.defaultRate),
    carryOverCash: typeof o.carryOverCash === 'boolean' ? o.carryOverCash : DEFAULTS.carryOverCash,
    defaultStartCash: num(o.defaultStartCash, DEFAULTS.defaultStartCash),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(o.startDate || '') ? o.startDate : '',
    startMoney: numOrNull(o.startMoney),
    payLow: num(o.payLow, DEFAULTS.payLow),
    payHigh: num(o.payHigh, DEFAULTS.payHigh),
    tierLimit: Number.isInteger(o.tierLimit) ? o.tierLimit : DEFAULTS.tierLimit,
    dailyTarget: num(o.dailyTarget, 0),
    restaurants: Array.isArray(o.restaurants) ? o.restaurants.filter((r) => r && r.id) : [],
    zones: Array.isArray(o.zones) ? o.zones.filter((z) => z && z.id) : [],
    ...paySettingsFrom(o),
  };
}

/** Money to whole cents, half away from zero (Calc.r2). */
export function r2(v) {
  if (!Number.isFinite(v)) return 0;
  const cents = Math.floor(Math.abs(v) * 100 + 0.5 + 1e-7);
  if (cents === 0) return 0;
  return (v < 0 ? -cents : cents) / 100;
}
const cents = (v) => Math.round(r2(v) * 100);

// ---------------------------------------------------------------------------------------------------------------
// One day (Calc / Settle)
// ---------------------------------------------------------------------------------------------------------------

const orders = (d) => (Array.isArray(d.orders) ? d.orders : []);
/** Happy order number to show ("~…" = made up by the app → not shown). */
export const extNo = (o) => (o && o.ext && !String(o.ext).startsWith('~') ? String(o.ext) : '');
const sumOf = (a, f) => a.reduce((s, x) => s + f(x), 0);
const vals = (o) => (o && typeof o === 'object' ? Object.values(o).map((v) => num(v)) : []);

export const km = (d) => numOrNull(d.kmManual) ?? num(d.kmTracked);
export const fuel = (d) => numOrNull(d.fuelOverride) ?? r2(km(d) * num(d.ratePerKm, 0.2));
export const spent = (d) => r2(sumOf(d.expenses || [], (e) => num(e.amount)));
export const endCash = (d) => r2(num(d.paper) + num(d.coins) + num(d.smallChange));
export const handed = (d) => r2(sumOf(vals(d.handedOver), (x) => x));
export const withdrawn = (d) => r2(sumOf(d.withdrawals || [], (w) => num(w.a)));
export const lateTotal = (d) => r2(sumOf((d.settlements || []).filter((s) => s.late), (s) => num(s.a)));
/** Debt the restaurants cleared by rounding during the shift (31.01 paid with 31.00 → 0.01; 31.06 → 31.10 → −0.04). */
export const roundOff = (d) => r2(sumOf(vals(d.roundOff), (x) => x));
export const paidOrders = (d) => orders(d).length + Math.max(0, d.bonusOrders | 0);

/** Cash taken from customers (belongs to the restaurants). */
export function collected(d) {
  const declared = d.declaredOwed && Object.keys(d.declaredOwed).length ? d.declaredOwed : null;
  if (declared) return r2(handed(d) + roundOff(d) + sumOf(vals(declared), (x) => x));
  return r2(sumOf(orders(d).filter((o) => (o.pay || 'CASH') === 'CASH'), (o) => num(o.amt)));
}

/** Is the end cash count known? (Json: missing cashCounted = status DONE) */
export function counted(d) {
  const cc = typeof d.cashCounted === 'boolean' ? d.cashCounted : d.status === 'DONE';
  return cc || (d.status === 'DONE' && !d.closedNoCount);
}

export function hours(d) {
  const s = numOrNull(d.startedAt);
  const e = numOrNull(d.endedAt);
  if (s == null || e == null || e <= s) return null;
  return Math.max(0, (e - s) / 3_600_000 - (d.breakMin | 0) / 60);
}

/** Cash collected per restaurant (CASH orders). */
export function collectedBy(d) {
  const m = {};
  for (const o of orders(d)) {
    if ((o.pay || 'CASH') !== 'CASH') continue;
    m[o.r] = (m[o.r] || 0) + num(o.amt);
  }
  for (const k of Object.keys(m)) m[k] = r2(m[k]);
  return m;
}

/** Still owed per restaurant (Settle.owedBy): declared amounts win; late settlements are taken off. */
export function owedBy(d) {
  let base;
  if (d.declaredOwed && Object.keys(d.declaredOwed).length) {
    base = { ...d.declaredOwed };
  } else {
    const c = collectedBy(d);
    const h = d.handedOver || {};
    const ro = d.roundOff || {};
    base = {};
    for (const k of new Set([...Object.keys(c), ...Object.keys(h), ...Object.keys(ro)])) base[k] = (c[k] || 0) - num(h[k]) - num(ro[k]);
  }
  const out = {};
  for (const [rid, v] of Object.entries(base)) {
    const late = sumOf((d.settlements || []).filter((s) => s.late && s.r === rid), (s) => num(s.a) + num(s.rd));
    const left = r2(num(v) - late);
    if (left > 0.004) out[rid] = left;
  }
  return out;
}

export const owed = (d) => r2(sumOf(Object.values(owedBy(d)), (x) => x));

/** Something still has to be handed over and the day isn't marked settled. */
export const pending = (d) => d.status !== 'ACTIVE' && !d.settled && owed(d) > 0.004;

/** Restaurant cash not handed over yet, per restaurant (Settle.owedToOffice). */
export function owedToOffice(days) {
  const m = {};
  for (const d of days) {
    if (d.status === 'DONE' && !pending(d)) continue;
    for (const [rid, v] of Object.entries(owedBy(d))) m[rid] = (m[rid] || 0) + v;
  }
  for (const k of Object.keys(m)) {
    m[k] = r2(m[k]);
    if (m[k] <= 0.004) delete m[k];
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// History (Calc.Ledger): pay tier within the month, carried start cash, late handovers
// ---------------------------------------------------------------------------------------------------------------

/** Pay for count orders when before were already done earlier in the same month (Pay.tiered). */
export function tiered(before, count, s, payLow = s.payLow, payHigh = s.payHigh) {
  if (count <= 0) return 0;
  const low = Math.min(Math.max(s.tierLimit - before, 0), count);
  return r2(low * payLow + (count - low) * payHigh);
}

export class Ledger {
  constructor(days, settings) {
    this.s = settings;
    this.sorted = [...days].filter((d) => d && d.date).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    this.index = new Map(this.sorted.map((d, i) => [d.date, i]));
    const n = this.sorted.length;
    this.ordersCum = new Array(n + 1).fill(0);
    this.lastDone = new Array(n + 1).fill(-1);
    for (let i = 0; i < n; i++) {
      const d = this.sorted[i];
      this.ordersCum[i + 1] = this.ordersCum[i] + paidOrders(d);
      this.lastDone[i + 1] = d.status === 'DONE' ? i : this.lastDone[i];
    }
    // Late handovers leave the wallet after the latest cash count made before them.
    const counts = this.sorted.filter((d) => d.status === 'DONE' && d.endedAt != null).sort((a, b) => a.endedAt - b.endedAt);
    this.lateOut = new Map();
    for (const d of this.sorted) {
      for (const st of d.settlements || []) {
        if (!st.late) continue;
        let lo = 0;
        let hi = counts.length;
        while (lo < hi) { const mid = (lo + hi) >>> 1; if (counts[mid].endedAt <= st.t) lo = mid + 1; else hi = mid; }
        const home = lo > 0 && counts[lo - 1].date >= d.date ? counts[lo - 1].date : d.date;
        this.lateOut.set(home, (this.lateOut.get(home) || 0) + cents(num(st.a)));
      }
    }
    this.cache = new Map();
  }

  before(date) {
    let lo = 0;
    let hi = this.sorted.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (this.sorted[mid].date < date) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /** Paid orders on days before date in the same month. */
  ordersBefore(date) { return this.ordersCum[this.before(date)] - this.ordersCum[this.before(date.slice(0, 7))]; }

  carry(d) { return r2(endCash(d) - withdrawn(d) - (this.lateOut.get(d.date) || 0) / 100); }

  firstStart(date) {
    const s = this.s;
    return s.startMoney != null && (!s.startDate || date >= s.startDate) ? s.startMoney : s.defaultStartCash;
  }

  carryAt(i, depth = 0) {
    const d = this.sorted[i];
    if (counted(d) || depth > 60) return this.carry(d);
    const prev = this.s.carryOverCash && this.lastDone[i] >= 0 ? this.carryAt(this.lastDone[i], depth + 1) : null;
    const start = numOrNull(d.startCash) ?? prev ?? this.firstStart(d.date);
    return r2(start + collected(d) - handed(d) - spent(d) - withdrawn(d) - (this.lateOut.get(d.date) || 0) / 100);
  }

  startCash(d) {
    if (numOrNull(d.startCash) != null) return d.startCash;
    const j = this.lastDone[this.before(d.date)];
    if (this.s.carryOverCash && j >= 0) return this.carryAt(j);
    return this.firstStart(d.date);
  }

  /** Everything about one day (DaySummary + dashboard extras). */
  summary(d) {
    if (this.cache.has(d.date)) return this.cache.get(d.date);
    const s = this.s;
    const os = orders(d);
    const start = this.startCash(d);
    const end = endCash(d);
    const sp = spent(d);
    const col = collected(d);
    const hand = handed(d);
    const isCounted = counted(d);
    // Rounding the restaurant accepted is the driver's (owed no more).
    const tips = isCounted ? r2(end - start - (col - hand - roundOff(d) - sp)) : null;
    const tierPay = tiered(this.ordersBefore(d.date), paidOrders(d), s, ...rates(dayVehicle(d), s));
    const fuelCalc = fuel(d);
    const p = dayPay({ vehicle: dayVehicle(d), tierPay, paidOrders: paidOrders(d), fuelCalc }, s);
    const cashOrders = os.filter((o) => (o.pay || 'CASH') === 'CASH');
    const res = {
      date: d.date,
      status: d.status || 'AWAITING',
      orders: os.length,
      bonusOrders: Math.max(0, d.bonusOrders | 0),
      vehicle: p.vehicle,
      tierPay,
      orderPay: p.salary, // gross (bike days at the bike prices)
      orderPayNet: p.salaryNet,
      km: km(d),
      fuelCalc, // km × rate (or override) whatever the vehicle
      fuel: p.fuel, // fuel money: own car only
      fuelNet: p.fuelNet,
      startCash: start,
      endCash: end,
      spent: sp,
      cashCollected: col,
      handedOver: hand,
      cashCounted: isCounted,
      tips,
      onlineTips: r2(sumOf(os, (o) => Math.max(0, num(o.tip)))),
      cashOrders: cashOrders.length,
      paidOrders: os.length - cashOrders.length,
      paidOnline: r2(sumOf(os.filter((o) => (o.pay || 'CASH') !== 'CASH'), (o) => num(o.amt))),
      bags: sumOf(os, (o) => Math.max(0, o.bags | 0)),
      hours: hours(d),
      owed: owed(d),
      settled: !!d.settled,
      pending: pending(d),
      net: r2(p.salaryNet + p.fuelNet + (tips ?? 0) - sp), // after tax (tips are not taxed)
      grossNet: r2(p.salary + p.fuel + (tips ?? 0) - sp),
      startedAt: numOrNull(d.startedAt),
      endedAt: numOrNull(d.endedAt),
    };
    this.cache.set(d.date, res);
    return res;
  }
}

/** Summaries of every day, by date. */
export function summarize(days, settings) {
  const l = new Ledger(days, settings);
  return l.sorted.map((d) => l.summary(d));
}

// ---------------------------------------------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------------------------------------------

const toD = (iso) => new Date(iso + 'T00:00:00Z');
const iso = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (isoDate, n) => { const x = toD(isoDate); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
/** Monday of the ISO week of isoDate. */
export const weekStart = (isoDate) => { const x = toD(isoDate); return addDays(isoDate, -((x.getUTCDay() + 6) % 7)); };
const monthEnd = (isoDate) => { const x = toD(isoDate.slice(0, 7) + '-01'); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return iso(x); };

const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fmtDay = (isoDate) => { const [y, m, d] = isoDate.split('-'); return lang() === 'en' ? `${d}/${m}/${y}` : `${+d}.${m}.${y}`; };

/** kind: day | week | month | all → { from, to, label } (inclusive ISO dates). */
export function periodRange(kind, anchor, settings, days = []) {
  if (kind === 'day') return { from: anchor, to: anchor, label: fmtDay(anchor) };
  if (kind === 'week') {
    const from = weekStart(anchor);
    const to = addDays(from, 6);
    return { from, to, label: `${fmtDay(from)} – ${fmtDay(to)}` };
  }
  if (kind === 'month') {
    const from = anchor.slice(0, 7) + '-01';
    const [y, m] = anchor.split('-');
    return { from, to: monthEnd(anchor), label: `${(lang() === 'en' ? MONTHS_EN : MONTHS)[+m - 1]} ${y}` };
  }
  const first = days.reduce((m, d) => (d.date < m ? d.date : m), '9999-12-31');
  const from = settings?.startDate || (first === '9999-12-31' ? anchor : first);
  return { from, to: '9999-12-31', label: `${tr('от', 'since')} ${fmtDay(from)}` };
}

/** Moves the anchor one period back (dir = -1) or forward (+1). */
export function shiftAnchor(kind, anchor, dir) {
  if (kind === 'day') return addDays(anchor, dir);
  if (kind === 'week') return addDays(anchor, 7 * dir);
  if (kind === 'month') {
    const x = toD(anchor.slice(0, 7) + '-01');
    x.setUTCMonth(x.getUTCMonth() + dir);
    return iso(x);
  }
  return anchor;
}

export const inRange = (date, r) => date >= r.from && date <= r.to;

/** A day counts as worked when it has orders, a start time or bonus orders. */
export const worked = (s) => s.orders > 0 || s.startedAt != null || s.bonusOrders > 0;

/** Totals of day summaries. */
export function totals(sums) {
  const w = sums.filter(worked);
  const t = {
    days: w.length,
    closed: w.filter((s) => s.status === 'DONE').length,
    orders: 0, bonusOrders: 0, orderPay: 0, km: 0, fuel: 0, tips: 0, onlineTips: 0, spent: 0, net: 0,
    cashCollected: 0, paidOnline: 0, cashOrders: 0, paidOrders: 0, bags: 0, hours: 0, owed: 0,
    orderPayNet: 0, fuelNet: 0, grossNet: 0, vehicles: { own_car: 0, company_car: 0, bike: 0 },
  };
  for (const s of w) {
    for (const k of ['orders', 'bonusOrders', 'orderPay', 'km', 'fuel', 'onlineTips', 'spent', 'net', 'cashCollected',
      'paidOnline', 'cashOrders', 'paidOrders', 'bags', 'owed']) t[k] += s[k];
    // Newer fields (older / hand-made summaries without them: gross = after tax).
    t.orderPayNet += num(s.orderPayNet, s.orderPay);
    t.fuelNet += num(s.fuelNet, s.fuel);
    t.grossNet += num(s.grossNet, s.net);
    t.vehicles[s.vehicle in t.vehicles ? s.vehicle : 'own_car']++;
    t.tips += s.tips ?? 0;
    t.hours += s.hours ?? 0;
  }
  for (const k of ['orderPay', 'fuel', 'tips', 'onlineTips', 'spent', 'net', 'cashCollected', 'paidOnline', 'owed',
    'orderPayNet', 'fuelNet', 'grossNet']) t[k] = r2(t[k]);
  t.km = Math.round(t.km * 10) / 10;
  t.perHour = t.hours >= 0.1 ? r2(t.net / t.hours) : null;
  t.perOrder = t.orders > 0 ? r2(t.net / t.orders) : null;
  t.avgNet = t.days ? r2(t.net / t.days) : null;
  return t;
}

/** The current ISO week of anchor vs the one before. */
export function weekCompare(sums, anchor) {
  const cur = { from: weekStart(anchor), to: addDays(weekStart(anchor), 6) };
  const prev = { from: addDays(cur.from, -7), to: addDays(cur.from, -1) };
  return {
    cur: { ...cur, ...totals(sums.filter((s) => inRange(s.date, cur))) },
    prev: { ...prev, ...totals(sums.filter((s) => inRange(s.date, prev))) },
  };
}

export const bestDays = (sums, n = 5) => sums.filter(worked).sort((a, b) => b.net - a.net || b.orders - a.orders).slice(0, n);

// ---------------------------------------------------------------------------------------------------------------
// Breakdowns
// ---------------------------------------------------------------------------------------------------------------

export const restaurantName = (settings, id) => settings.restaurants.find((r) => r.id === id)?.name || id || '—';

/**
 * Per restaurant: orders, cash collected, handed at the restaurant (in the shift + later, lateRest = the later part),
 * late = settled at the office / bank, still owed.
 */
export function byRestaurant(days, settings) {
  const m = new Map();
  const row = (rid) => {
    if (!m.has(rid)) m.set(rid, { id: rid, name: restaurantName(settings, rid), orders: 0, cash: 0, paidOnline: 0, handed: 0, lateRest: 0, late: 0, owed: 0 });
    return m.get(rid);
  };
  for (const d of days) {
    for (const o of orders(d)) {
      const r = row(o.r);
      r.orders++;
      if ((o.pay || 'CASH') === 'CASH') r.cash += num(o.amt); else r.paidOnline += num(o.amt);
    }
    for (const [rid, v] of Object.entries(d.handedOver || {})) row(rid).handed += num(v);
    // Late settlements: at the restaurant later (e.g. the next day) vs at the office / bank — not the same column.
    for (const st of d.settlements || []) {
      if (!st.late) continue;
      if (st.p === 'RESTAURANT') row(st.r).lateRest += num(st.a); else row(st.r).late += num(st.a);
    }
    for (const [rid, v] of Object.entries(owedBy(d))) row(rid).owed += v;
  }
  return [...m.values()].map((r) => ({ ...r, cash: r2(r.cash), paidOnline: r2(r.paidOnline), handed: r2(r.handed + r.lateRest), lateRest: r2(r.lateRest), late: r2(r.late), owed: r2(r.owed) }))
    .sort((a, b) => b.orders - a.orders || b.cash - a.cash);
}

const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
const timeFmt = new Intl.DateTimeFormat('bg-BG', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const hourOf = (ms) => parseInt(hourFmt.format(new Date(ms)), 10) % 24;
export const fmtTime = (ms) => (ms == null ? '—' : timeFmt.format(new Date(ms)));

/**
 * Orders and their pay by hour of day (Europe/Sofia, by the time the order was taken). Each order is paid at the
 * rate of its place in the month (1..tierLimit → payLow, later → payHigh), like Pay.tiered (bike days at the bike
 * prices; gross, before tax).
 * history = every day of the driver (for the month counts), days = the period shown.
 */
export function byHour(days, settings, history = days) {
  const l = new Ledger(history, settings);
  const buckets = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: 0, pay: 0 }));
  for (const d of days) {
    let n = l.ordersBefore(d.date);
    const [lo, hi] = rates(dayVehicle(d), settings);
    for (const o of [...orders(d)].sort((a, b) => num(a.at) - num(b.at))) {
      n++;
      if (!o.at) continue;
      const b = buckets[hourOf(o.at)];
      b.orders++;
      b.pay += n <= settings.tierLimit ? lo : hi;
    }
  }
  for (const b of buckets) b.pay = r2(b.pay);
  return buckets;
}

/** Average minutes: taken → delivered, left the restaurant → delivered, at the address → delivered. */
export function deliveryTimes(days) {
  const acc = { taken: [], road: [], door: [] };
  for (const d of days) {
    for (const o of orders(d)) {
      if (o.del && o.at && o.del > o.at) acc.taken.push((o.del - o.at) / 60000);
      if (o.del && o.left && o.del > o.left) acc.road.push((o.del - o.left) / 60000);
      if (o.del && o.arr && o.del >= o.arr) acc.door.push((o.del - o.arr) / 60000);
    }
  }
  const avg = (a) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);
  return { taken: avg(acc.taken), road: avg(acc.road), door: avg(acc.door), n: acc.taken.length };
}

export const PLACE = bi({ RESTAURANT: ['ресторант', 'restaurant'], OFFICE: ['офис', 'office'], BANK: ['банка', 'bank'] });
const PLACE_TL = bi({ RESTAURANT: ['Отчет в ресторанта', 'Handed in at the restaurant'], OFFICE: ['Отчет в офиса', 'Handed in at the office'], BANK: ['Внесено в банка', 'Deposited at the bank'] });

/** Calendar date (yyyy-mm-dd) of an instant in Sofia. */
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const sofiaDate = (ms) => (Number.isFinite(ms) && ms > 0 ? dateFmt.format(new Date(ms)) : '');

/** Every handover ("отчет") in the days, newest first. */
export function settlementHistory(days, settings) {
  const out = [];
  for (const d of days) {
    for (const st of d.settlements || []) {
      out.push({
        date: d.date, t: num(st.t), rid: st.r || '', restaurant: restaurantName(settings, st.r), amount: r2(num(st.a)),
        place: PLACE[st.p] || PLACE.RESTAURANT, late: !!st.late, note: st.n || '',
      });
    }
  }
  return out.sort((a, b) => b.t - a.t);
}

const EV = bi({
  SHIFT_START: ['Начало на смяната', 'Shift start'], ENTER_ZONE: ['В зона', 'Entered zone'], LEAVE_ZONE: ['Излезе от зона', 'Left zone'], REDIRECT: ['Пренасочен', 'Redirected'],
  ARRIVE_RESTAURANT: ['В ресторанта', 'At the restaurant'], ORDERS_ASSIGNED: ['Взе поръчки', 'Took orders'], LEAVE_RESTAURANT: ['Тръгна от ресторанта', 'Left the restaurant'],
  DELIVERED: ['Доставено', 'Delivered'], HANDOVER: ['Предаде пари', 'Handed over cash'], SHIFT_END: ['Край на смяната', 'Shift end'],
});
const zoneName = (settings, id) => settings.zones.find((z) => z.id === id)?.name || id;

/**
 * The day as one sorted list: shift start/end, every order (taken, left the restaurant, at the address, delivered),
 * the app's events, parking stays and handovers. kind: shift | order | event | parking | cash.
 */
export function timeline(d, settings) {
  const t = [];
  const add = (at, kind, label, detail = '', extra = {}) => { if (Number.isFinite(at) && at > 0) t.push({ t: at, kind, label, detail, ...extra }); };
  if (d.happyStart && d.happyStart !== d.startedAt) add(d.happyStart, 'shift', tr('Happy: онлайн', 'Happy: online'));
  add(d.startedAt, 'shift', EV.SHIFT_START);
  const os = [...orders(d)].sort((a, b) => num(a.at) - num(b.at));
  os.forEach((o, i) => {
    const no = `№${i + 1}${extNo(o) ? ' (' + extNo(o) + ')' : ''}`;
    const rest = restaurantName(settings, o.r);
    const pay = `${(o.pay || 'CASH') === 'CASH' ? tr('в брой', 'cash') : tr('платена', 'paid')} ${r2(num(o.amt)).toFixed(2)}`;
    const ord = tr('Поръчка', 'Order');
    add(o.at, 'order', `${ord} ${no} ${tr('приета', 'taken')}`, `${rest} · ${pay}${o.tip ? ` · ${tr('бакшиш', 'tip')} ` + o.tip.toFixed(2) : ''}${o.bags ? ` · ${tr('торби', 'bags')} ` + o.bags : ''}`, { order: o.id });
    add(o.left, 'order', `${ord} ${no}: ${tr('тръгна от ресторанта', 'left the restaurant')}`, rest, { order: o.id });
    add(o.arr, 'order', `${ord} ${no}: ${tr('при клиента', 'at the customer')}`, [o.cust, o.addr].filter(Boolean).join(' · '), { order: o.id });
    add(o.del, 'order', `${ord} ${no} ${tr('доставена', 'delivered')}`, [o.cust, o.addr, o.leg ? `${o.leg.toFixed(1)} ${tr('км', 'km')}` : ''].filter(Boolean).join(' · '), { order: o.id });
  });
  const covered = new Set(['SHIFT_START', 'SHIFT_END', 'DELIVERED', 'ORDERS_ASSIGNED']);
  for (const e of d.events || []) {
    if (covered.has(e.ty)) continue;
    const where = e.z ? zoneName(settings, e.z) : e.r ? restaurantName(settings, e.r) : '';
    add(e.t, 'event', EV[e.ty] || e.ty, [where, e.i].filter(Boolean).join(' · '));
  }
  for (const p of d.parking || []) {
    add(p.in, 'parking', tr('Паркинг: влезе', 'Parking: in'), p.al ? tr('аларма за времето', 'time alarm') : '');
    if (p.out) add(p.out, 'parking', tr('Паркинг: излезе', 'Parking: out'), `${Math.round((p.out - p.in) / 60000)} ${tr('мин', 'min')}`);
  }
  for (const st of d.settlements || []) {
    add(st.t, 'cash', PLACE_TL[st.p] || PLACE_TL.RESTAURANT, `${restaurantName(settings, st.r)} · ${r2(num(st.a)).toFixed(2)}${st.late ? ` · ${tr('късно', 'late')}` : ''}`);
  }
  add(d.endedAt, 'shift', d.autoStopped ? tr('Край на смяната (автоматично)', 'Shift end (automatic)') : EV.SHIFT_END);
  return t.sort((a, b) => a.t - b.t);
}

/** Points for the map: delivered orders, event positions and the GPS route (segments) of each day. */
export function mapPoints(days) {
  const deliveries = [];
  const events = [];
  const tracks = [];
  for (const d of days) {
    for (const o of orders(d)) {
      if (Array.isArray(o.dest) && o.dest.length === 2 && o.dest.every(Number.isFinite)) {
        deliveries.push({
          lat: o.dest[0], lon: o.dest[1], date: d.date, t: o.del, at: o.at, label: o.addr || o.cust || '',
          ext: extNo(o), cust: o.cust || '', r: o.r || '', pay: o.pay || 'CASH', amt: num(o.amt),
        });
      }
    }
    for (const e of d.events || []) {
      if (Number.isFinite(e.lat) && Number.isFinite(e.lon)) events.push({ lat: e.lat, lon: e.lon, t: e.t, ty: e.ty, date: d.date });
    }
    // "track" from the app: segments [[[lat, lon, tSec], …], …]; older/other shape: one list [[lat, lon, t?], …].
    if (Array.isArray(d.track) && d.track.length) {
      const segs = Array.isArray(d.track[0]) && Array.isArray(d.track[0][0]) ? d.track : [d.track];
      for (const seg of segs) {
        if (!Array.isArray(seg)) continue;
        const pts = seg.map((p) => (Array.isArray(p) ? [p[0], p[1], p[2]] : [p?.lat, p?.lon, p?.t]))
          .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
        if (pts.length > 1) tracks.push({ date: d.date, points: pts.map((p) => [p[0], p[1]]), t0: pts[0][2], t1: pts[pts.length - 1][2] });
      }
    }
  }
  return { deliveries, events, tracks };
}

// ---------------------------------------------------------------------------------------------------------------
// Day detail: orders table, stats, parking, restaurant waits (only fields the day JSON has; null = unknown → "—")
// ---------------------------------------------------------------------------------------------------------------

const t0 = (v) => (Number.isFinite(v) && v > 0 ? v : null);
const mins = (a, b) => (a != null && b != null && b >= a ? Math.round(((b - a) / 60000) * 10) / 10 : null);

/** One row per order, in the order taken: times, and the minutes between them. */
export function orderRows(d, settings) {
  return [...orders(d)].sort((a, b) => num(a.at) - num(b.at)).map((o, i) => {
    const at = t0(o.at); const left = t0(o.left); const arr = t0(o.arr); const del = t0(o.del);
    return {
      no: i + 1, id: o.id, ext: extNo(o), restaurant: restaurantName(settings, o.r), cust: o.cust || '', addr: o.addr || '',
      pay: (o.pay || 'CASH') === 'CASH' ? 'CASH' : 'PAID', amount: r2(num(o.amt)), tip: num(o.tip) > 0 ? r2(o.tip) : null,
      bags: o.bags > 0 ? o.bags | 0 : null, leg: Number.isFinite(o.leg) ? Math.round(o.leg * 10) / 10 : null,
      at, left, arr, del,
      toLeft: mins(at, left), road: mins(left, arr), door: mins(arr, del), total: mins(at, del),
    };
  });
}

/** Merged [from, to] intervals in which an order was in hand (taken → delivered). */
function busy(d) {
  const iv = orders(d).map((o) => [t0(o.at), t0(o.del)]).filter(([a, b]) => a != null && b != null && b > a).sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of iv) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

/**
 * Stats of a day from its summary x (Ledger.summary): active hours, €/h, orders/h, km/order,
 * minutes with an order in hand and without one (idle = active time − busy time; needs start/end and delivered times),
 * and the average gap between one delivery and the next order.
 */
export function dayStats(d, x) {
  const hrs = x.hours;
  const n = x.orders + x.bonusOrders;
  const b = busy(d);
  const busyMin = b.length ? Math.round(b.reduce((s, [a, c]) => s + (c - a), 0) / 60000) : null;
  const idleMin = hrs != null && busyMin != null ? Math.max(0, Math.round(hrs * 60 - busyMin)) : null;
  const gaps = [];
  for (let i = 1; i < b.length; i++) gaps.push((b[i][0] - b[i - 1][1]) / 60000);
  return {
    date: d.date, hours: hrs,
    perHour: hrs != null && hrs >= 0.1 ? r2(x.net / hrs) : null,
    ordersPerHour: hrs != null && hrs >= 0.1 ? Math.round((n / hrs) * 10) / 10 : null,
    kmPerOrder: x.orders > 0 && x.km > 0 ? Math.round((x.km / x.orders) * 10) / 10 : null,
    busyMin, idleMin,
    avgGapMin: gaps.length ? Math.round((gaps.reduce((s, g) => s + g, 0) / gaps.length) * 10) / 10 : null,
  };
}

/** Parking stays of the day: in, out, minutes, alarm. */
export function parkingRows(d) {
  return (Array.isArray(d.parking) ? d.parking : []).filter((p) => t0(p.in) != null).sort((a, b) => a.in - b.in)
    .map((p) => ({ in: p.in, out: t0(p.out), min: p.out ? Math.round((p.out - p.in) / 60000) : null, alarm: !!p.al }));
}

/**
 * Per restaurant: visits (arrived → left, from the app's events) with the average wait there, and the average
 * minutes from taking an order to leaving the restaurant with it.
 */
export function restaurantTimes(days, settings) {
  const m = new Map();
  const row = (rid) => {
    if (!m.has(rid)) m.set(rid, { id: rid, name: restaurantName(settings, rid), waits: [], toLeft: [] });
    return m.get(rid);
  };
  for (const d of days) {
    const ev = [...(d.events || [])].filter((e) => t0(e.t) != null).sort((a, b) => a.t - b.t);
    const open = new Map();
    for (const e of ev) {
      if (e.ty === 'ARRIVE_RESTAURANT' && e.r) open.set(e.r, e.t);
      else if (e.ty === 'LEAVE_RESTAURANT' && e.r && open.has(e.r)) {
        const w = (e.t - open.get(e.r)) / 60000;
        if (w >= 0 && w < 240) row(e.r).waits.push(w);
        open.delete(e.r);
      }
    }
    for (const o of orders(d)) {
      const v = mins(t0(o.at), t0(o.left));
      if (v != null && v < 240) row(o.r).toLeft.push(v);
    }
  }
  const avg = (a) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : null);
  return [...m.values()].map((r) => ({ id: r.id, name: r.name, visits: r.waits.length, avgWait: avg(r.waits), maxWait: r.waits.length ? Math.round(Math.max(...r.waits)) : null, avgToLeft: avg(r.toLeft) }))
    .sort((a, b) => b.visits - a.visits || (b.avgWait ?? 0) - (a.avgWait ?? 0));
}
