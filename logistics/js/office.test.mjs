// node --test logistics/js/office.test.mjs — office hours (Mon–Fri, Sofia time) and the hand-in deadline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as O from './office.js';

// Sofia winter time = UTC+2, summer = UTC+3.
const at = (date, hh, mm = 0, off = 2) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh - off, mm);

test('Sofia wall clock both ways, also across the DST change', () => {
  assert.deepEqual(O.sofiaParts(at('2026-12-15', 9, 59)), { date: '2026-12-15', min: 599, wd: 2 });
  assert.equal(O.sofiaMs('2026-12-15', 600), at('2026-12-15', 10));
  assert.equal(O.sofiaMs('2026-07-01', 1020), at('2026-07-01', 17, 0, 3));
  assert.equal(O.sofiaMs('2026-03-30', 600), at('2026-03-30', 10, 0, 3)); // Monday after the switch to summer time
  assert.equal(O.sofiaMs('2026-12-15', 1430), at('2026-12-15', 23, 50));
  assert.equal(O.sofiaParts(at('2026-12-16', 0, 30)).date, '2026-12-16'); // 22:30 UTC the day before
});

test('open on a working day between opening and closing', () => {
  const s = O.officeStatus(at('2026-12-15', 12), 600, 1020); // Tuesday
  assert.equal(s.open, true);
  assert.equal(s.hours, 'Пон–Пет 10:00–17:00');
  assert.equal(s.closesAt, at('2026-12-15', 17));
  assert.equal(s.nextOpen, null);
  assert.equal(O.officeStatus(new Date(at('2026-12-15', 10)), 600, 1020).open, true);  // a Date works too, 10:00 is open
  assert.equal(O.officeStatus(at('2026-12-15', 17), 600, 1020).open, false);           // 17:00 is closed
});

test('closed: before opening → today, after closing → tomorrow, weekend / Friday evening → Monday', () => {
  const early = O.officeStatus(at('2026-12-15', 8), 600, 1020);
  assert.equal(early.open, false);
  assert.equal(early.nextOpen, at('2026-12-15', 10));
  assert.equal(early.nextOpenText, 'днес 10:00');
  const late = O.officeStatus(at('2026-12-15', 18), 600, 1020);
  assert.equal(late.nextOpen, at('2026-12-16', 10));
  assert.equal(late.nextOpenText, 'утре 10:00');
  const fri = O.officeStatus(at('2026-12-18', 17, 30), 600, 1020);
  assert.equal(fri.nextOpen, at('2026-12-21', 10));
  assert.equal(fri.nextOpenText, 'понеделник 21.12 10:00');
  const sat = O.officeStatus(at('2026-12-19', 12), 600, 1020);
  assert.equal(sat.open, false);
  assert.equal(sat.nextOpen, at('2026-12-21', 10));
  const sun = O.officeStatus(at('2026-12-20', 23), 600, 1020);
  assert.equal(sun.nextOpenText, 'утре 10:00');
  // other hours from the settings
  const s = O.officeStatus(at('2026-12-15', 9, 30), 540, 960);
  assert.equal(s.open, true);
  assert.equal(s.hours, 'Пон–Пет 09:00–16:00');
});

test('settings: defaults and bad values', () => {
  assert.deepEqual(O.officeHours(null), { openMin: 600, closeMin: 1020 });
  assert.deepEqual(O.officeHours({ officeOpenMin: 540, officeDeadlineMin: 1080 }), { openMin: 540, closeMin: 1080 });
  assert.deepEqual(O.officeHours({ officeOpenMin: 'x', officeDeadlineMin: 2000 }), { openMin: 600, closeMin: 1020 });
  assert.deepEqual(O.officeHours({ officeOpenMin: 1100 }), { openMin: 600, closeMin: 1020 }); // open after close → default
});

test('hand-in deadline: next working day after the day, at closing time', () => {
  const tue = O.officeDeadline('2026-12-15', 1020);
  assert.equal(tue.date, '2026-12-16');
  assert.equal(tue.ms, at('2026-12-16', 17));
  assert.equal(tue.text, 'ср 16.12 17:00');
  assert.equal(tue.overdue, false);
  assert.equal(O.officeDeadline('2026-12-18', 1020).date, '2026-12-21'); // Friday → Monday
  assert.equal(O.officeDeadline('2026-12-19', 1020).date, '2026-12-21'); // Saturday → Monday
  assert.equal(O.officeDeadline('2026-12-20', 1020).date, '2026-12-21'); // Sunday → Monday
  assert.equal(O.officeDeadline('2026-12-15', 1020, at('2026-12-16', 17, 1)).overdue, true);
  assert.equal(O.officeDeadline('2026-12-15', 1020, at('2026-12-16', 16, 59)).overdue, false);
});
