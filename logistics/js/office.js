// Office hours (Monday–Friday, officeOpenMin–officeDeadlineMin, Sofia time) and the hand-in deadline of a day.
// Pure — tested by office.test.mjs.
import { TZ } from './agg.js';
import { minText } from './rest.js';
import { lang, tr } from './i18n.js';

export const OPEN_DEFAULT = 600;    // 10:00
export const CLOSE_DEFAULT = 1020;  // 17:00

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Sofia wall clock of an instant: { date: 'yyyy-mm-dd', min: minutes after midnight, wd: 0 = Sunday … 6 }. */
export function sofiaParts(ms) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, min: (+p.hour % 24) * 60 + +p.minute, wd: new Date(date + 'T00:00:00Z').getUTCDay() };
}

/** Sofia wall clock (date + minutes after midnight) → epoch ms (handles the DST change). */
export function sofiaMs(date, min) {
  const guess = Date.parse(date + 'T00:00:00Z') + min * 60000;
  let ms = guess - 2 * 3600000;
  for (let i = 0; i < 2; i++) {
    const p = sofiaParts(ms);
    const seen = Date.parse(p.date + 'T00:00:00Z') + p.min * 60000;
    ms += guess - seen;
  }
  return ms;
}

const addDays = (date, n) => { const x = new Date(date + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const isWorkday = (date) => { const wd = new Date(date + 'T00:00:00Z').getUTCDay(); return wd >= 1 && wd <= 5; };
const WD_LONG = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];
const WD_LONG_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WD_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const WD_SHORT_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const wdOf = (date) => new Date(date + 'T00:00:00Z').getUTCDay();
const dm = (date) => (lang() === 'en' ? `${date.slice(8, 10)}/${date.slice(5, 7)}` : `${+date.slice(8, 10)}.${date.slice(5, 7)}`);

/** Office hours from the settings JSON (missing / bad → 10:00 and 17:00). */
export function officeHours(json) {
  const o = json && typeof json === 'object' ? json : {};
  const ok = (v) => Number.isInteger(v) && v >= 0 && v <= 1440;
  let open = ok(o.officeOpenMin) ? o.officeOpenMin : OPEN_DEFAULT;
  const close = ok(o.officeDeadlineMin) ? o.officeDeadlineMin : CLOSE_DEFAULT;
  if (open >= close) open = Math.min(OPEN_DEFAULT, close);
  return { openMin: open, closeMin: close };
}

/** "Пон–Пет 10:00–17:00" / "Mon–Fri 10:00–17:00" */
export const hoursText = (openMin, closeMin) => `${tr('Пон–Пет', 'Mon–Fri')} ${minText(openMin)}–${minText(closeMin)}`;

/** Text for a moment relative to today: "днес 10:00", "утре 10:00", "понеделник 22.12 10:00" (en: "today 10:00", "Monday 22/12 10:00"). */
function whenText(date, min, today) {
  const day = date === today ? tr('днес', 'today') : date === addDays(today, 1) ? tr('утре', 'tomorrow')
    : `${(lang() === 'en' ? WD_LONG_EN : WD_LONG)[wdOf(date)]} ${dm(date)}`;
  return `${day} ${minText(min)}`;
}

/**
 * Is the office open at `now` (Date or ms)? → { open, hours, closesAt, closesText, nextOpen, nextOpenText }.
 * Closed: nextOpen = the next working day's opening (today, if it is a working day before opening time).
 */
export function officeStatus(now, openMin = OPEN_DEFAULT, closeMin = CLOSE_DEFAULT) {
  const ms = now instanceof Date ? now.getTime() : now;
  const { date, min } = sofiaParts(ms);
  const hours = hoursText(openMin, closeMin);
  if (isWorkday(date) && min >= openMin && min < closeMin) {
    return { open: true, hours, closesAt: sofiaMs(date, closeMin), closesText: minText(closeMin), nextOpen: null, nextOpenText: '' };
  }
  let d = isWorkday(date) && min < openMin ? date : addDays(date, 1);
  while (!isWorkday(d)) d = addDays(d, 1);
  return { open: false, hours, closesAt: null, closesText: '', nextOpen: sofiaMs(d, openMin), nextOpenText: whenText(d, openMin, date) };
}

/**
 * Hand-in deadline of a day's cash at the office: the next working day after it, at closeMin.
 * → { date, ms, text: "пт 19.12 17:00", overdue } (overdue only when now is given).
 */
export function officeDeadline(dayDate, closeMin = CLOSE_DEFAULT, now = null) {
  let d = addDays(dayDate, 1);
  while (!isWorkday(d)) d = addDays(d, 1);
  const ms = sofiaMs(d, closeMin);
  const wd = (lang() === 'en' ? WD_SHORT_EN : WD_SHORT)[wdOf(d)];
  const nowMs = now instanceof Date ? now.getTime() : now;
  return { date: d, ms, text: `${wd} ${dm(d)} ${minText(closeMin)}`, overdue: nowMs != null && nowMs > ms };
}
