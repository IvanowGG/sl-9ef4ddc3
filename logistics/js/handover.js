// The one ledger of office handovers and bank deposits — a 1:1 port of Handovers.compute
// (app/src/main/java/com/shiftledger/app/data/Handover.kt). Both are checked against the same cases in
// logistics/test-vectors/handover.json (handover.test.mjs here, HandoverTest.kt in the app).
//
//  - a day is due when it is closed (DONE), not marked settled, still owes restaurant cash (agg.owed — amounts
//    settled at a restaurant are already taken off), is after settledThrough, and no live handover covers it;
//  - balance = Σ(given − change) − Σ(due) over the handovers that are not deleted (in cents);
//  - toPay = Σ due days − balance.
import { owed } from './agg.js';
import { bi } from './i18n.js';

export const MODES = bi({
  RESTAURANT: ['По ресторанти', 'At the restaurants'],
  OFFICE: ['В офиса', 'At the office'],
  BANK: ['По банка (внасяне на банкомат)', 'Bank (ATM deposit)'],
});

const cents = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : 0);
const eur = (c) => (c === 0 ? 0 : c / 100);

export const modeOf = (name) => (Object.hasOwn(MODES, name) ? name : 'OFFICE');
export const methodFor = (mode) => (mode === 'BANK' ? 'BANK' : 'OFFICE');

/** Settle choice from user_settings.data (the app's settings JSON). */
export function settlePrefFrom(json) {
  const o = json && typeof json === 'object' ? json : {};
  return {
    settleMode: modeOf(o.settleMode),
    settledThrough: /^\d{4}-\d{2}-\d{2}$/.test(o.settledThrough || '') ? o.settledThrough : '',
    settlePrefAt: Number.isFinite(o.settlePrefAt) ? o.settlePrefAt : 0,
  };
}

/** A public.handovers row (or an already shaped record) → the shared record shape. */
export function fromRow(r) {
  if (!r || !r.id) return null;
  const at = Number.isFinite(r.at) ? r.at : Date.parse(r.created_at || '') || 0;
  return {
    id: String(r.id), at, method: r.method === 'BANK' ? 'BANK' : 'OFFICE',
    given: Number(r.given) || 0, change: Number(r.change) || 0,
    days: Array.isArray(r.days) ? r.days.filter((d) => typeof d === 'string' && d) : [],
    due: Number(r.due) || 0, note: r.note || '', deleted: !!r.deleted,
    deletedReason: r.deletedReason || r.deleted_reason || '', by: r.by || r.created_by || '',
  };
}

export const sortHistory = (list) => [...list].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** days = the app's day JSON; settings = { settleMode, settledThrough }; list = handover records. */
export function compute(days, settings, list) {
  const mode = modeOf(settings?.settleMode);
  const through = settings?.settledThrough || '';
  const live = list.filter((h) => !h.deleted);
  const covered = new Set(live.flatMap((h) => h.days));
  const dueDays = days
    .filter((d) => d && d.status === 'DONE' && !d.settled)
    .filter((d) => !through || d.date > through)
    .filter((d) => !covered.has(d.date))
    .map((d) => ({ date: d.date, amount: owed(d) }))
    .filter((x) => cents(x.amount) > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let bal = 0;
  let given = 0;
  let cov = 0;
  const history = sortHistory(list).map((h) => {
    if (!h.deleted) {
      given += cents(h.given) - cents(h.change);
      cov += cents(h.due);
      bal += cents(h.given) - cents(h.change) - cents(h.due);
    }
    return { h, balanceAfter: eur(bal) };
  });
  const totalDue = dueDays.reduce((s, x) => s + cents(x.amount), 0);
  return {
    mode, dueDays, totalDue: eur(totalDue), balance: eur(bal), toPay: eur(totalDue - bal),
    totalGiven: eur(given), totalCovered: eur(cov), history,
  };
}

/** "Точно": what to give for picked (sum of the ticked days) so the balance ends at 0 (never negative). */
export const exact = (picked, balance) => eur(Math.max(0, cents(picked) - cents(balance)));

export const balanceAfter = (balance, given, change, due) => eur(cents(balance) + cents(given) - cents(change) - cents(due));
