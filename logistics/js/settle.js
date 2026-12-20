// Cash settlement of one day, per restaurant: collected, handed over at the restaurant, marked closed (→ office),
// the restaurant's own deadline ("until") and the final status. Pure — tested by settle.test.mjs.
import { collectedBy, owedBy, r2 } from './agg.js';
import { findRestaurant, untilOf, minText } from './rest.js';
import { sofiaMs } from './office.js';
import { bi, tr } from './i18n.js';

export const STATUS = bi({
  RESTAURANT: ['Отчетено в ресторанта', 'Handed in at the restaurant'],
  CLOSED: ['Затворен – към офиса', 'Closed – to the office'],
  MISSED: ['Изпуснат срок – към офиса', 'Deadline missed – to the office'],
  OFFICE: ['Отчетено в офиса', 'Handed in at the office'],
  BANK: ['Внесено в банка', 'Deposited at the bank'],
  WAITING: ['Чака', 'Waiting'],
});

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const t0 = (v) => (Number.isFinite(v) && v > 0 ? v : null);

/**
 * day = the app's day JSON, restaurants = settings.restaurants, now = epoch ms (for "missed the deadline").
 * One row per restaurant with cash that day (largest first):
 *   { id, name, restaurant, cash, handed, handedAt, lateRest, office, bank, closedAt, until, untilText, deadline,
 *     owed, toOffice, status (key of STATUS), statusText }
 */
export function settleRows(day, restaurants = [], now = Date.now()) {
  if (!day || typeof day !== 'object') return [];
  const declared = day.declaredOwed && Object.keys(day.declaredOwed).length ? day.declaredOwed : null;
  const col = collectedBy(day);
  const handedOver = day.handedOver || {};
  const owed = owedBy(day);
  const closed = day.restClosed && typeof day.restClosed === 'object' ? day.restClosed : {};
  const sts = Array.isArray(day.settlements) ? day.settlements : [];
  const ids = new Set([...Object.keys(col), ...Object.keys(handedOver), ...Object.keys(declared || {})]);
  const rows = [];
  for (const rid of ids) {
    const handed = r2(num(handedOver[rid]));
    const cash = declared ? r2(handed + num((day.roundOff || {})[rid]) + num(declared[rid])) : r2(num(col[rid]));
    if (cash <= 0.004) continue;
    const mine = sts.filter((s) => s && s.r === rid);
    const sum = (f) => r2(mine.filter(f).reduce((a, s) => a + num(s.a), 0));
    const atRest = mine.filter((s) => (s.p || 'RESTAURANT') === 'RESTAURANT').map((s) => t0(s.t)).filter((t) => t != null);
    const lateRest = sum((s) => s.late && (s.p || 'RESTAURANT') === 'RESTAURANT');
    const office = sum((s) => s.late && s.p === 'OFFICE');
    const bank = sum((s) => s.late && s.p === 'BANK');
    const r = findRestaurant(restaurants, rid);
    const until = untilOf(r);
    const deadline = day.date ? sofiaMs(day.date, until) : null;
    const closedAt = t0(closed[rid]);
    const left = r2(num(owed[rid]));
    let status;
    if (left <= 0.004 || day.settled) {
      // Settled: the channel that took the last part decides (bank > office > restaurant).
      status = bank > 0 ? 'BANK' : office > 0 ? 'OFFICE' : left > 0.004 ? 'OFFICE' : 'RESTAURANT';
    } else if (closedAt != null) status = 'CLOSED';
    else if (deadline != null && now > deadline) status = 'MISSED';
    else status = 'WAITING';
    rows.push({
      id: rid, name: r.name || rid, restaurant: r, cash, handed: r2(handed + lateRest), handedAt: atRest.length ? Math.max(...atRest) : null,
      lateRest, office, bank, closedAt, until, untilText: `${tr('до', 'until')} ${minText(until)}`, deadline, owed: left,
      toOffice: status !== 'RESTAURANT' && status !== 'WAITING',
      status, statusText: STATUS[status],
    });
  }
  return rows.sort((a, b) => b.cash - a.cash || (a.name < b.name ? -1 : 1));
}
